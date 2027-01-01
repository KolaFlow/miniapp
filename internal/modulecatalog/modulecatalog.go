// Package modulecatalog 从 modules/README.md 的「模块总览」表抽取展示元数据，
// 生成 miniapp 使用的模块清单。公开仓库中 modules/ 与 contracts/module-meta.json
// 均为合成样例数据，供构建与演示使用。
package modulecatalog

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

//go:embed tabler.template.css
var tablerWrapperTemplate []byte

// PublicRawBase 是示例模块在公开仓库中的源码参考地址前缀。
// 详情页的「查看源码」链接指向它，不再指向任何私有仓库。
const PublicRawBase = "https://raw.githubusercontent.com/KolaFlow/KolaFlow_MiniApp/main/modules/"

// Module 是 miniapp 展示单个模块所需的字段。
type Module struct {
	Name             string
	Slug             string
	Version          string
	Category         string
	MITM             string
	Script           string // 空串 = 无配套脚本
	Install          string // 空串 = 公开镜像未上线
	Desc             string
	Updated          string // 日期 YYYY-MM-DD，取自 #!date（兼容旧 #!desc 回退）
	Author           string // #!author
	Tag              string // #!tag，逗号分隔，前端拆分渲染徽章
	Icon             string // #!icon，空串 = 前端按 IconId 用内置 SVG 图标
	OpenUrl          string // #!openUrl，空串 = 不展示跳转
	IconId           string // 无 #!icon 时按 tag 映射的内置图标 id
	FeedbackKeywords []string
	FeedbackLabel    string
	ExternalVersions []ExternalVersionRef
	Abilities        []string // 从模块文件段推导的能力：Script / MITM / Rule / Panel / 可配参数
	RawURL           string   // 公开仓库示例模块源码参考直链；仅展示/参考，不是安装入口
}

// appVersion 是 Mini App 的展示版本，由维护者手动递增。
// 与 BuildID（数据内容哈希）分工：BuildID 管缓存刷新，appVersion 管给用户看的版本更迭。
const appVersion = "4.2.15"

// changelogEntry 是一条版本变更记录。
type changelogEntry struct {
	Version string   `json:"version"`
	Date    string   `json:"date"`
	Items   []string `json:"items"`
}

// ReleaseMeta 是构建时可选显式读入的产品展示元数据（version/codename/changelog）。
// 公开默认构建使用内置示例；私有装配可通过 --release-meta 显式传入同一契约的 JSON。
type ReleaseMeta struct {
	Version   string
	Codename  string
	Changelog []changelogEntry
}

// DefaultReleaseMeta 返回公开仓库内置的合成展示元数据。
func DefaultReleaseMeta() *ReleaseMeta {
	return &ReleaseMeta{Version: appVersion, Changelog: append([]changelogEntry(nil), appChangelog...)}
}

var releaseVersionRe = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)

// ParseReleaseMeta 严格解析显式发布元数据；版本必须为 semver，日志首项匹配当前版本且严格递减。
func ParseReleaseMeta(data []byte) (*ReleaseMeta, error) {
	var doc struct {
		SchemaVersion int              `json:"schemaVersion"`
		Version       string           `json:"version"`
		Codename      string           `json:"codename"`
		Changelog     []changelogEntry `json:"changelog"`
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("解析 release metadata 失败：%w", err)
	}
	if doc.SchemaVersion != 1 {
		return nil, fmt.Errorf("release metadata schemaVersion 必须为 1")
	}
	if !releaseVersionRe.MatchString(doc.Version) {
		return nil, fmt.Errorf("release metadata version 必须为 MAJOR.MINOR.PATCH：%q", doc.Version)
	}
	if strings.TrimSpace(doc.Codename) == "" || strings.TrimSpace(doc.Codename) != doc.Codename {
		return nil, fmt.Errorf("release metadata codename 不能为空或带首尾空白")
	}
	if len(doc.Changelog) == 0 {
		return nil, fmt.Errorf("release metadata changelog 不能为空")
	}
	versionKey := func(value string) ([]int, bool) {
		if !releaseVersionRe.MatchString(value) {
			return nil, false
		}
		parts := strings.Split(value, ".")
		out := make([]int, 3)
		for i, part := range parts {
			if _, err := fmt.Sscanf(part, "%d", &out[i]); err != nil {
				return nil, false
			}
		}
		return out, true
	}
	compare := func(a, b []int) int {
		for i := 0; i < 3; i++ {
			if a[i] < b[i] {
				return -1
			}
			if a[i] > b[i] {
				return 1
			}
		}
		return 0
	}
	current, ok := versionKey(doc.Version)
	if !ok {
		return nil, fmt.Errorf("release metadata version 非法")
	}
	seen := map[string]bool{}
	var previous []int
	for i, entry := range doc.Changelog {
		key, ok := versionKey(entry.Version)
		if !ok {
			return nil, fmt.Errorf("release metadata changelog[%d].version 非法：%q", i, entry.Version)
		}
		if seen[entry.Version] {
			return nil, fmt.Errorf("release metadata changelog 版本重复：%s", entry.Version)
		}
		seen[entry.Version] = true
		if _, err := time.Parse("2006-01-02", entry.Date); err != nil {
			return nil, fmt.Errorf("release metadata changelog[%d].date 非法：%q", i, entry.Date)
		}
		if len(entry.Items) == 0 {
			return nil, fmt.Errorf("release metadata changelog[%d].items 不能为空", i)
		}
		for j, item := range entry.Items {
			if strings.TrimSpace(item) == "" {
				return nil, fmt.Errorf("release metadata changelog[%d].items[%d] 不能为空", i, j)
			}
		}
		if i == 0 && entry.Version != doc.Version {
			return nil, fmt.Errorf("release metadata changelog 首项 %s 与当前版本 %s 不一致", entry.Version, doc.Version)
		}
		if previous != nil && compare(previous, key) <= 0 {
			return nil, fmt.Errorf("release metadata changelog 必须按版本严格递减")
		}
		previous = key
	}
	if compare(previous, current) > 0 {
		return nil, fmt.Errorf("release metadata 当前版本必须不低于日志首项")
	}
	return &ReleaseMeta{Version: doc.Version, Codename: doc.Codename, Changelog: doc.Changelog}, nil
}

