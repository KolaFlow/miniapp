package main

import (
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func copyTree(t *testing.T, src, dst string) {
	t.Helper()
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
}

func TestBuildCLIExplicitInputOutputAndExtension(t *testing.T) {
	repo, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	input := t.TempDir()
	copyTree(t, repo, input)
	if err := os.WriteFile(filepath.Join(input, "miniapp", "local-ext.js"), []byte("window.__ext = 1;\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	out := t.TempDir()
	args := []string{"--input", input, "--output", out, "--extension", "local-ext.js"}
	if err := buildRun(args); err != nil {
		t.Fatalf("显式输入/输出构建失败：%v", err)
	}
	index, err := os.ReadFile(filepath.Join(out, "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	if !contains(string(index), `<script src="local-ext.js?v=`) {
		t.Fatal("CLI --extension 未注入本地扩展脚本")
	}
	if !contains(string(index), `src="app.js?v=`) {
		t.Fatal("显式输出目录应包含 index.html 及核心脚本")
	}
	if err := buildRun(append(args, "--check")); err != nil {
		t.Fatalf("显式输出目录 --check 应通过：%v", err)
	}
	if err := buildRun([]string{"--input", input, "--output", out, "--extension", "https://evil.example/x.js"}); err == nil {
		t.Fatal("远程扩展脚本应被拒绝")
	}
}

func TestBuildCLIExplicitReleaseMeta(t *testing.T) {
	repo, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	input := t.TempDir()
	copyTree(t, repo, input)
	out := t.TempDir()
	metaPath := filepath.Join(t.TempDir(), "release.json")
	meta := `{"schemaVersion":1,"version":"3.2.1","codename":"Fixture","changelog":[{"version":"3.2.1","date":"2026-12-22","items":["命令行显式元数据"]}]}`
	if err := os.WriteFile(metaPath, []byte(meta), 0o644); err != nil {
		t.Fatal(err)
	}
	args := []string{"--input", input, "--output", out, "--release-meta", metaPath}
	if err := buildRun(args); err != nil {
		t.Fatalf("--release-meta 构建失败：%v", err)
	}
	appMeta, err := os.ReadFile(filepath.Join(out, "app-meta.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !contains(string(appMeta), `"version": "3.2.1"`) || !contains(string(appMeta), "命令行显式元数据") {
		t.Fatal("--release-meta 未写入 app-meta.json")
	}
	modulesData, err := os.ReadFile(filepath.Join(out, "modules-data.js"))
	if err != nil {
		t.Fatal(err)
	}
	if !contains(string(modulesData), `window.APP_VERSION = "3.2.1";`) {
		t.Fatal("--release-meta 未写入 modules-data.js")
	}
	if err := buildRun(append(args, "--check")); err != nil {
		t.Fatalf("显式元数据输出 --check 应通过：%v", err)
	}
	badMeta := filepath.Join(t.TempDir(), "bad.json")
	if err := os.WriteFile(badMeta, []byte(`{"schemaVersion":1,"version":"3.2.1"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := buildRun([]string{"--input", input, "--output", t.TempDir(), "--release-meta", badMeta}); err == nil {
		t.Fatal("非法 release-meta 应被拒绝")
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
