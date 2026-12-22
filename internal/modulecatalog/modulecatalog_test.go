package modulecatalog

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const fixture = `# 示例模块总览

| 模块 | 版本 | MITM | 配套脚本 | 说明 |
| --- | --- | --- | --- | --- |
| [示例去广告](示例去广告.sgmodule) | v1.2.0 | 不需要 | —— | 合成示例：拦截两个示例广告域名；零证书、纯规则 |
| [示例拦截器](示例拦截器.sgmodule) | v1.0.0 | **需要**（示例 CA） | [示例拦截器.js](../scripts/http/示例拦截器.js) | 合成示例：演示 MITM 与脚本声明；仅用于演示 |
| [示例代理](示例代理.sgmodule) | 定稿（外部模块，无版本号） | 不涉及 | —— | 合成示例：代理规则样例 |
`

func TestParse(t *testing.T) {
	mods, err := Parse(fixture)
	if err != nil {
		t.Fatal(err)
	}
	if len(mods) != 3 {
		t.Fatalf("应解析出 3 个模块，得到 %d", len(mods))
	}
	first := mods[0]
	if first.Name != "示例去广告" || first.Version != "v1.2.0" || first.Category != "去广告" ||
		first.MITM != "不需要" || first.Script != "" {
		t.Fatalf("首个模块解析错误：%+v", first)
	}
	if first.Desc != "合成示例：拦截两个示例广告域名" {
		t.Fatalf("说明应按分号截断，得到 %q", first.Desc)
	}
	second := mods[1]
	if second.MITM != "需要" || second.Script != "示例拦截器.js" || second.Category != "其它" {
		t.Fatalf("第二个模块解析错误：%+v", second)
	}
	third := mods[2]
	if third.Version != "定稿" {
		t.Fatalf("版本应截取「定稿」，得到 %q", third.Version)
	}
}

func TestStripMarkdown(t *testing.T) {
	if got := stripMarkdown("**需要**（示例 CA）"); got != "需要（示例 CA）" {
		t.Fatalf("应去掉加粗标记，得到 %q", got)
	}
	if got := stripMarkdown("替换 `[Rule]` 段"); got != "替换 [Rule] 段" {
		t.Fatalf("应去掉反引号，得到 %q", got)
	}
}

func TestCategory(t *testing.T) {
	cases := map[string]string{
		"示例去广告":         "去广告",
		"示例流量面板":        "面板",
		"MTProto Proxy": "代理",
		"示例代理":          "其它",
	}
	for name, want := range cases {
		if got := Category(name); got != want {
			t.Errorf("Category(%q) = %q，期望 %q", name, got, want)
		}
	}
}

func TestAbilitiesAndPublicRawURL(t *testing.T) {
	root := filepath.Join("..", "..")
	data, err := os.ReadFile(filepath.Join(root, "modules", "示例拦截器.sgmodule"))
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	got = append(got, abilitiesOf(string(data))...)
	want := []string{"Script", "MITM", "Rule"}
	if len(got) != len(want) {
		t.Fatalf("能力数量不对：got %v want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("能力顺序不对：got %v want %v", got, want)
		}
	}

	commented := abilitiesOf("#!name=x\n[Script]\n# 仅注释\n\n[MITM]\n; hostname = %APPEND% example.invalid\n[Rule]\n  # DOMAIN,a.invalid,REJECT\n[Panel]\n")
	if len(commented) != 0 {
		t.Fatalf("空白或注释段不应产生能力：%v", commented)
	}

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "测试模块.sgmodule"), []byte("#!name=测试模块\n#!date=2026-12-01\n[Rule]\nDOMAIN,a.invalid,REJECT\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	mods := []Module{{Name: "测试模块"}}
	FillUpdated(mods, dir)
	if !strings.HasPrefix(mods[0].RawURL, "https://raw.githubusercontent.com/KolaFlow/KolaFlow_MiniApp/main/modules/") {
		t.Fatalf("RawURL 未指向公开仓库：%q", mods[0].RawURL)
	}
	if mods[0].RawURL != PublicRawBase+"%E6%B5%8B%E8%AF%95%E6%A8%A1%E5%9D%97.sgmodule" {
		t.Fatalf("RawURL 未按 URL 编码：%q", mods[0].RawURL)
	}
	if len(mods[0].Abilities) != 1 || mods[0].Abilities[0] != "Rule" {
		t.Fatalf("FillUpdated 未填能力：%v", mods[0].Abilities)
	}
	if mods[0].Updated != "2026-12-01" {
		t.Fatalf("FillUpdated 未填日期：%q", mods[0].Updated)
	}
}