// appChangelog 按版本倒序（新在前），供「我的 → 版本更新日志」展示。
// 公开仓库仅保留合成示例条目。
var appChangelog = []changelogEntry{
	{"4.2.15", "2027-01-02", []string{
		"公开目录改为直读 catalog 公开快照并逐文件校验完整性，公开浏览不再依赖私有后端目录接口",
		"目录与健康状态切换至 catalog data 分支发布，异常时自动回退上一份已验证快照，断网也能打开最近一次目录",
		"新增收录 16 个模块源与 3 位作者，自研模块图标改走公开外链，Surge 与小程序内显示更稳定",
		"旧版客户端目录与安装链接保持兼容，深链与收藏不受数据面切换影响",
	}},
	{"4.2.14", "2026-12-29", []string{
		"导航改版：底栏精简为发现、模块、更新三栏，头像入口唤出右侧抽屉，新增 FREE / MEMBER / ADMIN 分层会员卡",
		"首页最近更新改为阶梯叠卡并更新主视觉文案，首屏骨架占位消除旧列表闪现",
		"模块页合并为全部、应用、作者三标签，分类横滑胶囊与右侧 A–Z 索引轨上线，支持按最新与 A–Z 切换排序",
		"应用分组补齐外部模块，同类与同名多版本折叠为叠卡，模块卡片补齐作者头像",
		"更新页精简分段并合并目录同步与链接检查状态卡；修复复制链接就绪提示不渲染并新增「再点复制」胶囊，修复抽屉、悬浮底栏与索引条定位及控制台原生返回重叠",
	}},
	{"4.2.13", "2026-12-28", []string{
		"小程序主题图标更换为 Tide 潮汐新标识，页头徽标底色同步深青并补齐浏览器 favicon",
		"纯浏览器预览改为只读加载公开目录，详情页新增分享小程序链接，复制按钮明确区分 Surge 安装链接",
	}},
	{"4.2.12", "2026-12-28", []string{
		"外部模块支持展示原生 #!icon= 图标与离线智能语义图标，统一覆盖发现页、模块列表、详情与收藏页",
		"首页最近更新接入模块图标，图片加载失败或缺失时自动降级为语义 SVG，告别单字字母占位",
	}},
	{"4.2.11", "2026-12-28", []string{
		"修复首页长徽章导致的横向溢出，新增三层 overflow-x/grid/pill 截断防护",
		"精简首页最近更新徽章文案并统一新增模块的相对时间口径",
		"作者列表过滤版本与版本描述类伪作者并回退至头像归属人，按模块数降序排列",
	}},
	{"4.2.10", "2026-12-28", []string{
		"更新页「关注更新」卡片归位至关注分段，「规则集索引」卡片移至规则集分段顶部",
		"脚本链接检查改为按任务健康与时效展示状态点，仅在无有效匹配时隐藏失联筛选按钮",
		"模块更新中新增收录按入库日期展示，同名条目补充文件名标识便于区分",
		"淡化自研与外部双库文案区分，统一使用模块库与来源作者展示",
	}},
	{"4.2.9", "2026-12-28", []string{
		"修复外部目录单包分片结构校验导致加载失败的问题",
	}},
	{"4.2.8", "2026-12-28", []string{
		"目录加载支持 bundle 与 meta-bundle 单包并发读取，降低冷启动请求往返",
		"新增 IndexedDB 持久化目录缓存与版本校验秒开路径，不可变分片启用 HTTP 缓存",
	}},
	{"4.2.7", "2026-12-28", []string{
		"生产目录数据面切换至 active 模式，启用 R2 + DO 近实时自动同步与回滚保护",
	}},
	{"4.2.6", "2026-12-28", []string{
		"目录加载改为按版本原子刷新并支持模块别名折叠、迁移提示与转换暂缓阻断",
		"支持 GitHub Release 稳定版模块白名单与 sha256 内容指纹完整保留",
		"修复 Surge 导入转交失败不误报状态并提供重试与复制链接兜底",
		"控制台与更新页 Surge 版本同源并修复返回栈与弹窗焦点恢复",
		"全部 CI 工作流 Action 固定为 40 位 commit SHA",
	}},
	{"4.2.5", "2026-12-23", []string{
		"同步演示元数据版本至 4.2.5，补齐 QA1 无密钥 Playwright 浏览器回归",
		"离线演示模式禁用远程目录与 GitHub 头像请求，确保零外网依赖",
		"支持通过 window.__KOLAFLOW_API_BASE__ 适配子路径与预发联调地址",
	}},
	{"4.2.1", "2026-12-23", []string{
		"修复 Telegram 配置复制兼容性",
		"新增页面顶部与底部浮动快捷按钮",
		"用户控制台展示本人反馈工单进度",
	}},
	{"4.2.0", "2026-12-23", []string{
		"发现页 2×2 Bento 快捷卡新增对应色系左上角微光渐变，提升首屏杂志感与层次辨识度",
		"更新页「最近自研版本」改为横向滑动轨道（scroll-snap），并加大 Surge 时间轴卡片箭头间距",
		"外部 .sgmodule 原始配置预览新增全屏阅读模式入口，支持 safe-top / safe-bottom 沉浸浏览",
		"「我的」页升级为潮汐通行证布局：角色收进用户名旁徽章，已解锁权限状态默认折叠为紧凑绿色状态条",
	}},
	{"4.1.7", "2026-12-23", []string{
		"模块详情 Sheet 瘦身：移除正文与底部栏重复的「复制链接」「收藏」按钮，分享卡片预览改为按需展开",
		"统一外部与自研详情 Sheet 容器样式并适配全屏 safe-top 留白",
		"应用分组内省略重复的「相关版本」副标题，中性化「我的收藏」副标题",
		"作者列表升级为 iOS Inset Grouped 分组卡片并补充五色和谐 Squircle 首字母徽章",
	}},
	{"4.1.6", "2026-12-23", []string{
		"全屏模式新增顶部渐进式毛玻璃遮罩，防止滚动内容穿透 iOS 状态栏与胶囊",
		"修复详情底栏「复制链接」图标按钮被写入长文案导致的竖排溢出",
		"修复作者列表「已关注」按钮被样式覆盖导致的纯深青色无字问题",
		"提高底部悬浮导航岛不透明度并叠加底部轻量渐隐遮罩",
		"防止详情头部日期折断、消除其他版本对照单字孤行并修正更新日志语义标签归类",
	}},
	{"4.1.5", "2026-12-22", []string{
		"修复 Telegram Bot API 8.0+ 全屏模式下顶部浮动胶囊遮挡顶栏：安全区改为叠加计算系统 safeAreaInset 与 Telegram contentSafeAreaInset，并同步微调全屏下顶栏留白",
	}},
	{"4.1.2", "2026-12-22", []string{
		"取消「自研 / 外部」显式双库切换，统一为单一模块库视图并兼容旧链接 ?view=lib / ?view=external",
		"落地同名模块自研前置排序（方案 B）：全部同名模块均保留展示，同名或显式 relation='same' 时自研优先排前",
		"彻底淡化来源差异：移除“自研 / 外部”来源角标、分组标题与双库措辞，恢复发现页语义地标",
		"「我的」页接入 Telegram Bot API 8.0+ 添加到主屏幕（addToHomeScreen）并实时同步添加状态",
	}},
	{"4.1.1", "2026-12-22", []string{
		"Telegram Bot API 8.0+ 移动端启动默认沉浸式全屏（requestFullscreen），动态同步并复位安全区",
		"底部导航升级为悬浮 Liquid Glass 胶囊底栏，补充 OLED 深海氛围光与 iOS Sheet 景深退后动效",
		"发现页快捷入口升级为 2×2 Bento 卡片，海岸 Hero 新增潮汐四时天色与低功耗陀螺仪微视差",
		"配置预览弹窗新增 [Section] 快速跳转 Mini TOC，支持大小写不敏感去重并在关闭时清理状态",
	}},
	{"4.1.0", "2026-12-22", []string{
		"首页新增横滑精选合集轨道（scroll-snap），展示无证书套装、面板监控与社区精选",
		"模块详情 Sheet 新增滚动吸顶缩略栏，下滑查看长配置与日志时头部平滑收缩",
		"小程序更新日志升级为语义节点时间轴（新增 / 优化 / 修复色标），并补齐海岸 Hero 滚动景深视差与夜间玻璃高光边",
	}},
	{"4.0.3", "2026-12-22", []string{
		"外部模块列表与详情补齐五色和谐首字母徽章（海青 / 雾蓝 / 苔绿 / 琥珀 / 暮紫），统一 Squircle 圆角与内描边",
		"更新页顶部新增紧凑目录同步状态条（自研库 / 外部库 / Surge 日志状态点与最近更新日期）",
		"自研与外部配置预览升级为带顶栏（文件名、行数、复制反馈）的深色等宽代码卡",
		"收口全站 --scrim 与 --dock-h 令牌，精校浅色语义徽章 WCAG AA 对比度并统一 tabular-nums 数字排版",
	}},
	{"4.0.2", "2026-12-22", []string{
		"对齐 V4.3 原型：模块详情 Sheet 重构为三段固定布局（固定头部 + 独立滚动正文 + 固定底部「复制 / 收藏 / 导入 Surge」三按钮玻璃栏）",
		"引入五色和谐潮汐图标容器（海青 / 雾蓝 / 苔绿 / 琥珀 / 暮紫），按分类与作者哈希自动配色",
		"补齐 html[data-motion=\"off\"] 后台 WebView 动效冻结防空白兜底，统一 --dock-h 与柔暗 --scrim 遮罩令牌",
	}},
	{"4.0.1", "2026-12-21", []string{
		"视觉层次升级：建立日夜三级表面色阶（画布 / 卡片 / 控件），统一全站潮汐卡片与语义能力徽章",
		"光感与导航重构：海岸灯塔插画新增轻量微动态，底部升级为悬浮毛玻璃导航岛，详情弹层固定吸底导入栏",
		"原生手感融合：补齐收藏/关注弹簧微交互、来源分段滑块、Shimmer 骨架屏与 Telegram 顶底系统栏色同步",
	}},
	{"4.0.0", "2026-12-20", []string{
		"Tide · 潮汐开源示例版本：使用合成模块目录、外部目录与 Surge 更新日志样例运行完整前端",
		"提供会员、非会员、会话过期与服务错误四种演示模式",
	}},
}

