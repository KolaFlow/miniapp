// Package surgelog 提供 Mini App 使用的 Surge 更新日志数据模型、JSON 规范化与
// 内容哈希工具。公开仓库只保留离线渲染与校验所需的最小实现，不包含任何抓取逻辑。
package surgelog

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

// RawSection 还原一条更新说明中的小节：标题 + 说明段落 + 要点列表。
type RawSection struct {
	Level int      `json:"level"` // 3 / 4，用于层级缩进
	Title string   `json:"title,omitempty"`
	Paras []string `json:"paras,omitempty"`
	Items []string `json:"items,omitempty"`
}

// Version 是一个版本条目。
type Version struct {
	Version     string       `json:"version"`
	Build       string       `json:"build,omitempty"`
	Date        string       `json:"date,omitempty"`
	Beta        bool         `json:"beta,omitempty"`
	Tag         string       `json:"tag,omitempty"`
	Summary     string       `json:"summary,omitempty"`
	Items       []string     `json:"items,omitempty"`
	RawSections []RawSection `json:"rawSections,omitempty"`
	ItemsLang   string       `json:"itemsLang,omitempty"`
	Source      string       `json:"source,omitempty"`
}

// Platform 是一个平台的正式版更新集合。
type Platform struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Versions []Version `json:"versions"`
}

// BetaPost 是一条 Beta 更新说明。
type BetaPost struct {
	ID       string        `json:"id"`
	Date     string        `json:"date"`
	Platform string        `json:"platform"`
	Title    string        `json:"title"`
	Sections []BetaSection `json:"sections,omitempty"`
	Items    []string      `json:"items,omitempty"`
	Lang     string        `json:"lang,omitempty"`
	ReplyTo  int           `json:"replyTo,omitempty"`
}

// BetaSection 是一条消息内部的一个平台段。
type BetaSection struct {
	Platform string   `json:"platform"`
	Items    []string `json:"items"`
}

// Doc 是整份更新日志。
type Doc struct {
	Stable []Platform `json:"stable"`
	Beta   []BetaPost `json:"beta,omitempty"`
}

type Artifact struct {
	SchemaVersion int        `json:"schemaVersion"`
	Stable        []Platform `json:"stable"`
	Beta          []BetaPost `json:"beta,omitempty"`
}

// RenderJSON emits the versioned data contract consumed by the Mini App.
func RenderJSON(doc Doc) ([]byte, error) {
	beta := make([]BetaPost, len(doc.Beta))
	for i, post := range doc.Beta {
		beta[i] = post
		if len(post.Sections) > 0 {
			sections := make([]BetaSection, len(post.Sections))
			for j, section := range post.Sections {
				if section.Items == nil {
					section.Items = []string{}
				}
				sections[j] = section
			}
			beta[i].Sections = sections
		}
	}
	b, err := json.MarshalIndent(Artifact{
		SchemaVersion: 1,
		Stable:        doc.Stable,
		Beta:          beta,
	}, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

// DecodeJSON parses the versioned artifact and rejects unsupported schemas.
func DecodeJSON(data []byte) (Doc, error) {
	var artifact Artifact
	if err := json.Unmarshal(data, &artifact); err != nil {
		return Doc{}, err
	}
	if artifact.SchemaVersion != 1 {
		return Doc{}, fmt.Errorf("surge-log schemaVersion 应为 1，得到 %d", artifact.SchemaVersion)
	}
	if len(artifact.Stable) == 0 {
		return Doc{}, fmt.Errorf("surge-log 没有 stable 平台数据")
	}
	return Doc{Stable: artifact.Stable, Beta: artifact.Beta}, nil
}

// Hash 取内容哈希前 12 位，用作 index.html 的 ?v= 缓存破坏参数。
func Hash(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])[:12]
}

var surgeVerRe = regexp.MustCompile(`<meta name="surge-log-ver" content="[0-9a-f]*">`)

// ReplaceTag 把 index.html 里的 surge-log-ver meta 更新为当前内容哈希。
func ReplaceTag(htmlText, hash string) (string, error) {
	if !surgeVerRe.MatchString(htmlText) {
		return "", fmt.Errorf(`miniapp/index.html 里找不到 name="surge-log-ver" 的 meta 标签`)
	}
	return surgeVerRe.ReplaceAllString(htmlText, `<meta name="surge-log-ver" content="`+hash+`">`), nil
}

// CheckLocal 只校验本地一致性（不联网）：meta 里的版本号是否等于 surge-log.json 的内容哈希。
func CheckLocal(htmlText, js string) error {
	want := Hash(js)
	if !strings.Contains(htmlText, `name="surge-log-ver" content="`+want+`"`) {
		return fmt.Errorf("miniapp/index.html 的 surge-log-ver 不是 %s，请运行构建命令", want)
	}
	return nil
}
