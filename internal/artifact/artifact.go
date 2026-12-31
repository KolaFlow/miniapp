// Package artifact builds the versioned data files shared by the Mini App demo
// and its static host. Generated files remain deterministic and are checked
// against source. Public-repo inputs under modules/ and contracts/ are synthetic.
package artifact

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/KolaFlow/KolaFlow_MiniApp/internal/modulecatalog"
	"github.com/KolaFlow/KolaFlow_MiniApp/internal/surgelog"
)

const (
	ModuleMetaPath      = "contracts/module-meta.json"
	ModuleCatalogPath   = "miniapp/module-catalog.json"
	AppMetaPath         = "miniapp/app-meta.json"
	LegacyModulesJSPath = "miniapp/modules-data.js"
	SurgeLogJSONPath    = "miniapp/surge-log.json"
	ReleaseManifestPath = "miniapp/release-manifest.json"
	IndexPath           = "miniapp/index.html"
	IndexTemplatePath   = "internal/artifact/index.template.html"
	TablerWrapperPath   = "miniapp/vendor/tabler.css"
)

var (
	buildIDRe = regexp.MustCompile(`^[0-9a-f]{12}$`)
	sha256Re  = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

type FileRef struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
	Bytes  int    `json:"bytes"`
}

type Manifest struct {
	SchemaVersion int       `json:"schemaVersion"`
	Build         string    `json:"build"`
	Artifacts     []FileRef `json:"artifacts"`
	Inputs        []FileRef `json:"inputs"`
}

type Result struct {
	Build string
	Files map[string][]byte
}

// Options 控制一次构建的可选扩展与资源校验基址。公开构建使用零值即可；
// 私有装配可通过 Extensions 注入固定本地脚本，不改变公开默认产物。
type Options struct {
	Extensions      []string
	ResourceBaseURL string
	// ReleaseMeta 是可选显式发布展示元数据（JSON 字节）；nil 时使用内置合成样例。
	ReleaseMeta []byte
}

// Build renders all deterministic artifacts in memory.
func Build(base string) (Result, error) {
	return BuildWithOptions(base, Options{})
}