var dateRe = regexp.MustCompile(`(\d{4}-\d{2}-\d{2})`)

// Links 是 miniapp 底部入口与会员判定的配置。私有会话用邀请链接（t.me/+hash），
// 空串渲染成 null，前端据此隐藏对应按钮。事实源是 miniapp/links.json，不手改生成文件。
// group_id/channel_id 供服务端 getChatMember 做会员自动白名单，使用 Bot API 完整形式。
type Links struct {
	Group     string `json:"group"`
	Channel   string `json:"channel"`
	GroupID   string `json:"group_id"`
	ChannelID string `json:"channel_id"`
	Bot       string `json:"bot,omitempty"`
}

// botLinkRe 限定 links.bot 为 Telegram Bot 用户名链接，普通跳转直接使用该地址，
// startapp 深链在其后追加 ?startapp=。空串或缺省表示不提供 bot 入口。
var botLinkRe = regexp.MustCompile(`^https://t\.me/[A-Za-z][A-Za-z0-9_]{1,28}[Bb][Oo][Tt]$`)

// Validate 校验链接配置；bot 允许缺省或空串，非空时必须是合法的 Bot 链接。
func (l Links) Validate() error {
	if l.Bot != "" && !botLinkRe.MatchString(l.Bot) {
		return fmt.Errorf("links.bot 必须是 https://t.me/<BotUsername> 形式：%q", l.Bot)
	}
	return nil
}

// LoadLinks 读取链接配置；文件不存在时返回零值（渲染 null），保持向后兼容。
func LoadLinks(path string) (Links, error) {
	var l Links
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return l, nil
	}
	if err != nil {
		return l, err
	}
	if err := json.Unmarshal(b, &l); err != nil {
		return l, fmt.Errorf("解析 %s: %w", path, err)
	}
	if err := l.Validate(); err != nil {
		return l, fmt.Errorf("%s: %w", path, err)
	}
	return l, nil
}

// ExternalVersionRef links a KolaFlow module to a reviewed external-library
// entry. Relation is "same" for the same primary function and "related" for
// adjacent features such as check-in, unlock, desktop, or bundle modules.
type ExternalVersionRef struct {
	ID       string `json:"id"`
	Relation string `json:"relation"`
}

// ModuleMetadata stores facts that cannot live in a Surge module header.
type ModuleMetadata struct {
	Slug             string               `json:"slug"`
	Category         string               `json:"category,omitempty"`
	IconID           string               `json:"iconId,omitempty"`
	FeedbackKeywords []string             `json:"feedbackKeywords,omitempty"`
	FeedbackLabel    string               `json:"feedbackLabel,omitempty"`
	ExternalVersions []ExternalVersionRef `json:"externalVersions,omitempty"`
}

type Metadata struct {
	SchemaVersion int                       `json:"schemaVersion"`
	Modules       map[string]ModuleMetadata `json:"modules"`
}

var metadataSlugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

var externalVersionIDRe = regexp.MustCompile(`^zhiaon:[A-Za-z0-9._~-]+$`)

