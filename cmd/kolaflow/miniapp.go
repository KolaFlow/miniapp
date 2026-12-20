package main

import (
	"flag"
	"fmt"

	"github.com/KolaFlow/KolaFlow_MiniApp/internal/artifact"
)

func buildRun(args []string) error {
	base := root()
	flags := flag.NewFlagSet("build", flag.ExitOnError)
	check := flags.Bool("check", false, "只校验生成物是否与源码一致")
	if err := flags.Parse(args); err != nil {
		return err
	}
	return buildMiniapp(base, *check)
}

func buildMiniapp(base string, check bool) error {
	if check {
		if err := artifact.Check(base); err != nil {
			return err
		}
		fmt.Println("artifact 与源码一致")
		return nil
	}
	result, err := artifact.Build(base)
	if err != nil {
		return err
	}
	changed, err := artifact.Write(base, result)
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
