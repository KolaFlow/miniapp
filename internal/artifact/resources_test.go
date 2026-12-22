package artifact

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func builtIndex(t *testing.T) (string, string) {
	t.Helper()
	root := repoRoot(t)
	result, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	return string(result.Files[IndexPath]), filepath.Join(root, "miniapp")
}

func fileHashPrefix(t *testing.T, path string) string {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])[:12]
}

func TestValidateResourcesAcceptsRelativeAndEquivalentPaths(t *testing.T) {
	index, assets := builtIndex(t)
	if err := ValidateResources(index, assets, DefaultResourceBaseURL, nil); err != nil {
		t.Fatalf("默认构建应通过资源校验：%v", err)
	}
	const base = "https://deploy.example/app/"
	equivalent := strings.Replace(index, `href="tokens.css`, `href="./tokens.css`, 1)
	equivalent = strings.Replace(equivalent, `src="telegram-web-app.js"`, `src="/app/telegram-web-app.js"`, 1)
	equivalent = strings.Replace(equivalent, `src="shelf.js`, `src="./shelf.js`, 1)
	if err := ValidateResources(equivalent, assets, base, nil); err != nil {
		t.Fatalf("等价相对路径应通过：%v", err)
	}
	rootBase := strings.Replace(index, `src="app.js`, `src="/app.js`, 1)
	if err := ValidateResources(rootBase, assets, "https://deploy.example/", nil); err != nil {
		t.Fatalf("根路径等价写法应通过：%v", err)
	}
}

func TestValidateResourcesRejectsMissingDuplicateSourceAndOrder(t *testing.T) {
	index, _ := builtIndex(t)
	assets := filepath.Join(copyRepo(t), "miniapp")
	if err := os.WriteFile(filepath.Join(assets, "extra.js"), []byte("// extra\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name    string
		mutate  func(string) string
		base    string
		wantErr string
	}{
		{
			name: "missing file",
			mutate: func(s string) string {
				return strings.Replace(s, `src="app.js?v=`, `src="missing.js?v=`, 1)
			},
			wantErr: "资源缺失",
		},
		{
			name: "duplicate script",
			mutate: func(s string) string {
				line := `<script src="shelf.js?v=0123456789ab" defer></script>`
				return strings.Replace(s, `  <script src="shelf.js`, "  "+line+"\n  <script src=\"shelf.js", 1)
			},
			wantErr: "重复",
		},
		{
			name: "wrong origin",
			mutate: func(s string) string {
				return strings.Replace(s, `src="app.js?v=`, `src="https://evil.example/app.js?v=`, 1)
			},
			wantErr: "来源",
		},
		{
			name: "protocol relative",
			mutate: func(s string) string {
				return strings.Replace(s, `src="app.js?v=`, `src="//evil.example/app.js?v=`, 1)
			},
			wantErr: "来源",
		},
		{
			name: "parent traversal",
			mutate: func(s string) string {
				return strings.Replace(s, `src="app.js?v=`, `src="../miniapp/app.js?v=`, 1)
			},
			wantErr: "上级目录",
		},
		{
			name: "absolute path outside base",
			mutate: func(s string) string {
				return strings.Replace(s, `href="tokens.css`, `href="/tokens.css`, 1)
			},
			base:    "https://deploy.example/app/",
			wantErr: "基址之下",
		},
		{
			name: "script order",
			mutate: func(s string) string {
				start := strings.Index(s, `  <script src="shelf.js`)
				end := strings.Index(s, `  <script src="explore.js`)
				if start < 0 || end < 0 {
					return s
				}
				next := strings.Index(s[end:], "\n") + end
				shelfLine := s[start:end]
				exploreLine := s[end:next]
				return s[:start] + strings.TrimPrefix(exploreLine, "\n") + "\n" + strings.TrimSpace(shelfLine) + s[next:]
			},
			wantErr: "加载顺序",
		},
		{
			name: "style order",
			mutate: func(s string) string {
				a := `<link rel="stylesheet" href="tokens.css`
				b := `<link rel="stylesheet" href="tabler-luma.css`
				ai, bi := strings.Index(s, a), strings.Index(s, b)
				if ai < 0 || bi < 0 {
					return s
				}
				aEnd := strings.Index(s[ai:], ">") + ai
				bEnd := strings.Index(s[bi:], ">") + bi
				aLine, bLine := s[ai:aEnd+1], s[bi:bEnd+1]
				// Replace both lines in place, keeping the surrounding document order.
				tmp := strings.Replace(s, aLine, "@@A@@", 1)
				tmp = strings.Replace(tmp, bLine, aLine, 1)
				return strings.Replace(tmp, "@@A@@", bLine, 1)
			},
			wantErr: "加载顺序",
		},
		{
			name: "extra script",
			mutate: func(s string) string {
				return strings.Replace(s, `  <script src="app.js`, "  <script src=\"extra.js?v=0123456789ab\" defer></script>\n  <script src=\"app.js", 1)
			},
			wantErr: "加载顺序",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mutated := tc.mutate(index)
			base := tc.base
			if base == "" {
				base = DefaultResourceBaseURL
			}
			err := ValidateResources(mutated, assets, base, nil)
			if err == nil {
				t.Fatalf("应拒绝：%s", tc.name)
			}
			if !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("错误信息应包含 %q，实际：%v", tc.wantErr, err)
			}
		})
	}
}