func validateExternalVersions(name string, refs []ExternalVersionRef) error {
	seen := make(map[string]bool, len(refs))
	for _, ref := range refs {
		if !externalVersionIDRe.MatchString(ref.ID) {
			return fmt.Errorf("模块 %q 的 externalVersions 含非法外部 ID %q", name, ref.ID)
		}
		if ref.Relation != "same" && ref.Relation != "related" {
			return fmt.Errorf("模块 %q 的 externalVersions %q 关系应为 same 或 related，得到 %q", name, ref.ID, ref.Relation)
		}
		if seen[ref.ID] {
			return fmt.Errorf("模块 %q 的 externalVersions 重复引用 %q", name, ref.ID)
		}
		seen[ref.ID] = true
	}
	return nil
}

// LoadMetadata reads the versioned module metadata contract.
func LoadMetadata(path string) (Metadata, error) {
	var meta Metadata
	b, err := os.ReadFile(path)
	if err != nil {
		return meta, err
	}
	if err := json.Unmarshal(b, &meta); err != nil {
		return meta, fmt.Errorf("解析 %s: %w", path, err)
	}
	if meta.SchemaVersion != 1 {
		return meta, fmt.Errorf("%s 的 schemaVersion 应为 1，得到 %d", path, meta.SchemaVersion)
	}
	if len(meta.Modules) == 0 {
		return meta, fmt.Errorf("%s 没有模块元数据", path)
	}
	slugs := make(map[string]string, len(meta.Modules))
	for name, entry := range meta.Modules {
		if strings.TrimSpace(name) == "" || !metadataSlugRe.MatchString(entry.Slug) {
			return meta, fmt.Errorf("%s 存在空模块名或非法 slug %q", path, entry.Slug)
		}
		if previous, ok := slugs[entry.Slug]; ok {
			return meta, fmt.Errorf("%s 的 slug %q 同时属于 %q 与 %q", path, entry.Slug, previous, name)
		}
		slugs[entry.Slug] = name
		if len(entry.FeedbackKeywords) > 0 && entry.FeedbackLabel == "" {
			return meta, fmt.Errorf("%s 的模块 %q 有 feedbackKeywords 但缺少 feedbackLabel", path, name)
		}
		if entry.FeedbackLabel != "" && !strings.HasPrefix(entry.FeedbackLabel, "module/") {
			return meta, fmt.Errorf("%s 的模块 %q 的 feedbackLabel 必须以 module/ 开头", path, name)
		}
		if err := validateExternalVersions(name, entry.ExternalVersions); err != nil {
			return meta, fmt.Errorf("%s: %w", path, err)
		}
	}
	return meta, nil
}

// ApplyMetadata requires one contract entry per catalog row and fills fields that
// are not represented by the Surge module header.
func ApplyMetadata(mods []Module, meta Metadata) error {
	seen := make(map[string]bool, len(mods))
	for i := range mods {
		entry, ok := meta.Modules[mods[i].Name]
		if !ok {
			return fmt.Errorf("模块 %q 缺少 contracts/module-meta.json 条目", mods[i].Name)
		}
		seen[mods[i].Name] = true
		mods[i].Slug = entry.Slug
		if entry.Category != "" {
			mods[i].Category = entry.Category
		}
		if entry.IconID != "" {
			mods[i].IconId = entry.IconID
		}
		mods[i].FeedbackKeywords = slices.Clone(entry.FeedbackKeywords)
		mods[i].FeedbackLabel = entry.FeedbackLabel
		mods[i].ExternalVersions = slices.Clone(entry.ExternalVersions)
	}
	for name := range meta.Modules {
		if !seen[name] {
			return fmt.Errorf("contracts/module-meta.json 的 %q 不在模块总览中", name)
		}
	}
	return nil
}

func jsLink(s string) string {
	if s == "" {
		return "null"
	}
	b, _ := json.Marshal(s)
	return string(b)
}

// headerValue 从模块头部取 #!key= 的值。
func headerValue(text, key string) string {
	prefix := "#!" + key + "="
	for line := range strings.SplitSeq(text, "\n") {
		if after, ok := strings.CutPrefix(line, prefix); ok {
			return strings.TrimSpace(after)
		}
	}
	return ""
}

// descDate 从 #!date 取日期（YYYY-MM-DD[ HH:MM:SS]）；旧模块无 #!date 时回退到 #!desc 括号里的日期。
func descDate(text string) string {
	if d := headerValue(text, "date"); d != "" {
		if m := dateRe.FindStringSubmatch(d); m != nil {
			return m[1]
		}
	}
	for line := range strings.SplitSeq(text, "\n") {
		if strings.HasPrefix(line, "#!desc=") {
			if m := dateRe.FindStringSubmatch(line); m != nil {
				return m[1]
			}
		}
	}
	return ""
}

// abilitiesOf 从模块文件推导能力标签。事实源是模块文件本身，避免改动总览表列序。
// 段名按 Surge 语法判定，空段不算。
func abilitiesOf(text string) []string {
	var out []string
	for _, pair := range []struct{ section, label string }{
		{"Script", "Script"}, {"MITM", "MITM"}, {"Rule", "Rule"}, {"Panel", "Panel"},
	} {
		inSection := false
		for line := range strings.SplitSeq(text, "\n") {
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "[") && strings.HasSuffix(trimmed, "]") {
				inSection = trimmed == "["+pair.section+"]"
				continue
			}
			if inSection && trimmed != "" && !strings.HasPrefix(trimmed, "#") && !strings.HasPrefix(trimmed, ";") {
				out = append(out, pair.label)
				break
			}
		}
	}
	if headerValue(text, "arguments") != "" {
		out = append(out, "可配参数")
	}
	return out
}

// FillUpdated 读取 modules 目录下的源文件，为每个模块补上头部元数据（日期 / 作者 / 标签 / 图标 / 跳转 / 能力）。
// RawURL 指向公开仓库的示例模块文件，不包含任何私有仓库地址。
func FillUpdated(mods []Module, modulesDir string) {
	for i := range mods {
		data, err := os.ReadFile(filepath.Join(modulesDir, mods[i].Name+".sgmodule"))
		if err != nil {
			continue
		}
		text := string(data)
		mods[i].Updated = descDate(text)
		mods[i].Author = headerValue(text, "author")
		mods[i].Tag = headerValue(text, "tag")
		mods[i].Icon = headerValue(text, "icon")
		mods[i].OpenUrl = headerValue(text, "openUrl")
		mods[i].IconId = builtinIcon(mods[i].Tag, mods[i].Name)
		mods[i].Abilities = abilitiesOf(text)
		// 源码参考直链仅用于详情页「查看源码」，不是安装入口——安装走部署方的签名 URL。
		mods[i].RawURL = PublicRawBase + url.PathEscape(mods[i].Name) + ".sgmodule"
	}
}

