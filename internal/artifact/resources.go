package artifact

import (
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

// DefaultResourceBaseURL 是公开构建校验资源引用时使用的占位部署基址。
// 它只用于解析相对路径与同源约束，不指向任何真实服务或凭据。
const DefaultResourceBaseURL = "https://miniapp.example.invalid/"

var (
	scriptTagRe = regexp.MustCompile(`(?is)<script\b([^>]*)>`)
	linkTagRe   = regexp.MustCompile(`(?is)<link\b([^>]*)>`)
	attrRe      = regexp.MustCompile(`(?is)([a-z][a-z0-9-]*)\s*=\s*"([^"]*)"`)
)

// 核心脚本与样式按页面加载顺序固定；可选本地扩展脚本只能排在核心脚本之后。
var expectedScriptOrder = []string{
	"telegram-web-app.js",
	"modules-data.js",
	"catalog-core.js",
	"public-catalog-adapter.js",
	"shelf.js",
	"explore.js",
	"console-live.js",
	"app.js",
	"catalog-updates.js",
}

var expectedStyleOrder = []string{
	"vendor/tabler.css",
	"tokens.css",
	"tabler-luma.css",
	"app.css",
	"tide.css",
	"detail.css",
	"shelf.css",
	"catalog-updates.css",
}

type resourceRef struct {
	raw string
	rel string
}

func parseTagAttrs(attrs string) map[string]string {
	out := make(map[string]string)
	for _, m := range attrRe.FindAllStringSubmatch(attrs, -1) {
		out[strings.ToLower(m[1])] = m[2]
	}
	return out
}

func collectResourceRefs(html string) (scripts, styles []string, err error) {
	for _, m := range scriptTagRe.FindAllStringSubmatch(html, -1) {
		attrs := parseTagAttrs(m[1])
		src, ok := attrs["src"]
		if !ok {
			continue // 模板内联脚本不需要解析外部资源
		}
		if strings.TrimSpace(src) == "" {
			return nil, nil, fmt.Errorf("script 标签的 src 为空")
		}
		scripts = append(scripts, src)
	}
	for _, m := range linkTagRe.FindAllStringSubmatch(html, -1) {
		attrs := parseTagAttrs(m[1])
		relTokens := strings.Fields(strings.ToLower(attrs["rel"]))
		isStyle := false
		for _, token := range relTokens {
			if token == "stylesheet" {
				isStyle = true
				break
			}
		}
		if !isStyle {
			continue
		}
		href, ok := attrs["href"]
		if !ok || strings.TrimSpace(href) == "" {
			return nil, nil, fmt.Errorf("stylesheet link 缺少 href")
		}
		styles = append(styles, href)
	}
	return scripts, styles, nil
}

func normalizeBaseURL(raw string) (*url.URL, error) {
	base, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || base.Scheme != "https" || base.Host == "" || base.User != nil ||
		base.RawQuery != "" || base.Fragment != "" {
		return nil, fmt.Errorf("部署基址必须是 https:// 开头的目录地址：%q", raw)
	}
	if base.Path == "" {
		base.Path = "/"
	}
	if !strings.HasSuffix(base.Path, "/") {
		base.Path += "/"
	}
	base.RawPath = ""
	return base, nil
}

// resolveResource 按部署基址解析引用，要求同源且位于基址路径之下，返回相对资源路径。
func resolveResource(base *url.URL, raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("资源地址为空")
	}
	ref, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("资源地址非法：%q", raw)
	}
	for _, segment := range strings.Split(ref.Path, "/") {
		if segment == ".." {
			return "", fmt.Errorf("资源地址不得包含上级目录：%q", raw)
		}
	}
	if strings.Contains(ref.Path, `\`) {
		return "", fmt.Errorf("资源地址不得包含反斜杠：%q", raw)
	}
	resolved := base.ResolveReference(ref)
	if !strings.EqualFold(resolved.Scheme, base.Scheme) || !strings.EqualFold(resolved.Host, base.Host) || resolved.User != nil {
		return "", fmt.Errorf("资源来源与部署基址不一致：%q", raw)
	}
	if resolved.Fragment != "" {
		return "", fmt.Errorf("资源地址不得包含锚点：%q", raw)
	}
	if resolved.Path == base.Path || !strings.HasPrefix(resolved.Path, base.Path) {
		return "", fmt.Errorf("资源不在部署基址之下：%q", raw)
	}
	rel := strings.TrimPrefix(resolved.Path, base.Path)
	if rel == "" || strings.HasPrefix(rel, "/") || path.Clean("/"+rel) != "/"+rel {
		return "", fmt.Errorf("资源路径非法：%q", raw)
	}
	return rel, nil
}

func validateResourceFiles(assetsDir string, base *url.URL, refs []string) ([]string, error) {
	root, err := filepath.Abs(assetsDir)
	if err != nil {
		return nil, err
	}
	seen := make(map[string]string, len(refs))
	rels := make([]string, 0, len(refs))
	for _, raw := range refs {
		rel, err := resolveResource(base, raw)
		if err != nil {
			return nil, err
		}
		if first, exists := seen[rel]; exists {
			return nil, fmt.Errorf("资源重复引用：%s 与 %s 指向 %s", first, raw, rel)
		}
		seen[rel] = raw
		full := filepath.Join(root, filepath.FromSlash(rel))
		inside, err := filepath.Rel(root, full)
		if err != nil || inside == ".." || strings.HasPrefix(inside, ".."+string(filepath.Separator)) {
			return nil, fmt.Errorf("资源路径越界：%q", raw)
		}
		info, err := os.Stat(full)
		if err != nil || !info.Mode().IsRegular() {
			return nil, fmt.Errorf("资源缺失：%s（%s）", raw, rel)
		}
		rels = append(rels, rel)
	}
	return rels, nil
}

func checkOrder(kind string, got, want []string) error {
	for i := 0; i < len(got) || i < len(want); i++ {
		var g, w string
		if i < len(got) {
			g = got[i]
		}
		if i < len(want) {
			w = want[i]
		}
		if g != w {
			return fmt.Errorf("%s加载顺序或集合不符：第 %d 项应为 %q，实际为 %q", kind, i+1, w, g)
		}
	}
	return nil
}

// ValidateResources 按部署基址校验 index.html 的脚本与样式引用：
// 同源、位于基址之下、目标文件存在、无重复，且脚本与样式按固定顺序加载。
// 可选本地扩展脚本仅允许排在核心脚本之后。等价相对路径（如 app.js 与 ./app.js）均通过。
func ValidateResources(html, assetsDir, baseURL string, extensions []string) error {
	base, err := normalizeBaseURL(baseURL)
	if err != nil {
		return err
	}
	scripts, styles, err := collectResourceRefs(html)
	if err != nil {
		return err
	}
	scriptRels, err := validateResourceFiles(assetsDir, base, scripts)
	if err != nil {
		return err
	}
	styleRels, err := validateResourceFiles(assetsDir, base, styles)
	if err != nil {
		return err
	}
	wantScripts := append(append([]string(nil), expectedScriptOrder...), extensions...)
	if err := checkOrder("脚本", scriptRels, wantScripts); err != nil {
		return err
	}
	return checkOrder("样式", styleRels, expectedStyleOrder)
}
