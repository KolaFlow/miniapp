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

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