// builtinIcon 为无 #!icon 的模块按标签映射 miniapp/icons.svg 里的内置图标。
func builtinIcon(tag, name string) string {
	has := func(k string) bool { return strings.Contains(tag, k) }
	named := func(k string) bool { return strings.Contains(name, k) }
	switch {
	case has("签到") || named("签到"):
		return "i-checkin"
	case has("余额") || named("余额") || has("钱包"):
		return "i-wallet"
	case has("VPS") || has("服务器") || named("代理"):
		return "i-server"
	case has("流量") || has("面板"):
		return "i-traffic"
	case has("拦截"):
		return "i-adalliance"
	case has("代理"):
		return "i-mtproto"
	default:
		return "i-box"
	}
}

// Category 从模块名推导展示分组；元数据可通过 category 字段覆盖。
func Category(name string) string {
	switch {
	case strings.HasSuffix(name, "去广告"):
		return "去广告"
	case strings.HasSuffix(name, "面板"):
		return "面板"
	case name == "MTProto Proxy":
		return "代理"
	default:
		return "其它"
	}
}

// Parse 解析 README 里的「模块总览」表。行结构：| [名称](路径) | 版本 | MITM | 脚本 | 说明 |。
func Parse(readme string) ([]Module, error) {
	var mods []Module
	stage := 0 // 0=找表头 1=等分隔行 2=读数据行
	for line := range strings.SplitSeq(readme, "\n") {
		t := strings.TrimSpace(line)
		switch stage {
		case 0:
			if strings.HasPrefix(t, "|") && strings.Contains(t, "版本") &&
				strings.Contains(t, "MITM") && strings.Contains(t, "说明") {
				stage = 1
			}
		case 1:
			if strings.HasPrefix(t, "|") && strings.Contains(t, "---") {
				stage = 2
			}
		case 2:
			if !strings.HasPrefix(t, "|") {
				if len(mods) == 0 {
					return nil, fmt.Errorf("README 模块表里没有数据行")
				}
				return mods, nil
			}
			m, err := parseRow(t)
			if err != nil {
				return nil, err
			}
			mods = append(mods, m)
		}
	}
	if len(mods) == 0 {
		return nil, fmt.Errorf("README 模块表里没有数据行")
	}
	return mods, nil
}

func parseRow(line string) (Module, error) {
	cells := strings.Split(line, "|")
	if len(cells) < 6 {
		return Module{}, fmt.Errorf("模块表行字段不足：%s", line)
	}
	name := linkText(strings.TrimSpace(cells[1]))
	if name == "" {
		return Module{}, fmt.Errorf("模块名为空：%s", line)
	}
	script := linkText(strings.TrimSpace(cells[4]))
	if strings.HasPrefix(script, "—") {
		script = ""
	}
	return Module{
		Name:     name,
		Version:  versionOf(stripMarkdown(strings.TrimSpace(cells[2]))),
		Category: Category(name),
		MITM:     mitmOf(stripMarkdown(strings.TrimSpace(cells[3]))),
		Script:   script,
		Desc:     firstClause(stripMarkdown(strings.TrimSpace(cells[5]))),
	}, nil
}

// DisplayModule 是 Mini App 与兼容 modules-data.js 共用的模块展示形状。
type DisplayModule struct {
	ID               string               `json:"id"`
	Source           string               `json:"source"`
	FirstSeenAt      string               `json:"firstSeenAt,omitempty"`
	PublishedAt      string               `json:"publishedAt,omitempty"`
	ReleaseChannel   string               `json:"releaseChannel"`
	Status           string               `json:"status"`
	Experimental     bool                 `json:"experimental,omitempty"`
	Name             string               `json:"name"`
	Slug             string               `json:"slug"`
	Version          string               `json:"version"`
	Category         string               `json:"category"`
	MITM             string               `json:"mitm"`
	Script           *string              `json:"script"`
	Install          *string              `json:"install"`
	Desc             string               `json:"desc"`
	Updated          string               `json:"updated"`
	Author           string               `json:"author"`
	Tag              string               `json:"tag"`
	Icon             string               `json:"icon"`
	OpenUrl          string               `json:"openUrl"`
	IconId           string               `json:"iconId"`
	FeedbackKeywords []string             `json:"feedbackKeywords,omitempty"`
	FeedbackLabel    string               `json:"feedbackLabel,omitempty"`
	ExternalVersions []ExternalVersionRef `json:"externalVersions,omitempty"`
	Abilities        []string             `json:"abilities"`
	RawURL           string               `json:"rawUrl"`
}

// lifecycleBySlug records maintainer-verified catalog events. Do not backfill
// these fields from a build timestamp, module update, or external sync.
type lifecycleEntry struct {
	FirstSeenAt    string
	PublishedAt    string
	ReleaseChannel string
	Status         string
	Experimental   bool
}

var lifecycleBySlug = map[string]lifecycleEntry{}

func validateLifecycle(m lifecycleEntry) error {
	for _, date := range []string{m.FirstSeenAt, m.PublishedAt} {
		if date == "" {
			continue
		}
		t, err := time.Parse(time.DateOnly, date)
		if err != nil || t.Format(time.DateOnly) != date {
			return fmt.Errorf("无效的 UTC 日期 %q（需要 YYYY-MM-DD）", date)
		}
	}
	switch m.ReleaseChannel {
	case "", "stable", "beta":
	default:
		return fmt.Errorf("未知的发布通道 %q", m.ReleaseChannel)
	}
	switch m.Status {
	case "", "active", "deprecated", "removed":
	default:
		return fmt.Errorf("未知的目录状态 %q", m.Status)
	}
	return nil
}