func TestBuiltinIcon(t *testing.T) {
	cases := map[string]string{
		"签到":      "i-checkin",
		"余额":      "i-wallet",
		"VPS 服务器": "i-server",
		"机场流量":    "i-traffic",
		"广告拦截":    "i-adalliance",
		"代理":      "i-mtproto",
		"其它":      "i-box",
	}
	for tag, want := range cases {
		if got := builtinIcon(tag, "示例模块"); got != want {
			t.Errorf("builtinIcon(%q) = %q，期望 %q", tag, got, want)
		}
	}
}

func TestBuildArtifactsAndLegacyJS(t *testing.T) {
	mods, err := Parse(fixture)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplyMetadata(mods, Metadata{SchemaVersion: 1, Modules: map[string]ModuleMetadata{
		"示例去广告": {Slug: "demo-adblock"},
		"示例拦截器": {Slug: "demo-interceptor"},
		"示例代理":  {Slug: "demo-proxy"},
	}}); err != nil {
		t.Fatal(err)
	}
	out, err := BuildArtifacts(mods, Links{Bot: "https://t.me/example_bot"})
	if err != nil {
		t.Fatal(err)
	}
	if len(out.BuildID) != 12 {
		t.Fatalf("BuildID 长度应为 12，得到 %q", out.BuildID)
	}
	again, err := BuildArtifacts(mods, Links{Bot: "https://t.me/example_bot"})
	if err != nil || again.BuildID != out.BuildID || string(again.LegacyJS) != string(out.LegacyJS) {
		t.Fatal("相同输入应产生确定性输出")
	}
	for _, want := range []string{
		"window.MODULES = ",
		`"slug": "demo-adblock"`,
		`"script": null`,
		`"install": null`,
		`window.LINKS = { group: null, channel: null, group_id: null, channel_id: null, bot: "https://t.me/example_bot" };`,
		"window.MODULES_BUILD = \"" + out.BuildID + "\"",
		"window.INSTALL_BASE = 'https://miniapp.example.invalid'",
	} {
		if !strings.Contains(string(out.LegacyJS), want) {
			t.Errorf("LegacyJS 缺少 %q", want)
		}
	}
	var catalog ModuleCatalog
	if err := json.Unmarshal(out.ModuleCatalog, &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Modules) != 3 {
		t.Fatalf("catalog 模块数应为 3，得到 %d", len(catalog.Modules))
	}
}

func TestFeedbackOnlyInCatalog(t *testing.T) {
	mods, err := Parse(fixture)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplyMetadata(mods, Metadata{SchemaVersion: 1, Modules: map[string]ModuleMetadata{
		"示例去广告": {Slug: "demo-adblock", FeedbackKeywords: []string{"示例"}, FeedbackLabel: "module/示例"},
		"示例拦截器": {Slug: "demo-interceptor"},
		"示例代理":  {Slug: "demo-proxy"},
	}}); err != nil {
		t.Fatal(err)
	}
	out, err := BuildArtifacts(mods, Links{})
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{`"feedbackKeywords"`, `"feedbackLabel"`} {
		if !strings.Contains(string(out.ModuleCatalog), key) || strings.Contains(string(out.LegacyJS), key) {
			t.Errorf("%s 应仅写入 JSON 模块目录", key)
		}
	}
}

