package artifact

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/KolaFlow/KolaFlow_MiniApp/internal/surgelog"
)

func repoRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func copyRepo(t *testing.T) string {
	t.Helper()
	src := repoRoot(t)
	dst := t.TempDir()
	for _, dir := range []string{"miniapp", "modules", "contracts", "internal"} {
		err := filepath.WalkDir(filepath.Join(src, dir), func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			rel, err := filepath.Rel(src, path)
			if err != nil {
				return err
			}
			target := filepath.Join(dst, rel)
			if d.IsDir() {
				return os.MkdirAll(target, 0o755)
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			return os.WriteFile(target, data, 0o644)
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	return dst
}

func TestBuildIsDeterministic(t *testing.T) {
	root := repoRoot(t)
	first, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(first.Build) != 12 {
		t.Fatalf("BuildID 应为 12 位十六进制：%q", first.Build)
	}
	if first.Build != second.Build || len(first.Files) != len(second.Files) {
		t.Fatal("相同输入应生成相同 BuildID 与文件集合")
	}
	for name, data := range first.Files {
		if !bytes.Equal(data, second.Files[name]) {
			t.Errorf("%s 两次构建结果不一致", name)
		}
	}
	if err := Check(root); err != nil {
		t.Fatalf("仓库内已提交产物应通过 Check：%v", err)
	}
}

func TestCheckCatchesDriftAndConverges(t *testing.T) {
	base := copyRepo(t)
	before, err := Build(base)
	if err != nil {
		t.Fatal(err)
	}
	appJSPath := filepath.Join(base, "miniapp", "app.js")
	appJS, err := os.ReadFile(appJSPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(appJSPath, append(appJS, []byte("\n// drift test\n")...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Check(base); err == nil {
		t.Fatal("修改输入脚本后 Check 应报告产物漂移")
	}
	result, err := Build(base)
	if err != nil {
		t.Fatal(err)
	}
	if result.Build != before.Build {
		t.Fatalf("仅修改 app.js 不应改变数据 BuildID：before=%s after=%s", before.Build, result.Build)
	}
	if _, err := Write(base, result); err != nil {
		t.Fatal(err)
	}
	if err := Check(base); err != nil {
		t.Fatalf("Write 后应恢复一致：%v", err)
	}
}

func TestContentScriptChangeUpdatesIndexHash(t *testing.T) {
	base := copyRepo(t)
	before, err := Build(base)
	if err != nil {
		t.Fatal(err)
	}
	shelfPath := filepath.Join(base, "miniapp", "shelf.js")
	shelfJS, err := os.ReadFile(shelfPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(shelfPath, append(shelfJS, []byte("\n// shelf change\n")...), 0o644); err != nil {
		t.Fatal(err)
	}
	after, err := Build(base)
	if err != nil {
		t.Fatal(err)
	}
	if after.Build != before.Build {
		t.Fatal("仅修改 shelf.js 不应改变数据 BuildID")
	}
	oldIndex := string(before.Files[IndexPath])
	newIndex := string(after.Files[IndexPath])
	if oldIndex == newIndex {
		t.Fatal("修改 shelf.js 后 index.html 的脚本版本应变化")
	}
	if !strings.Contains(newIndex, `src="modules-data.js?v=`+after.Build+`"`) {
		t.Fatal("modules-data.js 仍应使用数据 BuildID")
	}
	if strings.Contains(oldIndex, strings.Split(newIndex, `src="shelf.js?v=`)[1][:12]) {
		t.Fatal("shelf.js 的内容哈希应随文件变化")
	}
}

func TestReleaseManifestInventoryMatchesBuild(t *testing.T) {
	root := repoRoot(t)
	result, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	var manifest Manifest
	if err := json.Unmarshal(result.Files[ReleaseManifestPath], &manifest); err != nil {
		t.Fatal(err)
	}
	if manifest.Build != result.Build {
		t.Fatalf("manifest build %s != %s", manifest.Build, result.Build)
	}
	artifactPaths := map[string]bool{}
	for _, ref := range manifest.Artifacts {
		artifactPaths[ref.Path] = true
		data, ok := result.Files[ref.Path]
		if !ok {
			t.Fatalf("manifest 引用了构建结果中不存在的文件 %s", ref.Path)
		}
		want := fileRef(ref.Path, data)
		if ref.SHA256 != want.SHA256 || ref.Bytes != want.Bytes {
			t.Errorf("%s 摘要不一致", ref.Path)
		}
	}
	for name := range result.Files {
		if name == ReleaseManifestPath {
			continue
		}
		if !artifactPaths[name] {
			t.Errorf("manifest artifacts 缺少 %s", name)
		}
	}
	inputs := map[string]bool{}
	for _, ref := range manifest.Inputs {
		inputs[ref.Path] = true
	}
	for _, required := range []string{
		"contracts/module-meta.json",
		"modules/README.md",
		"miniapp/links.json",
		"miniapp/app.js",
		"miniapp/catalog-core.js",
		"miniapp/shelf.js",
		"miniapp/explore.js",
		"miniapp/console-live.js",
		"internal/artifact/index.template.html",
		"internal/modulecatalog/modulecatalog.go",
		"internal/modulecatalog/tabler.template.css",
	} {
		if !inputs[required] {
			t.Errorf("manifest inputs 缺少 %s", required)
		}
	}
	for _, forbidden := range []string{"miniapp/admin-console.js", "miniapp/app-meta.json", "miniapp/index.html"} {
		if inputs[forbidden] {
			t.Errorf("manifest inputs 不应包含 %s", forbidden)
		}
	}
}

func TestSchemaValidationAcceptsContractsAndRejectsDrift(t *testing.T) {
	root := repoRoot(t)
	result, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	for _, contract := range []struct{ schema, path string }{
		{"contracts/module-catalog.schema.json", ModuleCatalogPath},
		{"contracts/miniapp.schema.json", AppMetaPath},
		{"contracts/surge-log.schema.json", SurgeLogJSONPath},
		{"contracts/release-manifest.schema.json", ReleaseManifestPath},
	} {
		if err := validateJSONAgainstSchema(root, contract.schema, contract.path, result.Files[contract.path]); err != nil {
			t.Errorf("%s 应通过 %s 校验：%v", contract.path, contract.schema, err)
		}
	}
	badAppMeta := regexp.MustCompile(`"version":\s*"[^"]+"`).ReplaceAllString(string(result.Files[AppMetaPath]), `"version": "bad"`)
	if err := validateJSONAgainstSchema(root, "contracts/miniapp.schema.json", AppMetaPath, []byte(badAppMeta)); err == nil {
		t.Fatal("非法版本号应被 schema 拒绝")
	}
	badCatalog := strings.Replace(string(result.Files[ModuleCatalogPath]), `"slug": "demo-adblock"`, `"slug": "BAD SLUG"`, 1)
	if err := validateJSONAgainstSchema(root, "contracts/module-catalog.schema.json", ModuleCatalogPath, []byte(badCatalog)); err == nil {
		t.Fatal("非法 slug 应被 schema 拒绝")
	}
}

func TestSurgeLogMetaHashAndSyntheticSample(t *testing.T) {
	root := repoRoot(t)
	result, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	index := string(result.Files[IndexPath])
	surgeJSON := result.Files[SurgeLogJSONPath]
	if err := surgelog.CheckLocal(index, string(surgeJSON)); err != nil {
		t.Fatal(err)
	}
	doc, err := surgelog.DecodeJSON(surgeJSON)
	if err != nil {
		t.Fatal(err)
	}
	if len(doc.Stable) == 0 {
		t.Fatal("示例 Surge 日志应包含 stable 平台")
	}
}

func TestNoPrivateIdentifiersInPublicSources(t *testing.T) {
	root := repoRoot(t)
	// 用模式匹配而不是存储具体值，避免测试本身把私有链接或 ID 带进公开仓库。
	forbidden := []struct {
		label string
		re    *regexp.Regexp
	}{
		{"私仓所有者路径", regexp.MustCompile(`(?i)BaiduriYe`)},
		{"旧私仓名", regexp.MustCompile(`(?i)KolaFlow-ops`)},
		{"生产 Worker 域名", regexp.MustCompile(`kolaflow\.workers\.dev`)},
		{"Telegram 邀请链接", regexp.MustCompile(`t\.me/\+[A-Za-z0-9_-]{8,}`)},
		{"Bot API 群组或频道 ID", regexp.MustCompile(`-100\d{9,}`)},
		{"旧生产 bot 链接", regexp.MustCompile(`t\.me/kolaflow_bot`)},
	}
	exts := map[string]bool{".go": true, ".js": true, ".mjs": true, ".css": true, ".json": true, ".html": true, ".md": true, ".svg": true, ".yml": true, ".sgmodule": true}
	for _, dir := range []string{"miniapp", "modules", "contracts", "internal", "cmd", "demo", "tests"} {
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			if !exts[filepath.Ext(path)] {
				return nil
			}
			// 测试文件包含用于断言的字面量，不参与本次扫描；
			// 生产源码、示例数据与静态资源仍全量扫描。
			if strings.HasSuffix(path, "_test.go") || strings.Contains(filepath.ToSlash(path), "/tests/") {
				return nil
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			for _, item := range forbidden {
				if item.re.Match(data) {
					rel, _ := filepath.Rel(root, path)
					t.Errorf("%s 命中禁止模式：%s", rel, item.label)
				}
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}