// BuildWithOptions 以显式输入根 base 构建全部产物；默认使用合成样例且无扩展。
func BuildWithOptions(base string, opts Options) (Result, error) {
	if err := validateSchemas(base); err != nil {
		return Result{}, err
	}
	var release *modulecatalog.ReleaseMeta
	if opts.ReleaseMeta != nil {
		if err := validateJSONAgainstSchema(base, "contracts/release.schema.json", "release metadata", opts.ReleaseMeta); err != nil {
			return Result{}, err
		}
		parsed, err := modulecatalog.ParseReleaseMeta(opts.ReleaseMeta)
		if err != nil {
			return Result{}, err
		}
		release = parsed
	}

	readme, err := os.ReadFile(filepath.Join(base, "modules", "README.md"))
	if err != nil {
		return Result{}, fmt.Errorf("读取模块总览失败：%w", err)
	}
	mods, err := modulecatalog.Parse(string(readme))
	if err != nil {
		return Result{}, err
	}
	modulecatalog.FillUpdated(mods, filepath.Join(base, "modules"))
	metaData, err := os.ReadFile(filepath.Join(base, ModuleMetaPath))
	if err != nil {
		return Result{}, fmt.Errorf("读取 %s 失败：%w", ModuleMetaPath, err)
	}
	if err := validateJSONAgainstSchema(base, "contracts/module-meta.schema.json", ModuleMetaPath, metaData); err != nil {
		return Result{}, err
	}
	meta, err := modulecatalog.LoadMetadata(filepath.Join(base, ModuleMetaPath))
	if err != nil {
		return Result{}, err
	}
	if err := modulecatalog.ApplyMetadata(mods, meta); err != nil {
		return Result{}, err
	}
	links, err := modulecatalog.LoadLinks(filepath.Join(base, "miniapp", "links.json"))
	if err != nil {
		return Result{}, err
	}
	miniappArtifacts, err := modulecatalog.BuildArtifactsWithRelease(mods, links, release)
	if err != nil {
		return Result{}, err
	}

	surgeDoc, err := loadSurgeLog(base)
	if err != nil {
		return Result{}, err
	}
	surgeJSON, err := surgelog.RenderJSON(surgeDoc)
	if err != nil {
		return Result{}, err
	}
	if _, err := surgelog.DecodeJSON(surgeJSON); err != nil {
		return Result{}, fmt.Errorf("生成 surge-log.json 失败：%w", err)
	}

	indexBytes, err := os.ReadFile(filepath.Join(base, IndexTemplatePath))
	if err != nil {
		return Result{}, fmt.Errorf("读取页面模板 %s 失败：%w", IndexTemplatePath, err)
	}
	miniappDir := filepath.Join(base, "miniapp")
	index, err := modulecatalog.RenderScriptVersionsWithExtensions(string(indexBytes), miniappDir, miniappArtifacts.BuildID, opts.Extensions)
	if err != nil {
		return Result{}, err
	}
	index, err = surgelog.ReplaceTag(index, surgelog.Hash(string(surgeJSON)))
	if err != nil {
		return Result{}, err
	}
	index, err = modulecatalog.RenderAssetVersions(index, miniappDir)
	if err != nil {
		return Result{}, err
	}
	baseURL := opts.ResourceBaseURL
	if baseURL == "" {
		baseURL = DefaultResourceBaseURL
	}
	if err := ValidateResources(index, miniappDir, baseURL, opts.Extensions); err != nil {
		return Result{}, err
	}
	wrapper, err := modulecatalog.RenderTablerWrapper(miniappDir)
	if err != nil {
		return Result{}, err
	}

	files := map[string][]byte{
		ModuleCatalogPath:   miniappArtifacts.ModuleCatalog,
		AppMetaPath:         miniappArtifacts.AppMeta,
		LegacyModulesJSPath: miniappArtifacts.LegacyJS,
		SurgeLogJSONPath:    surgeJSON,
		IndexPath:           []byte(index),
		TablerWrapperPath:   wrapper,
	}
	if err := validateCatalogJSON(files[ModuleCatalogPath]); err != nil {
		return Result{}, err
	}
	if err := validateAppMetaJSON(files[AppMetaPath]); err != nil {
		return Result{}, err
	}
	for _, contract := range []struct {
		schema string
		path   string
	}{
		{"contracts/module-catalog.schema.json", ModuleCatalogPath},
		{"contracts/miniapp.schema.json", AppMetaPath},
		{"contracts/surge-log.schema.json", SurgeLogJSONPath},
	} {
		if err := validateJSONAgainstSchema(base, contract.schema, contract.path, files[contract.path]); err != nil {
			return Result{}, err
		}
	}

	inputs, err := collectInputs(base, surgeJSON, opts.Extensions, opts.ReleaseMeta)
	if err != nil {
		return Result{}, err
	}
	artifactRefs := make([]FileRef, 0, len(files))
	for name, data := range files {
		artifactRefs = append(artifactRefs, fileRef(name, data))
	}
	slices.SortFunc(artifactRefs, func(a, b FileRef) int {
		return strings.Compare(a.Path, b.Path)
	})
	manifest, err := marshalJSON(Manifest{
		SchemaVersion: 1,
		Build:         miniappArtifacts.BuildID,
		Artifacts:     artifactRefs,
		Inputs:        inputs,
	})
	if err != nil {
		return Result{}, err
	}
	if err := ValidateManifest(manifest); err != nil {
		return Result{}, err
	}
	if err := validateJSONAgainstSchema(base, "contracts/release-manifest.schema.json", ReleaseManifestPath, manifest); err != nil {
		return Result{}, err
	}
	files[ReleaseManifestPath] = manifest
	return Result{Build: miniappArtifacts.BuildID, Files: files}, nil
}

// outputFilePath 把 manifest 的逻辑路径（miniapp/...）映射到实际输出位置。
// outputDir 为空时沿用仓库内 miniapp/；显式输出目录时保留 miniapp/ 下的相对结构。
func outputFilePath(base, outputDir, logical string) string {
	if outputDir == "" {
		return filepath.Join(base, filepath.FromSlash(logical))
	}
	rel := strings.TrimPrefix(filepath.ToSlash(logical), "miniapp/")
	return filepath.Join(outputDir, filepath.FromSlash(rel))
}

// Check rebuilds all artifacts and reports files that differ from disk.
func Check(base string) error {
	return CheckWithOptions(base, "", Options{})
}