func TestMetadataValidation(t *testing.T) {
	dir := t.TempDir()
	write := func(name, content string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		return p
	}
	if _, err := LoadMetadata(write("bad-slug.json", `{"schemaVersion":1,"modules":{"a":{"slug":"Bad Slug"}}}`)); err == nil {
		t.Fatal("非法 slug 应被拒绝")
	}
	if _, err := LoadMetadata(write("bad-ver.json", `{"schemaVersion":1,"modules":{"a":{"slug":"a","externalVersions":[{"id":"evil:1","relation":"same"}]}}}`)); err == nil {
		t.Fatal("非法 externalVersions ID 应被拒绝")
	}
	if _, err := LoadMetadata(write("bad-feedback.json", `{"schemaVersion":1,"modules":{"a":{"slug":"a","feedbackKeywords":["x"]}}}`)); err == nil {
		t.Fatal("缺少 feedbackLabel 应被拒绝")
	}
	mods, err := Parse(fixture)
	if err != nil {
		t.Fatal(err)
	}
	if err := ApplyMetadata(mods, Metadata{SchemaVersion: 1, Modules: map[string]ModuleMetadata{
		"示例去广告": {Slug: "demo-adblock"},
	}}); err == nil {
		t.Fatal("缺少元数据条目应报错")
	}
	if err := ApplyMetadata(mods, Metadata{SchemaVersion: 1, Modules: map[string]ModuleMetadata{
		"示例去广告": {Slug: "demo-adblock"},
		"示例拦截器": {Slug: "demo-interceptor"},
		"示例代理":  {Slug: "demo-proxy"},
		"多余模块":  {Slug: "extra"},
	}}); err == nil {
		t.Fatal("多余元数据条目应报错")
	}
}

func TestLifecycleContract(t *testing.T) {
	m := Module{Name: "示例去广告", Slug: "demo-adblock", Version: "v1.2.0", Updated: "2026-12-01"}
	rows, err := displayList([]Module{m})
	if err != nil {
		t.Fatal(err)
	}
	item := rows[0]
	if item.ID != "kolaflow:demo-adblock" || item.Source != "kolaflow" || item.Version != m.Version ||
		item.Updated != m.Updated || item.ReleaseChannel != "stable" || item.Status != "active" {
		t.Fatalf("unexpected lifecycle metadata: %+v", item)
	}
	if _, err := displayList([]Module{m, m}); err == nil {
		t.Fatal("duplicate stable ID must fail")
	}
	if _, err := displayList([]Module{{Name: "缺少 slug"}}); err == nil {
		t.Fatal("missing slug must fail")
	}
	for _, meta := range []lifecycleEntry{
		{FirstSeenAt: "2026-02-29"}, {PublishedAt: "2026-1-02"},
		{ReleaseChannel: "unstable"}, {Status: "unknown"},
	} {
		if validateLifecycle(meta) == nil {
			t.Errorf("unexpectedly accepted %+v", meta)
		}
	}
	for _, meta := range []lifecycleEntry{
		{}, {FirstSeenAt: "2024-02-29", PublishedAt: "2024-01-01", ReleaseChannel: "beta", Status: "active", Experimental: true},
	} {
		if err := validateLifecycle(meta); err != nil {
			t.Errorf("unexpected error: %v", err)
		}
	}
}

func TestRenderScriptVersionsAndAssets(t *testing.T) {
	root := filepath.Join("..", "..")
	template, err := os.ReadFile(filepath.Join(root, "internal", "artifact", "index.template.html"))
	if err != nil {
		t.Fatal(err)
	}
	miniappDir := filepath.Join(root, "miniapp")
	html, err := RenderScriptVersions(string(template), miniappDir, "abcdef123456")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(html, `src="modules-data.js?v=abcdef123456"`) {
		t.Fatal("modules-data.js 未使用 BuildID")
	}
	for _, name := range []string{"catalog-core.js", "shelf.js", "explore.js", "console-live.js", "app.js"} {
		if !strings.Contains(html, `src="`+name+`?v=`) {
			t.Errorf("%s 未按内容哈希刷新版本", name)
		}
	}
	if strings.Contains(html, "admin-console.js") {
		t.Fatal("公开页面不应引用 admin-console.js")
	}
	wrapper, err := RenderTablerWrapper(miniappDir)
	if err != nil {
		t.Fatal(err)
	}
	for _, part := range []string{"./tabler.part1.css?v=", "./tabler.part2.css?v="} {
		if !strings.Contains(string(wrapper), part) {
			t.Errorf("vendor/tabler.css 缺少 %s", part)
		}
	}
}