func displayList(mods []Module) ([]DisplayModule, error) {
	list := make([]DisplayModule, 0, len(mods))
	used := make(map[string]bool, len(mods))
	for _, m := range mods {
		slug := m.Slug
		if slug == "" {
			return nil, fmt.Errorf("模块 %q 缺少 slug，请在 contracts/module-meta.json 登记", m.Name)
		}
		if !metadataSlugRe.MatchString(slug) {
			return nil, fmt.Errorf("模块 %q 的 slug %q 不合法", m.Name, slug)
		}
		if used[slug] {
			return nil, fmt.Errorf("自研模块 slug %q 重复，无法生成稳定 ID", slug)
		}
		used[slug] = true
		meta := lifecycleBySlug[slug]
		if err := validateLifecycle(meta); err != nil {
			return nil, fmt.Errorf("模块 %q 生命周期: %w", slug, err)
		}
		if meta.ReleaseChannel == "" {
			meta.ReleaseChannel = "stable"
		}
		if meta.Status == "" {
			meta.Status = "active"
		}
		var script *string
		if m.Script != "" {
			s := m.Script
			script = &s
		}
		list = append(list, DisplayModule{
			ID: "kolaflow:" + slug, Source: "kolaflow", FirstSeenAt: meta.FirstSeenAt,
			PublishedAt: meta.PublishedAt, ReleaseChannel: meta.ReleaseChannel,
			Status: meta.Status, Experimental: meta.Experimental,
			Name: m.Name, Slug: slug, Version: m.Version, Category: m.Category,
			MITM: m.MITM, Script: script, Install: nil, Desc: m.Desc, Updated: m.Updated,
			Author: m.Author, Tag: m.Tag, Icon: m.Icon, OpenUrl: m.OpenUrl, IconId: m.IconId,
			FeedbackKeywords: m.FeedbackKeywords, FeedbackLabel: m.FeedbackLabel,
			ExternalVersions: slices.Clone(m.ExternalVersions),
			Abilities:        m.Abilities, RawURL: m.RawURL,
		})
	}
	return list, nil
}

// BuildID 是模块清单 + 链接配置的短哈希（12 位十六进制）。前端用它给 modules-data.js
// 的 script 地址加版本号，避免修改模块或链接后被 WebView / CDN 旧缓存挡住。
func BuildID(mods []Module, links Links) (string, error) {
	list, err := displayList(mods)
	if err != nil {
		return "", err
	}
	return buildID(list, links, appVersion)
}

// RenderJS 把模块清单渲染成 miniapp 直接加载的 modules-data.js。
// outPath 用于定位同目录的 links.json（进群/频道入口配置）。
func RenderJS(mods []Module, outPath string) (string, error) {
	links, err := LoadLinks(filepath.Join(filepath.Dir(outPath), "links.json"))
	if err != nil {
		return "", err
	}
	artifacts, err := BuildArtifacts(mods, links)
	if err != nil {
		return "", err
	}
	return string(artifacts.LegacyJS), nil
}

// Artifacts holds the JSON contract and the legacy JS adapter.
type Artifacts struct {
	ModuleCatalog []byte
	AppMeta       []byte
	LegacyJS      []byte
	BuildID       string
}

type ModuleCatalog struct {
	SchemaVersion int             `json:"schemaVersion"`
	Build         string          `json:"build"`
	Modules       []DisplayModule `json:"modules"`
}

type AppMeta struct {
	SchemaVersion int              `json:"schemaVersion"`
	Version       string           `json:"version"`
	Changelog     []changelogEntry `json:"changelog"`
	InstallBase   string           `json:"installBase"`
	Links         Links            `json:"links"`
}

// BuildArtifacts renders all Mini App metadata from one in-memory model.
func BuildArtifacts(mods []Module, links Links) (Artifacts, error) {
	return BuildArtifactsWithRelease(mods, links, nil)
}

// BuildArtifactsWithRelease renders metadata using optional explicit release metadata.
// Nil release metadata preserves the public repository's built-in synthetic sample.
func BuildArtifactsWithRelease(mods []Module, links Links, releaseMeta *ReleaseMeta) (Artifacts, error) {
	if err := links.Validate(); err != nil {
		return Artifacts{}, err
	}
	release := releaseMeta
	if release == nil {
		release = DefaultReleaseMeta()
	}
	list, err := displayList(mods)
	if err != nil {
		return Artifacts{}, err
	}
	id, err := buildID(list, links, release.Version)
	if err != nil {
		return Artifacts{}, err
	}
	catalog, err := marshalIndented(ModuleCatalog{
		SchemaVersion: 1,
		Build:         id,
		Modules:       list,
	})
	if err != nil {
		return Artifacts{}, err
	}
	app, err := marshalIndented(AppMeta{
		SchemaVersion: 1,
		Version:       release.Version,
		Changelog:     release.Changelog,
		InstallBase:   installBase,
		Links:         links,
	})
	if err != nil {
		return Artifacts{}, err
	}

	var sb strings.Builder
	sb.WriteString("// KolaFlow 模块展示元数据（由 `go run ./cmd/kolaflow build` 自动生成，勿手改）。\n")
	sb.WriteString("// 数据源：modules/README.md 的「模块总览」表（公开仓库为合成示例数据）。\n")
	sb.WriteString("window.MODULES = ")
	// 反馈路由仅由服务端读取，兼容脚本沿用原有字段，避免增加首屏体积。
	for i := range list {
		list[i].FeedbackKeywords = nil
		list[i].FeedbackLabel = ""
	}
	moduleJSON, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return Artifacts{}, err
	}
	sb.Write(moduleJSON)
	sb.WriteString(";\n")
	sb.WriteString("// 内容哈希：index.html 的 script 地址带上它，换版本即换 URL。\n")
	sb.WriteString("window.MODULES_BUILD = \"")
	sb.WriteString(id)
	sb.WriteString("\";\n\n")
	sb.WriteString("// 群组、频道与 bot 链接（事实源 miniapp/links.json；空串渲染为 null，前端隐藏对应入口）\n")
	sb.WriteString("window.LINKS = { group: ")
	sb.WriteString(jsLink(links.Group))
	sb.WriteString(", channel: ")
	sb.WriteString(jsLink(links.Channel))
	sb.WriteString(", group_id: ")
	sb.WriteString(jsLink(links.GroupID))
	sb.WriteString(", channel_id: ")
	sb.WriteString(jsLink(links.ChannelID))
	sb.WriteString(", bot: ")
	sb.WriteString(jsLink(links.Bot))
	sb.WriteString(" };\n")
	sb.WriteString("// 一键安装基地址（示例值；部署方替换为自己的端点），为空则按钮禁用\n")
	sb.WriteString("window.INSTALL_BASE = '")
	sb.WriteString(installBase)
	sb.WriteString("';\n")
	sb.WriteString("// Mini App 版本与变更日志：每次前端改动由维护者递增 appVersion 并追加一条。\n")
	sb.WriteString("window.APP_VERSION = ")
	b2, _ := json.Marshal(release.Version)
	sb.Write(b2)
	sb.WriteString(";\nwindow.APP_CHANGELOG = ")
	b3, _ := json.Marshal(release.Changelog)
	sb.Write(b3)
	sb.WriteString(";\n")
	return Artifacts{
		ModuleCatalog: catalog,
		AppMeta:       app,
		LegacyJS:      []byte(sb.String()),
		BuildID:       id,
	}, nil
}

func buildID(list []DisplayModule, links Links, version string) (string, error) {
	payload, err := json.Marshal(struct {
		Modules []DisplayModule `json:"modules"`
		Links   Links           `json:"links"`
		AppVer  string          `json:"appVer"`
	}{list, links, version})
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(payload)
	return hex.EncodeToString(sum[:])[:12], nil
}

