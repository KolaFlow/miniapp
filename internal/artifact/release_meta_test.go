package artifact

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildWithExplicitReleaseMetaOverridesDisplayMetadata(t *testing.T) {
	root := copyRepo(t)
	releaseMeta := []byte(`{
  "schemaVersion": 1,
  "version": "9.8.7",
  "codename": "Fixture",
  "changelog": [
    {"version": "9.8.7", "date": "2026-12-22", "items": ["显式发布元数据条目"]},
    {"version": "9.8.6", "date": "2026-12-21", "items": ["上一版本条目"]}
  ]
}
`)
	result, err := BuildWithOptions(root, Options{ReleaseMeta: releaseMeta})
	if err != nil {
		t.Fatal(err)
	}
	var app struct {
		Version   string `json:"version"`
		Changelog []struct {
			Version string   `json:"version"`
			Date    string   `json:"date"`
			Items   []string `json:"items"`
		} `json:"changelog"`
	}
	if err := json.Unmarshal(result.Files[AppMetaPath], &app); err != nil {
		t.Fatal(err)
	}
	if app.Version != "9.8.7" || len(app.Changelog) != 2 || app.Changelog[0].Items[0] != "显式发布元数据条目" {
		t.Fatalf("app-meta 未采用显式发布元数据：%+v", app)
	}
	legacy := string(result.Files[LegacyModulesJSPath])
	for _, want := range []string{
		`window.APP_VERSION = "9.8.7";`,
		`window.APP_CHANGELOG = [{"version":"9.8.7","date":"2026-12-22","items":["显式发布元数据条目"]},{"version":"9.8.6","date":"2026-12-21","items":["上一版本条目"]}];`,
	} {
		if !strings.Contains(legacy, want) {
			t.Errorf("modules-data.js 缺少 %q", want)
		}
	}
	defaultResult, err := Build(root)
	if err != nil {
		t.Fatal(err)
	}
	if result.Build == defaultResult.Build {
		t.Fatal("显式版本变化应改变数据 BuildID")
	}
	var manifest Manifest
	if err := json.Unmarshal(result.Files[ReleaseManifestPath], &manifest); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, ref := range manifest.Inputs {
		if ref.Path == "release-meta.json" {
			found = true
			if ref.Bytes != len(releaseMeta) || ref.SHA256 != fileRef("release-meta.json", releaseMeta).SHA256 {
				t.Fatalf("release-meta.json 输入摘要不一致：%+v", ref)
			}
		}
	}
	if !found {
		t.Fatal("release-manifest inputs 应记录 release-meta.json")
	}
	again, err := BuildWithOptions(root, Options{ReleaseMeta: releaseMeta})
	if err != nil || again.Build != result.Build || !bytes.Equal(again.Files[ReleaseManifestPath], result.Files[ReleaseManifestPath]) {
		t.Fatal("显式发布元数据构建应保持确定性")
	}
	out := t.TempDir()
	if _, err := WriteTo(root, out, result); err != nil {
		t.Fatal(err)
	}
	if err := CheckWithOptions(root, out, Options{ReleaseMeta: releaseMeta}); err != nil {
		t.Fatalf("显式发布元数据 Check 应通过：%v", err)
	}
}

func TestExplicitReleaseMetaRejectsInvalidMetadata(t *testing.T) {
	root := copyRepo(t)
	valid := `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[{"version":"2.0.0","date":"2026-12-22","items":["x"]}]}`
	cases := map[string]string{
		"unknown key":      `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[{"version":"2.0.0","date":"2026-12-22","items":["x"]}],"extra":1}`,
		"bad version":      `{"schemaVersion":1,"version":"2.0","codename":"Fixture","changelog":[{"version":"2.0","date":"2026-12-22","items":["x"]}]}`,
		"empty changelog":  `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[]}`,
		"missing codename": `{"schemaVersion":1,"version":"2.0.0","changelog":[{"version":"2.0.0","date":"2026-12-22","items":["x"]}]}`,
		"bad date":         `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[{"version":"2.0.0","date":"2026-02-30","items":["x"]}]}`,
		"first mismatch":   `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[{"version":"1.9.9","date":"2026-12-22","items":["x"]}]}`,
		"not descending":   `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[{"version":"2.0.0","date":"2026-12-22","items":["x"]},{"version":"2.0.0","date":"2026-12-21","items":["y"]}]}`,
		"empty item":       `{"schemaVersion":1,"version":"2.0.0","codename":"Fixture","changelog":[{"version":"2.0.0","date":"2026-12-22","items":[""]}]}`,
		"invalid json":     `{`,
	}
	if _, err := BuildWithOptions(root, Options{ReleaseMeta: []byte(valid)}); err != nil {
		t.Fatalf("样例元数据应通过：%v", err)
	}
	for name, raw := range cases {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "release.json")
			if err := os.WriteFile(path, []byte(raw), 0o644); err != nil {
				t.Fatal(err)
			}
			if _, err := BuildWithOptions(root, Options{ReleaseMeta: []byte(raw)}); err == nil {
				t.Fatalf("%s 应被拒绝", name)
			}
		})
	}
}