func TestRenderScriptVersionsWithLocalExtensions(t *testing.T) {
	root := filepath.Join("..", "..")
	template, err := os.ReadFile(filepath.Join(root, "internal", "artifact", "index.template.html"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(string(template), LocalExtensionsMarker) != 1 {
		t.Fatal("模板应包含唯一的本地扩展脚本占位")
	}
	// 在临时目录准备核心脚本与扩展脚本，验证占位替换和扩展顺序。
	dir := t.TempDir()
	for _, name := range append([]string{dataScriptName, "telegram-web-app.js"}, contentScriptAssets...) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("// "+name+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"ext-one.js", "ext-two.js"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("// "+name+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	out, err := RenderScriptVersionsWithExtensions(string(template), dir, "abcdef123456", []string{"ext-one.js", "ext-two.js"})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out, LocalExtensionsMarker) {
		t.Fatal("渲染结果不应保留占位注释")
	}
	one := strings.Index(out, `src="ext-one.js?v=`)
	two := strings.Index(out, `src="ext-two.js?v=`)
	app := strings.Index(out, `src="app.js?v=`)
	if one < 0 || two < 0 || app < 0 || one > two || one < app {
		t.Fatalf("扩展脚本应按声明顺序排在核心脚本之后：one=%d two=%d app=%d", one, two, app)
	}
	if !regexp.MustCompile(`src="ext-one\.js\?v=[0-9a-f]{12}" defer></script>`).MatchString(out) {
		t.Fatal("扩展脚本应带内容哈希")
	}

	plain, err := RenderScriptVersions(string(template), dir, "abcdef123456")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(plain, "ext-one.js") || strings.Contains(plain, LocalExtensionsMarker) {
		t.Fatal("无扩展构建不应注入脚本或保留占位")
	}

	for _, bad := range [][]string{
		{"https://evil.example/ext.js"},
		{"../ext-one.js"},
		{"app.js"},
		{"ext-one.js", "ext-one.js"},
		{"missing.js"},
	} {
		if _, err := RenderScriptVersionsWithExtensions(string(template), dir, "abcdef123456", bad); err == nil {
			t.Errorf("非法扩展应失败：%v", bad)
		}
	}

	noMarker := strings.Replace(string(template), LocalExtensionsMarker, "", 1)
	if _, err := RenderScriptVersionsWithExtensions(noMarker, dir, "abcdef123456", nil); err == nil {
		t.Fatal("缺少扩展占位应失败")
	}
	dupMarker := strings.Replace(string(template), LocalExtensionsMarker, LocalExtensionsMarker+"\n  "+LocalExtensionsMarker, 1)
	if _, err := RenderScriptVersionsWithExtensions(dupMarker, dir, "abcdef123456", nil); err == nil {
		t.Fatal("重复扩展占位应失败")
	}
}

func TestLinksValidateRejectsInvalidBot(t *testing.T) {
	for _, ok := range []string{"", "https://t.me/Example_bot"} {
		if err := (Links{Bot: ok}).Validate(); err != nil {
			t.Errorf("合法 bot 被拒绝：%q -> %v", ok, err)
		}
	}
	for _, bad := range []string{
		"http://t.me/example_bot",
		"https://t.me/bot",
		"https://t.me/example",
		"https://evil.example/example_bot",
		"https://t.me/example_bot?startapp=",
	} {
		if err := (Links{Bot: bad}).Validate(); err == nil {
			t.Errorf("非法 bot 应被拒绝：%q", bad)
		}
	}
}