func marshalIndented(v any) ([]byte, error) {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(b, '\n'), nil
}

// installBase 是示例安装基地址，使用保留域名 .invalid，不指向任何生产服务。
const installBase = "https://miniapp.example.invalid"

// ---- 本地脚本内容哈希 ----
//
// 现代构建链里，除 modules-data.js 跟随数据 BuildID 外，其余本地脚本都必须按自身
// 文件内容哈希刷新 ?v=：只改 app.js / explore.js 时 BuildID 不变，若仍复用旧 URL，
// 浏览器与 CDN 的 immutable 缓存会长期命中旧脚本。文件名固定白名单，避免路径穿越。

const dataScriptName = "modules-data.js"

var contentScriptAssets = []string{
	"catalog-core.js",
	"public-catalog-adapter.js",
	"shelf.js",
	"explore.js",
	"console-live.js",
	"app.js",
	"catalog-updates.js",
}

var localScriptTagRes = func() map[string]*regexp.Regexp {
	names := append([]string{dataScriptName}, contentScriptAssets...)
	res := make(map[string]*regexp.Regexp, len(names))
	for _, name := range names {
		res[name] = regexp.MustCompile(`(?m)^([ \t]*)<script src="` + regexp.QuoteMeta(name) + `(?:\?v=[0-9A-Za-z._-]+)?"([^>]*)></script>$`)
	}
	return res
}()

// localScriptPath 只允许白名单内的本地脚本名，拒绝路径分隔符与其他文件名。
func localScriptPath(miniappDir, name string) (string, error) {
	if _, ok := localScriptTagRes[name]; !ok || filepath.Base(name) != name || strings.ContainsAny(name, `/\`) {
		return "", fmt.Errorf("不支持的本地脚本文件名 %q", name)
	}
	return filepath.Join(miniappDir, name), nil
}

func replaceLocalScript(html, name, version string) (string, error) {
	re, ok := localScriptTagRes[name]
	if !ok {
		return "", fmt.Errorf("不支持的本地脚本文件名 %q", name)
	}
	locs := re.FindAllStringSubmatchIndex(html, 2)
	switch len(locs) {
	case 0:
		return "", fmt.Errorf("miniapp/index.html 里找不到加载 %s 的 script 标签", name)
	case 1:
	default:
		return "", fmt.Errorf("miniapp/index.html 里 %s 的 script 标签重复", name)
	}
	loc := locs[0]
	indent := html[loc[2]:loc[3]]
	attrs := html[loc[4]:loc[5]]
	tag := indent + `<script src="` + name + `?v=` + version + `"` + attrs + `></script>`
	return html[:loc[0]] + tag + html[loc[1]:], nil
}

// ---- 可选本地扩展脚本占位 ----
//
// 模板在核心脚本之后保留唯一的占位注释；公开构建不传扩展时移除该行。
// 扩展只能是 miniappDir 下真实存在的本地 .js 文件名，不允许 URL、路径分隔符、
// 目录穿越或与核心脚本同名，按声明顺序注入并附带内容哈希；配置不能注入任意脚本。

const LocalExtensionsMarker = "<!-- kolaflow:local-extensions -->"

var (
	extensionScriptRe = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{0,62}\.js$`)
	extensionsLineRe  = regexp.MustCompile(`(?m)^([ \t]*)` + regexp.QuoteMeta(LocalExtensionsMarker) + `[ \t]*\r?\n?`)
)

func coreScriptName(name string) bool {
	return name == dataScriptName || name == "telegram-web-app.js" || slices.Contains(contentScriptAssets, name)
}

// ExtensionScript 是已通过本地白名单校验的扩展脚本。
type ExtensionScript struct {
	Name string
	Path string
	Hash string
}