// CheckWithOptions 按显式输入根、输出目录与构建选项重新生成并校验漂移。
func CheckWithOptions(base, outputDir string, opts Options) error {
	result, err := BuildWithOptions(base, opts)
	if err != nil {
		return err
	}
	var problems []string
	for name, want := range result.Files {
		got, err := os.ReadFile(outputFilePath(base, outputDir, name))
		switch {
		case os.IsNotExist(err):
			problems = append(problems, name+" 缺失")
		case err != nil:
			problems = append(problems, name+" 读取失败："+err.Error())
		case !bytes.Equal(got, want):
			problems = append(problems, name+" 与源码生成结果不一致")
		}
	}
	slices.Sort(problems)
	if len(problems) > 0 {
		return fmt.Errorf("%d 个 artifact 漂移（首个：%s）", len(problems), problems[0])
	}
	return nil
}

// Write persists a completed build result.
func Write(base string, result Result) ([]string, error) {
	return WriteTo(base, "", result)
}

// WriteTo 把构建结果写入显式输出目录（空则写入 <base>/miniapp）。
func WriteTo(base, outputDir string, result Result) ([]string, error) {
	names := make([]string, 0, len(result.Files))
	for name := range result.Files {
		names = append(names, name)
	}
	slices.Sort(names)
	var changed []string
	for _, name := range names {
		want := result.Files[name]
		path := outputFilePath(base, outputDir, name)
		got, err := os.ReadFile(path)
		if err == nil && bytes.Equal(got, want) {
			continue
		}
		if err != nil && !os.IsNotExist(err) {
			return changed, err
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return changed, err
		}
		if err := os.WriteFile(path, want, 0o644); err != nil {
			return changed, err
		}
		changed = append(changed, name)
	}
	return changed, nil
}

func loadSurgeLog(base string) (surgelog.Doc, error) {
	jsonPath := filepath.Join(base, SurgeLogJSONPath)
	data, err := os.ReadFile(jsonPath)
	if err != nil {
		return surgelog.Doc{}, fmt.Errorf("读取 %s 失败（示例数据应随仓库提供）：%w", SurgeLogJSONPath, err)
	}
	return surgelog.DecodeJSON(data)
}

func collectInputs(base string, surgeJSON []byte, extensions []string, releaseMeta []byte) ([]FileRef, error) {
	// miniapp/index.html、miniapp/vendor/tabler.css 本身是构建输出（见 manifest.artifacts），
	// 从模板/内嵌模板重建，不把磁盘旧内容当输入；surge-log.json 同时记入 inputs 与 artifacts，
	// 保证手改数据会让 manifest 漂移并可被 build --check 发现。
	paths := []string{
		ModuleMetaPath,
		"modules/README.md",
		"miniapp/links.json",
		"miniapp/app.css",
		"miniapp/app.js",
		"miniapp/tabler-luma.css",
		"miniapp/tokens.css",
		"miniapp/tide.css",
		"miniapp/detail.css",
		"miniapp/shelf.css",
		"miniapp/catalog-updates.css",
		"miniapp/console-live.js",
		"miniapp/catalog-core.js",
		"miniapp/public-catalog-adapter.js",
		"miniapp/shelf.js",
		"miniapp/explore.js",
		"miniapp/catalog-updates.js",
		"miniapp/vendor/LICENSE.tabler",
		"miniapp/vendor/tabler.part1.css",
		"miniapp/vendor/tabler.part2.css",
		"internal/artifact/artifact.go",
		"internal/artifact/schema.go",
		"internal/artifact/index.template.html",
		"internal/modulecatalog/modulecatalog.go",
		"internal/modulecatalog/tabler.template.css",
		"internal/surgelog/surgelog.go",
	}
	contractFiles, err := filepath.Glob(filepath.Join(base, "contracts", "*.json"))
	if err != nil {
		return nil, err
	}
	sortAbsolute(contractFiles)
	for _, path := range contractFiles {
		rel, err := filepath.Rel(base, path)
		if err != nil {
			return nil, err
		}
		paths = append(paths, filepath.ToSlash(rel))
	}
	modules, err := filepath.Glob(filepath.Join(base, "modules", "*.sgmodule"))
	if err != nil {
		return nil, err
	}
	sortAbsolute(modules)
	for _, path := range modules {
		rel, err := filepath.Rel(base, path)
		if err != nil {
			return nil, err
		}
		paths = append(paths, filepath.ToSlash(rel))
	}
	paths = uniqueSorted(paths)
	for _, name := range extensions {
		paths = append(paths, "miniapp/"+name)
	}
	paths = uniqueSorted(paths)
	refs := make([]FileRef, 0, len(paths))
	for _, name := range paths {
		data, err := os.ReadFile(filepath.Join(base, filepath.FromSlash(name)))
		if err != nil {
			return nil, fmt.Errorf("读取输入 %s 失败：%w", name, err)
		}
		refs = append(refs, fileRef(name, data))
	}
	refs = append(refs, fileRef(SurgeLogJSONPath, surgeJSON))
	if len(releaseMeta) > 0 {
		refs = append(refs, fileRef("release-meta.json", releaseMeta))
	}
	slices.SortFunc(refs, func(a, b FileRef) int {
		return strings.Compare(a.Path, b.Path)
	})
	return refs, nil
}

