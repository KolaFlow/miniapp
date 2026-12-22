// Command kolaflow build | check 用于生成并校验 KolaFlow_MiniApp 的公开静态产物。
//
// 子命令：
//
//	build [--check] [--input DIR] [--output DIR] [--base-url URL] [--extension NAME]
//	    以合成样例数据（或 --input 指定的显式输入根）生成 Miniapp 的 JSON、兼容 JS、
//	    index.html 与 release manifest；--output 指定独立输出目录。
package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

type subcommand struct {
	name string
	help string
	run  func(args []string) error
}

var subcommands = []subcommand{
	{name: "build", help: "  build [--check] [--input DIR] [--output DIR] [--extension NAME]  生成并校验版本化 JSON、兼容脚本、页面与 release manifest", run: buildRun},
}

func usage() {
	fmt.Fprintln(os.Stderr, "用法：kolaflow <子命令> [参数]")
	for _, sc := range subcommands {
		fmt.Fprintln(os.Stderr, sc.help)
	}
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	name := os.Args[1]
	for _, sc := range subcommands {
		if sc.name == name {
			if err := sc.run(os.Args[2:]); err != nil {
				fmt.Fprintln(os.Stderr, "失败："+err.Error())
				os.Exit(1)
			}
			return
		}
	}
	usage()
	os.Exit(2)
}

// root 向上寻找 go.mod，保证在子目录执行也能定位仓库根。
func root() string {
	dir, err := os.Getwd()
	if err != nil {
		return "."
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "go.mod")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return "."
		}
		dir = parent
	}
}

var errUnknownCommand = errors.New("未知子命令")
