package artifact

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"
)

var linksAssignmentRe = regexp.MustCompile(`(?s)window\.LINKS = (\{.*?\});`)
var linksFieldRe = regexp.MustCompile(`(\w+):\s*("(?:[^"\\]|\\.)*"|null)`)

// parseWindowLinks 从 modules-data.js 中读取 window.LINKS 字面量。
func parseWindowLinks(t *testing.T, legacyJS []byte) map[string]any {
	t.Helper()
	m := linksAssignmentRe.FindSubmatch(legacyJS)
	if m == nil {
		t.Fatal("modules-data.js 缺少 window.LINKS")
	}
	out := map[string]any{}
	for _, field := range linksFieldRe.FindAllStringSubmatch(string(m[1]), -1) {
		var value any
		if err := json.Unmarshal([]byte(field[2]), &value); err != nil {
			t.Fatalf("解析 window.LINKS.%s 失败：%v", field[1], err)
		}
		out[field[1]] = value
	}
	return out
}

func parseAppMetaLinks(t *testing.T, appMeta []byte) map[string]any {
	t.Helper()
	var doc struct {
		Links map[string]any `json:"links"`
	}
	if err := json.Unmarshal(appMeta, &doc); err != nil {
		t.Fatal(err)
	}
	return doc.Links
}