func sortAbsolute(paths []string) {
	slices.Sort(paths)
}

func uniqueSorted(values []string) []string {
	slices.Sort(values)
	return slices.Compact(values)
}

func fileRef(name string, data []byte) FileRef {
	sum := sha256.Sum256(data)
	return FileRef{Path: filepath.ToSlash(name), SHA256: hex.EncodeToString(sum[:]), Bytes: len(data)}
}

func marshalJSON(value any) ([]byte, error) {
	b, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

func validateSchemas(base string) error {
	paths, err := filepath.Glob(filepath.Join(base, "contracts", "*.schema.json"))
	if err != nil {
		return err
	}
	if len(paths) == 0 {
		return fmt.Errorf("contracts/ 下没有 JSON Schema")
	}
	sortAbsolute(paths)
	for _, path := range paths {
		rel, err := filepath.Rel(base, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		schema, err := loadSchema(base, rel)
		if err != nil {
			return err
		}
		doc, _ := schema.(map[string]any)
		if _, ok := doc["$schema"].(string); !ok {
			return fmt.Errorf("%s 缺少 $schema", rel)
		}
		if _, ok := doc["$id"].(string); !ok {
			return fmt.Errorf("%s 缺少 $id", rel)
		}
	}
	return nil
}

func validateCatalogJSON(data []byte) error {
	var catalog modulecatalog.ModuleCatalog
	if err := json.Unmarshal(data, &catalog); err != nil {
		return err
	}
	if catalog.SchemaVersion != 1 || !buildIDRe.MatchString(catalog.Build) || len(catalog.Modules) == 0 {
		return fmt.Errorf("module-catalog.json 头字段不合法")
	}
	names := make(map[string]bool, len(catalog.Modules))
	slugs := make(map[string]bool, len(catalog.Modules))
	for _, mod := range catalog.Modules {
		if mod.Name == "" || mod.Slug == "" || names[mod.Name] || slugs[mod.Slug] {
			return fmt.Errorf("module-catalog.json 存在空值或重复模块：%q", mod.Name)
		}
		names[mod.Name] = true
		slugs[mod.Slug] = true
	}
	return nil
}

func validateAppMetaJSON(data []byte) error {
	var app modulecatalog.AppMeta
	if err := json.Unmarshal(data, &app); err != nil {
		return err
	}
	if app.SchemaVersion != 1 || app.Version == "" || len(app.Changelog) == 0 ||
		!strings.HasPrefix(app.InstallBase, "https://") {
		return fmt.Errorf("app-meta.json 头字段不合法")
	}
	return nil
}

// ValidateManifest checks the release manifest shape and hash inventory.
func ValidateManifest(data []byte) error {
	var manifest Manifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		return err
	}
	if manifest.SchemaVersion != 1 || !buildIDRe.MatchString(manifest.Build) ||
		len(manifest.Artifacts) == 0 || len(manifest.Inputs) == 0 {
		return fmt.Errorf("release-manifest.json 头字段不合法")
	}
	for _, group := range [][]FileRef{manifest.Artifacts, manifest.Inputs} {
		for _, ref := range group {
			if ref.Path == "" || !sha256Re.MatchString(ref.SHA256) || ref.Bytes < 0 {
				return fmt.Errorf("release-manifest.json 文件引用不合法：%+v", ref)
			}
		}
	}
	return nil
}