func TestValidateResourcesBaseURLMustBeHTTPSDirectory(t *testing.T) {
	index, assets := builtIndex(t)
	for _, base := range []string{"http://deploy.example/", "https://deploy.example/a?x=1", "not-a-url", "https://user@deploy.example/"} {
		if err := ValidateResources(index, assets, base, nil); err == nil {
			t.Errorf("非法部署基址应失败：%q", base)
		}
	}
	// 目录基址未带尾斜杠时按目录处理。
	if err := ValidateResources(index, assets, "https://deploy.example/app", nil); err != nil {
		t.Fatalf("目录基址应自动补尾斜杠：%v", err)
	}
}

func TestBuildWithExtensionsInjectsAllowlistedLocalScript(t *testing.T) {
	root := copyRepo(t)
	extPath := filepath.Join(root, "miniapp", "sample-ext.js")
	if err := os.WriteFile(extPath, []byte("// synthetic local extension\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	result, err := BuildWithOptions(root, Options{Extensions: []string{"sample-ext.js"}})
	if err != nil {
		t.Fatal(err)
	}
	index := string(result.Files[IndexPath])
	hash := fileHashPrefix(t, extPath)
	tag := `<script src="sample-ext.js?v=` + hash + `" defer></script>`
	if strings.Count(index, tag) != 1 {
		t.Fatalf("扩展脚本应恰好注入一次：%s", index)
	}
	if strings.Index(index, tag) < strings.Index(index, `src="app.js?v=`) {
		t.Fatal("扩展脚本应排在核心脚本之后")
	}
	if strings.Contains(index, "kolaflow:local-extensions") {
		t.Fatal("生成的 index.html 不应保留占位注释")
	}
	if err := ValidateResources(index, filepath.Join(root, "miniapp"), DefaultResourceBaseURL, []string{"sample-ext.js"}); err != nil {
		t.Fatalf("带扩展的资源校验应通过：%v", err)
	}
	manifest := string(result.Files[ReleaseManifestPath])
	if !strings.Contains(manifest, `"miniapp/sample-ext.js"`) {
		t.Fatal("扩展脚本应进入 release manifest 输入清单")
	}

	// 公开默认构建不包含扩展脚本。
	public, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(public.Files[IndexPath]), "sample-ext.js") {
		t.Fatal("未声明扩展时不得注入扩展脚本")
	}
	for _, bad := range [][]string{
		{"https://evil.example/x.js"},
		{"../sample-ext.js"},
		{"sub/sample-ext.js"},
		{"app.js"},
		{"missing.js"},
		{"sample-ext.txt"},
		{"sample-ext.js", "sample-ext.js"},
	} {
		if _, err := BuildWithOptions(root, Options{Extensions: bad}); err == nil {
			t.Errorf("非法扩展配置应失败：%v", bad)
		}
	}
}