func writeLinksJSON(t *testing.T, root string, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(root, "miniapp", "links.json"), []byte(content+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestLinksBotDefaultsAndConsistency(t *testing.T) {
	cases := []struct {
		name      string
		linksJSON string
		wantBot   any
		wantKey   bool
	}{
		{
			name:      "bot omitted",
			linksJSON: `{"group":"","channel":"","group_id":"","channel_id":""}`,
			wantBot:   nil,
			wantKey:   false,
		},
		{
			name:      "bot empty",
			linksJSON: `{"group":"","channel":"","group_id":"","channel_id":"","bot":""}`,
			wantBot:   nil,
			wantKey:   false,
		},
		{
			name:      "bot valid",
			linksJSON: `{"group":"https://t.me/+synthetic_group","channel":"https://t.me/+synthetic_channel","group_id":"-1001234567890","channel_id":"-1001234567891","bot":"https://t.me/Example_bot"}`,
			wantBot:   "https://t.me/Example_bot",
			wantKey:   true,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := copyRepo(t)
			writeLinksJSON(t, root, tc.linksJSON)
			result, err := Build(root)
			if err != nil {
				t.Fatal(err)
			}
			appLinks := parseAppMetaLinks(t, result.Files[AppMetaPath])
			jsLinks := parseWindowLinks(t, result.Files[LegacyModulesJSPath])
			_, hasKey := appLinks["bot"]
			if hasKey != tc.wantKey {
				t.Fatalf("app-meta links.bot 存在性不符：has=%v want=%v", hasKey, tc.wantKey)
			}
			if tc.wantBot != nil && appLinks["bot"] != tc.wantBot {
				t.Fatalf("app-meta links.bot=%v want %v", appLinks["bot"], tc.wantBot)
			}
			// window.LINKS 与 app-meta.links 归一化后必须一致：缺省/空串等价于 null。
			normalize := func(src map[string]any) map[string]any {
				out := map[string]any{}
				for _, key := range []string{"group", "channel", "group_id", "channel_id", "bot"} {
					value, ok := src[key]
					if !ok || value == "" || value == nil {
						out[key] = nil
					} else {
						out[key] = value
					}
				}
				return out
			}
			if !reflect.DeepEqual(normalize(appLinks), normalize(jsLinks)) {
				t.Fatalf("app-meta 与 window.LINKS 不一致：%v vs %v", appLinks, jsLinks)
			}
		})
	}
}

func TestLinksBotRejectsInvalidValues(t *testing.T) {
	invalid := []string{
		"http://t.me/example_bot",
		"https://t.me/bot",
		"https://t.me/example",
		"https://t.me/example_bot?start=1",
		"https://t.me/example_bot/",
		"https://evil.example/example_bot",
		"https://t.me/example bot",
		"javascript:alert(1)",
		"https://t.me/example_bot#frag",
	}
	for _, bot := range invalid {
		root := copyRepo(t)
		writeLinksJSON(t, root, `{"group":"","channel":"","group_id":"","channel_id":"","bot":`+string(mustJSON(t, bot))+`}`)
		if _, err := Build(root); err == nil {
			t.Errorf("非法 links.bot 应被拒绝：%q", bot)
		} else if !strings.Contains(err.Error(), "links.bot") {
			t.Errorf("错误信息应指出 links.bot：%q -> %v", bot, err)
		}
	}
	// 契约 schema 本身也约束 links.bot 格式。
	root := copyRepo(t)
	invalidMeta := `{"schemaVersion":1,"version":"1.0.0","changelog":[{"version":"1.0.0","date":"2026-01-01","items":["x"]}],"installBase":"https://x.invalid","links":{"group":"","channel":"","group_id":"","channel_id":"","bot":"https://evil.example/bot"}}`
	if err := validateJSONAgainstSchema(root, "contracts/miniapp.schema.json", "app-meta.json", []byte(invalidMeta)); err == nil {
		t.Fatal("miniapp.schema.json 应拒绝非法 links.bot")
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestBuildWithExplicitInputOutputDirectories(t *testing.T) {
	input := copyRepo(t)
	out := t.TempDir()
	opts := Options{ResourceBaseURL: "https://deploy.example/app/"}
	result, err := BuildWithOptions(input, opts)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := WriteTo(input, out, result); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{
		"app-meta.json", "index.html", "module-catalog.json", "modules-data.js",
		"release-manifest.json", "surge-log.json", filepath.Join("vendor", "tabler.css"),
	} {
		if _, err := os.Stat(filepath.Join(out, name)); err != nil {
			t.Errorf("显式输出目录缺少 %s：%v", name, err)
		}
	}
	if err := CheckWithOptions(input, out, opts); err != nil {
		t.Fatalf("显式输出目录应通过 --check：%v", err)
	}
	// 漂移可被发现。
	indexPath := filepath.Join(out, "index.html")
	data, err := os.ReadFile(indexPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(indexPath, append(data, []byte("\n<!-- drift -->\n")...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := CheckWithOptions(input, out, opts); err == nil {
		t.Fatal("显式输出目录漂移应被 --check 发现")
	}
	if err := CheckWithOptions(input, out, Options{}); err == nil {
		t.Fatal("基址变化也应导致校验失败")
	}
}

func TestExtensionScriptIncludedInInputs(t *testing.T) {
	root := copyRepo(t)
	ext := filepath.Join(root, "miniapp", "local-ext.js")
	if err := os.WriteFile(ext, []byte("window.__localExt = 1;\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	result, err := BuildWithOptions(root, Options{Extensions: []string{"local-ext.js"}})
	if err != nil {
		t.Fatal(err)
	}
	var manifest Manifest
	if err := json.Unmarshal(result.Files[ReleaseManifestPath], &manifest); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, ref := range manifest.Inputs {
		if ref.Path == "miniapp/local-ext.js" {
			found = true
			if ref.SHA256 != "sha256" && len(ref.SHA256) != 64 {
				t.Errorf("扩展输入摘要格式不合法：%+v", ref)
			}
		}
	}
	if !found {
		t.Fatal("扩展脚本应列入 release manifest inputs")
	}
	// 相同输入两次构建保持一致。
	again, err := BuildWithOptions(root, Options{Extensions: []string{"local-ext.js"}})
	if err != nil {
		t.Fatal(err)
	}
	if again.Build != result.Build || string(again.Files[ReleaseManifestPath]) != string(result.Files[ReleaseManifestPath]) {
		t.Fatal("带扩展构建应保持确定性")
	}
}