func resolveExtensionScripts(miniappDir string, names []string) ([]ExtensionScript, error) {
	seen := make(map[string]bool, len(names))
	out := make([]ExtensionScript, 0, len(names))
	for _, name := range names {
		if !extensionScriptRe.MatchString(name) || filepath.Base(name) != name || strings.ContainsAny(name, `/\`) {
			return nil, fmt.Errorf("不支持的本地扩展脚本名 %q（只允许本地 .js 文件名）", name)
		}
		if coreScriptName(name) {
			return nil, fmt.Errorf("本地扩展脚本不得与核心脚本同名：%s", name)
		}
		if seen[name] {
			return nil, fmt.Errorf("本地扩展脚本重复：%s", name)
		}
		seen[name] = true
		path := filepath.Join(miniappDir, name)
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() {
			return nil, fmt.Errorf("本地扩展脚本不存在：%s", name)
		}
		hash, err := assetHash(path)
		if err != nil {
			return nil, err
		}
		out = append(out, ExtensionScript{Name: name, Path: path, Hash: hash})
	}
	return out, nil
}

func renderExtensionScripts(html string, exts []ExtensionScript) (string, error) {
	locs := extensionsLineRe.FindAllStringSubmatchIndex(html, 2)
	switch len(locs) {
	case 0:
		return "", fmt.Errorf("模板缺少本地扩展脚本占位 %s", LocalExtensionsMarker)
	case 1:
	default:
		return "", fmt.Errorf("模板的本地扩展脚本占位重复")
	}
	loc := locs[0]
	if len(exts) == 0 {
		return html[:loc[0]] + html[loc[1]:], nil
	}
	indent := html[loc[2]:loc[3]]
	var sb strings.Builder
	for _, ext := range exts {
		sb.WriteString(indent + `<script src="` + ext.Name + `?v=` + ext.Hash + `" defer></script>` + "\n")
	}
	return html[:loc[0]] + sb.String() + html[loc[1]:], nil
}

// RenderScriptVersions 按现代构建链刷新 index.html 的本地脚本版本：
// modules-data.js 使用数据 BuildID，其余脚本使用各自内容 SHA256 前 12 位。
// 每个脚本标签必须恰好出现一次；缺失或重复都报错，且不写入磁盘。
func RenderScriptVersions(html, miniappDir, buildID string) (string, error) {
	return RenderScriptVersionsWithExtensions(html, miniappDir, buildID, nil)
}

// RenderScriptVersionsWithExtensions 在核心脚本之外，按声明顺序把可选本地扩展脚本
// 渲染到模板占位处；扩展名与文件内容都经过校验，拒绝任意来源的脚本注入。
func RenderScriptVersionsWithExtensions(html, miniappDir, buildID string, extensions []string) (string, error) {
	exts, err := resolveExtensionScripts(miniappDir, extensions)
	if err != nil {
		return "", err
	}
	out, err := renderExtensionScripts(html, exts)
	if err != nil {
		return "", err
	}
	out, err = replaceLocalScript(out, dataScriptName, buildID)
	if err != nil {
		return "", err
	}
	for _, name := range contentScriptAssets {
		path, err := localScriptPath(miniappDir, name)
		if err != nil {
			return "", err
		}
		hash, err := assetHash(path)
		if err != nil {
			return "", err
		}
		out, err = replaceLocalScript(out, name, hash)
		if err != nil {
			return "", err
		}
	}
	return out, nil
}

// ---- CSS 资产版本 ----

var cssLinkRes = map[string]*regexp.Regexp{
	"tokens.css":      regexp.MustCompile(`href="/?tokens\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
	"tabler-luma.css": regexp.MustCompile(`href="/?tabler-luma\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
	"app.css":         regexp.MustCompile(`href="/?app\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
	"tide.css":        regexp.MustCompile(`href="/?tide\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
	"detail.css":      regexp.MustCompile(`href="/?detail\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
	"shelf.css":           regexp.MustCompile(`href="/?shelf\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
	"catalog-updates.css": regexp.MustCompile(`href="/?catalog-updates\.css(?:\?v=[0-9A-Za-z._-]+)?"`),
}
var vendorLinkRe = regexp.MustCompile(`href="/?vendor/tabler\.css(?:\?v=[0-9A-Za-z._-]+)?"`)

// Tabler 全量 CSS 683 KB，按顶层规则边界切成两片，
// 仍然按原顺序在同一个 @layer 里加载，级联结果与单文件一致。
var vendorPartRes = map[string]*regexp.Regexp{
	"tabler.part1.css": regexp.MustCompile(`(?:\./tabler\.part1\.css)(?:\?v=[0-9A-Za-z._-]+)?`),
	"tabler.part2.css": regexp.MustCompile(`(?:\./tabler\.part2\.css)(?:\?v=[0-9A-Za-z._-]+)?`),
}

func assetHash(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])[:12], nil
}

// assetSnapshot 计算 CSS / vendor 的期望内容与哈希。返回值里的 wrapper 是
// 期望写回的 vendor/tabler.css（从内嵌模板替换 @import 的 ?v=），不读取磁盘上的
// 旧 wrapper，避免手改非版本内容被 build 吸收；不落盘。
func assetSnapshot(miniappDir string) (wrapper []byte, wrapperHash string, css map[string]string, err error) {
	vendorDir := filepath.Join(miniappDir, "vendor")
	wrapper = append([]byte(nil), tablerWrapperTemplate...)
	for part, re := range vendorPartRes {
		partHash, err := assetHash(filepath.Join(vendorDir, part))
		if err != nil {
			return nil, "", nil, err
		}
		if !re.Match(wrapper) {
			return nil, "", nil, fmt.Errorf("miniapp/vendor/tabler.css 里找不到 %s 的 @import", part)
		}
		wrapper = re.ReplaceAll(wrapper, []byte("./"+part+"?v="+partHash))
	}
	sum := sha256.Sum256(wrapper)
	wrapperHash = hex.EncodeToString(sum[:])[:12]
	css = make(map[string]string, len(cssLinkRes))
	for name := range cssLinkRes {
		h, err := assetHash(filepath.Join(miniappDir, name))
		if err != nil {
			return nil, "", nil, err
		}
		css[name] = h
	}
	return wrapper, wrapperHash, css, nil
}

func replaceUniqueAssetLink(html string, re *regexp.Regexp, replacement, label string) (string, error) {
	locs := re.FindAllStringIndex(html, 2)
	switch len(locs) {
	case 0:
		return "", fmt.Errorf("miniapp/index.html 里找不到 %s 的 link 标签", label)
	case 1:
		return html[:locs[0][0]] + replacement + html[locs[0][1]:], nil
	default:
		return "", fmt.Errorf("miniapp/index.html 里 %s 的 link 标签重复", label)
	}
}

func replaceAssetLinks(html string, wrapperHash string, css map[string]string) (string, error) {
	out, err := replaceUniqueAssetLink(html, vendorLinkRe, `href="vendor/tabler.css?v=`+wrapperHash+`"`, "vendor/tabler.css")
	if err != nil {
		return "", err
	}
	for name, re := range cssLinkRes {
		out, err = replaceUniqueAssetLink(out, re, `href="`+name+`?v=`+css[name]+`"`, name)
		if err != nil {
			return "", err
		}
	}
	return out, nil
}

// RenderAssetVersions computes the canonical HTML without writing the vendor wrapper.
func RenderAssetVersions(html, miniappDir string) (string, error) {
	_, wrapperHash, css, err := assetSnapshot(miniappDir)
	if err != nil {
		return "", err
	}
	return replaceAssetLinks(html, wrapperHash, css)
}

// RenderTablerWrapper returns the canonical vendor/tabler.css wrapper.
func RenderTablerWrapper(miniappDir string) ([]byte, error) {
	wrapper, _, _, err := assetSnapshot(miniappDir)
	return wrapper, err
}

// linkText 提取 [text](url) 的 text；不含链接则原样返回。
func linkText(cell string) string {
	if i := strings.Index(cell, "]("); i > 0 && strings.HasPrefix(cell, "[") {
		return cell[1:i]
	}
	return cell
}

// stripMarkdown 去掉表格单元格里的反引号与加粗标记，得到纯文本。
func stripMarkdown(s string) string {
	s = strings.ReplaceAll(s, "`", "")
	s = strings.ReplaceAll(s, "**", "")
	return strings.TrimSpace(s)
}

// versionOf 取版本号本身，丢掉括号注释（如「定稿（外部模块，无版本号）」→「定稿」）。
func versionOf(s string) string {
	for _, sep := range []string{"（", "("} {
		if before, _, ok := strings.Cut(s, sep); ok {
			return strings.TrimSpace(before)
		}
	}
	return s
}

// mitmOf 取单元格里的 MITM 结论（需要 / 不需要 / 不涉及 / 可选 / 部分），丢掉括号注释。
func mitmOf(s string) string {
	for _, m := range []string{"不需要", "需要", "不涉及", "可选", "部分"} {
		if strings.HasPrefix(s, m) {
			return m
		}
	}
	return s
}

// firstClause 取说明中的第一个分句（按分号 / 句号截断），保持总览简洁。
func firstClause(s string) string {
	for _, sep := range []string{"；", "。"} {
		if before, _, ok := strings.Cut(s, sep); ok {
			return strings.TrimSpace(before)
		}
	}
	return s
}
