package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"github.com/KolaFlow/KolaFlow_MiniApp/internal/artifact"
)

// extensionFlags 收集可重复的 --extension 参数，保持声明顺序。
type extensionFlags []string

func (e *extensionFlags) String() string { return fmt.Sprint([]string(*e)) }
func (e *extensionFlags) Set(value string) error {
	*e = append(*e, value)
	return nil
}

func buildRun(args []string) error {
	base := root()
	flags := flag.NewFlagSet("build", flag.ExitOnError)
	check := flags.Bool("check", false, "只校验生成物是否与源码一致")
	input := flags.String("input", "", "显式输入根目录（默认：向上查找 go.mod 的仓库根）")
	output := flags.String("output", "", "显式输出目录（默认：<输入根>/miniapp）")
	baseURL := flags.String("base-url", artifact.DefaultResourceBaseURL, "部署基址，用于校验页面脚本与样式引用")
	releaseMetaPath := flags.String("release-meta", "", "可选发布展示元数据 JSON 文件（version/codename/changelog）")
	var extensions extensionFlags
	flags.Var(&extensions, "extension", "可选本地扩展脚本文件名（位于 <输入根>/miniapp，可重复声明，按顺序注入）")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("build 不接受位置参数：%v", flags.Args())
	}
	if *input != "" {
		abs, err := filepath.Abs(*input)
		if err != nil {
			return err
		}
		base = abs
	}
	outDir := ""
	if *output != "" {
		abs, err := filepath.Abs(*output)
		if err != nil {
			return err
		}
		outDir = abs
	}
	var releaseMeta []byte
	if *releaseMetaPath != "" {
		abs, err := filepath.Abs(*releaseMetaPath)
		if err != nil {
			return err
		}
		releaseMeta, err = os.ReadFile(abs)
		if err != nil {
			return fmt.Errorf("读取 release-meta 失败：%w", err)
		}
	}
	opts := artifact.Options{
		Extensions:      []string(extensions),
		ResourceBaseURL: *baseURL,
		ReleaseMeta:     releaseMeta,
	}
	return buildMiniapp(base, outDir, *check, opts)
}

func buildMiniapp(base, outDir string, check bool, opts artifact.Options) error {
	if check {
		if err := artifact.CheckWithOptions(base, outDir, opts); err != nil {
			return err
		}
		fmt.Println("artifact 与源码一致")
		return nil
	}
	result, err := artifact.BuildWithOptions(base, opts)
	if err != nil {
		return err
	}
	changed, err := artifact.WriteTo(base, outDir, result)
	if err != nil {
		return err
	}
	if len(changed) == 0 {
		fmt.Printf("artifact 已是最新（build %s）\n", result.Build)
		return nil
	}
	fmt.Printf("已更新 %d 个 artifact（build %s）：\n", len(changed), result.Build)
	for _, name := range changed {
		fmt.Println("  " + name)
	}
	return nil
}
