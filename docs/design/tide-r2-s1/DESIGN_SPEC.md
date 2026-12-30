# KolaFlow Tide Next · R2-S1 三套视觉方向探索与选型说明

> **当前阶段**：仅 R2-S1 视觉方向探索，**不涉及任何仓库代码修改、依赖安装、PR 或部署**。等待维护者选型后进入 S2（独立设计评审）与 S3（高保真交互原型）。

---

## 0. 交付元信息与执行边界

| 项目 | 登记内容 |
| --- | --- |
| 任务入口 | [KolaFlow/miniapp#106](https://github.com/KolaFlow/miniapp/issues/106)（总控 [#105](https://github.com/KolaFlow/miniapp/issues/105)） |
| 架构与计划基线 | [架构决议 #80](https://github.com/KolaFlow/miniapp/discussions/80) · [执行计划 v3](https://github.com/KolaFlow/miniapp/discussions/80#discussioncomment-20842045) |
| 前端代码基线 | `f9e11c7`（PR #104，仅只读参考 `#83` 视觉基线、`#84` 功能矩阵、`#42` / PR `#43` 历史探索、`#103` 组件与 `tokens.css`） |
| 实际客户端 | `Antigravity` |
| 实际模型与推理档位 | 规划阶段：`Gemini Neon (High)`；执行阶段：`Gemini 系列`（执行子模型与确切档位在运行时不可直接核实，登记为「不可核实」；未使用非 Gemini 模型） |
| 渲染管线 | 本地 Node 26 + Google Chrome `159.0.8154.113` 无头 CDP（启用软件 WebGL 保留真实 `backdrop-filter` 渲染）；手机视窗 `390×844 @2x`（输出 `780×1688`），桌面视窗 `1440×960 @2x`（输出 `2880×1920`） |
| 仓库归档目录 | `docs/design/tide-r2-s1/`（原始仓外草稿位于 `evidence/tide-r2-106/design-r2-s1/`） |
| 严禁事项核对 | 仅新增 `docs/design/tide-r2-s1/` 设计归档文件（按维护者要求建 PR 上传）；未修改任何业务代码/依赖/令牌；未派发其他 Agent；未使用真实用户/私人配置/凭据 |

---

## 1. 总览对比板与可编辑源文件

### 1.1 并排对比总览（先看这里）

- **主对比总览（TG 浅色首页 + 晨光详情 + 桌面 Web 浅色首页）**：[overview-abc-comparison.png](./renders/overview-abc-comparison.png)
- **深色主题与独立 Web 对比板（TG 深色 + 手机 Web 浅/深 + 桌面 Web 深色）**：[overview-abc-dark-and-web.png](./renders/overview-abc-dark-and-web.png)

### 1.2 可编辑设计源文件

- **交互式实时预览画廊**：[index.html](./index.html)（支持实时切换 A/B/C、终端、深浅色、发现/详情）
- **画板挂载入口**：[src/artboard.html](./src/artboard.html)
- **统一演示数据与 Tabler 风格图标集**：[src/data.js](./src/data.js)
- **共享视窗与安全区基础样式**：[src/base.css](./src/base.css)
- **方案 A 源文件**：[src/direction-a-spatial.css](./src/direction-a-spatial.css) · [src/render-a.js](./src/render-a.js)
- **方案 B 源文件**：[src/direction-b-minimal.css](./src/direction-b-minimal.css) · [src/render-b.js](./src/render-b.js)
- **方案 C 源文件**：[src/direction-c-editorial.css](./src/direction-c-editorial.css) · [src/render-c.js](./src/render-c.js)
- **并排对比板源文件**：[src/overview.html](./src/overview.html)
- **自动化渲染与 QA 审计脚本**：[scripts/render-all.mjs](./scripts/render-all.mjs) · [audit-report.json](./audit-report.json)

---

## 2. 21 张独立原尺寸设计稿索引

> 所有图片均按 `方向-终端-主题-页面.png` 命名，可独立打开查看原尺寸，无手机样机外框。

### 方案 A · Tide Spatial（潮汐灵境）

| # | 终端 / 主题 / 页面 | 尺寸 | 链接 |
| --- | --- | --- | --- |
| ① | Telegram 手机 · 浅色 · 发现首页 | `780×1688` | [a-spatial-tg-mobile-light-discover.png](./renders/a-spatial-tg-mobile-light-discover.png) |
| ② | Telegram 手机 · 深色 · 发现首页 | `780×1688` | [a-spatial-tg-mobile-dark-discover.png](./renders/a-spatial-tg-mobile-dark-discover.png) |
| ③ | 独立手机 Web · 浅色 · 发现首页 | `780×1688` | [a-spatial-web-mobile-light-discover.png](./renders/a-spatial-web-mobile-light-discover.png) |
| ④ | 独立手机 Web · 深色 · 发现首页 | `780×1688` | [a-spatial-web-mobile-dark-discover.png](./renders/a-spatial-web-mobile-dark-discover.png) |
| ⑤ | 独立桌面 Web · 浅色 · 发现首页 | `2880×1920` | [a-spatial-web-desktop-light-discover.png](./renders/a-spatial-web-desktop-light-discover.png) |
| ⑥ | 独立桌面 Web · 深色 · 发现首页 | `2880×1920` | [a-spatial-web-desktop-dark-discover.png](./renders/a-spatial-web-desktop-dark-discover.png) |
| ⑦ | Telegram 手机 · 浅色 · 晨光详情 | `780×1688` | [a-spatial-tg-mobile-light-detail.png](./renders/a-spatial-tg-mobile-light-detail.png) |

### 方案 B · Tide Minimal（潮汐极简）

| # | 终端 / 主题 / 页面 | 尺寸 | 链接 |
| --- | --- | --- | --- |
| ① | Telegram 手机 · 浅色 · 发现首页 | `780×1688` | [b-minimal-tg-mobile-light-discover.png](./renders/b-minimal-tg-mobile-light-discover.png) |
| ② | Telegram 手机 · 深色 · 发现首页 | `780×1688` | [b-minimal-tg-mobile-dark-discover.png](./renders/b-minimal-tg-mobile-dark-discover.png) |
| ③ | 独立手机 Web · 浅色 · 发现首页 | `780×1688` | [b-minimal-web-mobile-light-discover.png](./renders/b-minimal-web-mobile-light-discover.png) |
| ④ | 独立手机 Web · 深色 · 发现首页 | `780×1688` | [b-minimal-web-mobile-dark-discover.png](./renders/b-minimal-web-mobile-dark-discover.png) |
| ⑤ | 独立桌面 Web · 浅色 · 发现首页 | `2880×1920` | [b-minimal-web-desktop-light-discover.png](./renders/b-minimal-web-desktop-light-discover.png) |
| ⑥ | 独立桌面 Web · 深色 · 发现首页 | `2880×1920` | [b-minimal-web-desktop-dark-discover.png](./renders/b-minimal-web-desktop-dark-discover.png) |
| ⑦ | Telegram 手机 · 浅色 · 晨光详情 | `780×1688` | [b-minimal-tg-mobile-light-detail.png](./renders/b-minimal-tg-mobile-light-detail.png) |

### 方案 C · Tide Editorial（潮汐刊物）

| # | 终端 / 主题 / 页面 | 尺寸 | 链接 |
| --- | --- | --- | --- |
| ① | Telegram 手机 · 浅色 · 发现首页 | `780×1688` | [c-editorial-tg-mobile-light-discover.png](./renders/c-editorial-tg-mobile-light-discover.png) |
| ② | Telegram 手机 · 深色 · 发现首页 | `780×1688` | [c-editorial-tg-mobile-dark-discover.png](./renders/c-editorial-tg-mobile-dark-discover.png) |
| ③ | 独立手机 Web · 浅色 · 发现首页 | `780×1688` | [c-editorial-web-mobile-light-discover.png](./renders/c-editorial-web-mobile-light-discover.png) |
| ④ | 独立手机 Web · 深色 · 发现首页 | `780×1688` | [c-editorial-web-mobile-dark-discover.png](./renders/c-editorial-web-mobile-dark-discover.png) |
| ⑤ | 独立桌面 Web · 浅色 · 发现首页 | `2880×1920` | [c-editorial-web-desktop-light-discover.png](./renders/c-editorial-web-desktop-light-discover.png) |
| ⑥ | 独立桌面 Web · 深色 · 发现首页 | `2880×1920` | [c-editorial-web-desktop-dark-discover.png](./renders/c-editorial-web-desktop-dark-discover.png) |
| ⑦ | Telegram 手机 · 浅色 · 晨光详情 | `780×1688` | [c-editorial-tg-mobile-light-detail.png](./renders/c-editorial-tg-mobile-light-detail.png) |

---

## 3. 统一演示内容与结构说明

三套方案使用完全相同的合成演示数据（标注「演示数据」/「演示目录 · 合成内容」），无真实用户、私人配置或凭据：

- **核心四栏入口**：`发现`（当前激活）、`模块`、`更新`（含未读状态）、`我的`
- **主推荐（今日精选）**：`晨光` / `R1 Studio` / `v1.0.0` / `网络工具` · `免 MITM` / 已收藏 `128` / `今天 09:40`
- **推荐模块（顺序一致，含长标题压力测试）**：
  1. `海风` / `R1 Studio` / `v1.0.0` / `规则净化` · `免 MITM` / 未收藏 `94` / `昨天 21:15`
  2. `夜航 — 全链路多节点延迟诊断与夜间低功耗分流监测套件` / `R1 Lab` / `v1.0.0` / `面板监控` · `含脚本` / 已收藏 `206` / `12-28`
- **最近更新（1→2→3）**：`晨光` → `海风` → `夜航`（含完整中文更新摘要与版本）
- **作者信息**：`R1 Studio`（2 个模块 · 已关注）、`R1 Lab`（1 个模块 · 关注）
- **详情关键状态**：TG 手机浅色 `晨光`（作者、版本、通道、用途、收藏状态、能力标签、3 条更新说明、`查看导入说明` / `深链` / `分享`，纯界面演示不触发安装或授权）

---

## 4. 三套方案深度设计说明

### 4.1 方案 A · Tide Spatial（潮汐灵境）

- **设计理念与核心判断**：延续并克制演进 `Discussion #42` / `PR #43` 的潮汐空间语言。仅在**悬浮层**（底部胶囊 Dock、吸顶搜索条、桌面三区独立岛、详情悬浮操作栏）使用轻度毛玻璃（`blur(18px) saturate(160%)`）；内容卡片全部采用高对比不透明表面，杜绝大面积模糊吞噬文字清晰度。
- **品牌表达**：延续 KolaFlow 深海翡翠（`#007069`）+ 落日珊瑚（`#AE410E` / `#FF9D5C`）+ 潮汐波浪徽标，将「Tide · 潮汐」的原生精致感做到最高。
- **核心色板**：
  - 浅色（珠光晨雾）：画布 `#ECF3F5`、卡片 `#FFFFFF`、浮层玻璃 `rgba(255,255,255,0.80)`、正文 `#0F242D`、次要 `#49606C`、主色 `#007069`、珊瑚点睛 `#AE410E`（配 `#FDECE3` 底）。
  - 深色（深海流萤）：画布 `#071118`、卡片 `#101F2A`、浮层玻璃 `rgba(16,31,42,0.82)`、正文 `#EAF3F7`、次要 `#92A9B8`、主色 `#5CE0C4`（深墨字 `#06211F`）、珊瑚 `#FF9D5C`。
- **字体与字号层级**：`-apple-system / SF Pro Display / PingFang SC`，标题 `20–36px (760–800)`，卡片标题 `13.5–16px (700)`，正文 `11.5–13px`，等宽版本号 `10.5–11px (SF Mono tabular-nums)`。
- **间距、圆角、阴影与材质**：同心圆角阶梯 `28px`（Sheet）→ `22–26px`（Hero/桌面岛）→ `18px`（模块卡）→ `12px`（图标）→ `999px`（胶囊/Dock）；冷海色散软阴影 + 顶部 1px 镜面内高光。
- **组件形态**：Squircle 图标卡、胶囊分类筛选、悬浮底部 Dock、空间压暗背景层 + 圆角 Sheet 详情页（含顶部抓手）。
- **双端与桌面布局策略**：
  - TG 手机：顶栏留足 `88px`（`36px` 状态安全区 + `52px` 容器栏），底部悬浮 Dock 距底 `24px` 避让 Home Indicator。
  - 手机 Web：独立顶栏（Logo + 分享 + 登录）与轻量访客横幅（含复制链接）。
  - 桌面 Web：`1440×960` 采用 **3 区独立悬浮玻璃岛**（左 `228px` 导航岛 + 中 Bento 主画布 + 右 `332px` 更新与作者岛）。左卡展示悬停上浮态，右卡展示 `2px` 焦点环。
- **深浅主题策略**：深色模式并非简单反色，而是切换至低亮度深海基底 + 薄荷高对比主色，主按钮文字使用深墨色保证 readability。
- **动效建议**：Card hover `translateY(-2px)`（`0.18s cubic-bezier(0.22,1,0.36,1)`），Sheet 详情滑入与共享元素过渡（接入 `#103` 已有 `@view-transition`）。
- **无障碍与低性能降级**：`prefers-reduced-motion: reduce` 关闭所有过渡；`html[data-perf="low"]` 一键关闭 `.a-glass` 的 `backdrop-filter`，回退为纯色高对比 `--a-card` 表面。
- **最适合场景 / 缺点与成本**：最适合作为面向日常 C 端 TG 小程序与品牌形象的主体风格；缺点是 `backdrop-filter` 在低端 Android WebView 上需实测帧率，且浮层间距调优成本高于极简方案。工程成本：**中高**。

### 4.2 方案 B · Tide Minimal（潮汐极简）

- **设计理念与核心判断**：零毛玻璃、零投影、零装饰渐变。以**间距、1px 细线、清晰字阶与等宽数据对齐**组织全部信息，追求 Linear / Raycast 般的成熟工具型效率体验，适合高频查阅与重度用户长期驻留。
- **品牌表达**：理性克制的工程工具气质，主色直接衔接 `#103` `tokens.css` 既有精密蓝（`#0B63D6` / `#58A6FF`），减少情绪化装饰。
- **核心色板**：
  - 浅色（精密石板）：画布 `#FFFFFF`、次表面 `#F6F7F9`、细线 `#E3E7EE`、正文 `#111827`、次要 `#525C6B`、主色 `#0B63D6`、收藏琥珀 `#A14A05`（配 `#FEF3E6` 底）。
  - 深色（石墨专业）：画布 `#0D1117`、次表面 `#151B23`、细线 `#262F3D`、正文 `#EEF2F6`、次要 `#93A0B2`、主色 `#58A6FF`（深墨字 `#0A1624`）。
- **字体与字号层级**：`Inter / SF Pro Text / PingFang SC` + 高频 `SF Mono tabular-nums`（版本号、计数、时间、快捷键 `⌘K` / `/`）；整体字号克制紧凑（页面标题 `16–18px`，列表标题 `13.5px`，辅助元信息 `11px`）。
- **间距、圆角、阴影与材质**：小圆角体系（`4px` 徽章 / `6px` 按钮与面板 / `7px` 搜索框）；全平表面 + `1px` 分割线，**零模糊零阴影**。
- **组件形态**：左侧 `3px` 强调色置顶条（`晨光`，无插画）、高密度表格式列表行、等宽能力标签（`免 MITM` / `含脚本`）、2×2 边框规格表详情页。
- **双端与桌面布局策略**：
  - TG / 手机 Web：贴边全宽底栏（顶部 `2px` 激活指示线），首屏同时完整呈现全部 3 条最近更新，信息密度最高。
  - 桌面 Web：`1440×960` 采用 **3 栏贴边工作台**（固定左 `220px` 侧栏 + 中部多列紧凑数据表 + 右 `336px` 更新与作者索引栏），键盘快捷键提示显式可见（`↑/↓`、`Enter`、`S`、`⌘K`）。
- **深浅主题策略**：GitHub/Linear 风格中性石墨深色，长时间阅读眼疲劳最低。
- **动效建议**：仅保留 `0.12s` 背景色/边框色切换与焦点环反馈，零弹性缩放。
- **无障碍与低性能降级**：天然处于最低渲染开销状态，无需额外降级层；对低端机、旧 WebView 与高对比度需求最友好。
- **最适合场景 / 缺点与成本**：最适合高频查找、管理、模块对比与桌面端效率工作流；缺点是首屏情感温度与品牌记忆点偏弱，缺少视觉焦点引导新用户发现主题内容。工程成本：**低**（与 `#103` 现有组件最接近）。

### 4.3 方案 C · Tide Editorial（潮汐刊物）

- **设计理念与核心判断**：将模块目录从「冷冰冰的清单」升级为**有策展感与作者署名的数字刊物**。通过衬线大标题、温暖纸感色调、几何潮汐插画与编号更新快讯（`01/02/03`）建立清晰的阅读节奏与作者品牌表达。
- **品牌表达**：最具独特性的差异化方向——`Tide · 潮汐刊` 衬线字标 + 暖纸 `#FAF8F4` + 深海青 `#0A5C5A` + 陶土红 `#B84722`，与市面上千篇一律的科技蓝/毛玻璃卡片显著区分。
- **核心色板**：
  - 浅色（暖纸刊印）：画布 `#FAF8F4`、卡片 `#FFFFFF`、暖沙次表面 `#F1ECE2`、细线 `#DDD6C8`、正文 `#181C1E`、次要 `#565F66`、主色 `#0A5C5A`、陶土点睛 `#B84722`。
  - 深色（暗夜刊本）：画布 `#121417`、卡片 `#1A1D21`、暖灰 `#23272C`、细线 `#323841`、正文 `#F2EFE9`、次要 `#A1A8B0`、海沫 `#52C7B8`、暖陶 `#E88660`。
- **字体与字号层级**：衬线展示标题（`Songti SC / STSong / Noto Serif SC / Georgia`，`25–40px`）搭配无衬线正文（`PingFang SC`）与等宽元信息（`SF Mono`）。
- **间距、圆角、阴影与材质**：锐利出版物几何感（`0–4px` 极小圆角），以顶栏 `2–4px` 强调色横线与 `1px` 分栏线建立结构，**零毛玻璃零弥散阴影**。
- **组件形态**：下划线文字分类 Tab（区别于药丸芯片）、封面精选卡（带独立 SVG 潮汐几何封面画）、作者署名卡（`RS` / `RL` 圆形首字母印章）、编号更新快讯列表、杂志档案式详情页。
- **双端与桌面布局策略**：
  - TG / 手机 Web：刊头 + 下划线搜索条 + 下划线栏目栏，首屏封面感强但不挤压搜索入口。
  - 桌面 Web：`1440×960` 采用 **无侧栏顶部横排刊头 + 居中 12 栏杂志跨页**（上行 `7:5` 封面精选 vs 编号快讯；下行 `8:4` 推荐模块双栏 vs 作者聚焦卡片），横向空间利用率与排版美感俱佳。
- **深浅主题策略**：深色模式使用暖调炭黑（避免冷蓝刺眼），配合海沫与暖陶保持刊物温度。
- **动效建议**：克制的纸面淡入与下划线滑动（`0.18s`），避免浮夸弹性。
- **无障碍与低性能降级**：零模糊性能极佳；需注意**不同操作系统中文字体回退差异**（Windows / Android 若无宋体，需评估精简子集或系统 Serif 回退后的视觉一致性）。
- **最适合场景 / 缺点与成本**：最适合做内容策展、主题精选与未来作者主页品牌化；缺点是在需要高频批量扫描几十上百条模块列表时，信息密度不如方案 B。工程成本：**中**。

---

## 5. 自动化 QA 审计与未验证项（R2-S2 严格口径）

> **说明**：旧版 S1 报告曾笼统写为「21/21 ALL_PASS」，当时未覆盖全部交互控件、未检查宽高双维度与两两重叠、未核验渐变最差色标与祖先透明度。**以下为 R2-S2 升级审计脚本（见 [audit-report.json](./audit-report.json)）的真实输出口径。**

### 5.1 采样范围与负向自测
- **已修订并严格审计**：**原版 A · Tide Spatial**（7 张标准画板 + 6 组窄屏/短屏/放大字号/键盘展开状态）
- **冻结归档（未纳入本轮 P1 修订与严格复审）**：方案 B、方案 C、A+ 融合版
- **负向自测样例**（[src/audit-fixtures.html](./src/audit-fixtures.html)）：**4/4 全部检出**
  - `fail-touch-size`（`36×28px` 按钮）：已检出
  - `fail-touch-overlap`（两颗 `44×44` 按钮重叠 `12px`）：已检出
  - `fail-contrast-gradient-opacity`（`18px` 粗体渐变浅端白字 + `opacity: 0.25` 低透明正文）：已检出
  - `fail-narrow-overflow`（`320px` 容器内 `380px` 溢出子项）：已检出

### 5.2 原版 A · 严格审计实测结果

| 场景 / 视口 | 交互控件覆盖 | 最小命中 W×H | 重叠对 | 文本节点数 | 最低对比度 | 水平溢出 | 滚动与避让 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TG 手机浅色发现 (`390×844`) | `14/14` | `44×44` | `0` | `51` | `4.28:1`（2 项见下） | 无 | 分类横滑/正文纵滚/末项避让均通过 |
| TG 手机深色发现 (`390×844`) | `14/14` | `44×44` | `0` | `51` | `4.99:1`（0 失败） | 无 | 均通过 |
| 手机 Web 浅色发现 (`390×844`) | `16/16` | `44×44` | `0` | `52` | `4.28:1`（2 项见下） | 无 | 均通过 |
| 手机 Web 深色发现 (`390×844`) | `16/16` | `44×44` | `0` | `52` | `4.99:1`（0 失败） | 无 | 均通过 |
| TG 手机浅色详情 (`390×844`) | `6/6` | `46×44` | `0` | `29` | `4.83:1`（0 失败） | 无 | Sheet 纵滚/末项避让均通过 |
| 桌面 Web 浅色 (`1440×960`) | `19/19` | `174×18`（见下） | `0` | `75` | `4.28:1`（2 项见下） | 无 | — |
| 桌面 Web 深色 (`1440×960`) | `19/19` | `174×18`（见下） | `0` | `75` | `4.99:1`（0 失败） | 无 | — |
| 窄+短屏 TG 发现 (`320×568`) | `14/14` | `44×44` | `0` | `50` | `4.28:1`（2 项见下） | 无 | 分类横滑末项可达/纵滚避让通过 |
| 窄屏 TG 发现 (`360×800`) | `14/14` | `44×44` | `0` | `50` | `4.28:1`（2 项见下） | 无 | 均通过 |
| 短屏 TG 发现 (`375×667`) | `14/14` | `44×44` | `0` | `51` | `4.28:1`（2 项见下） | 无 | 均通过 |
| 窄+短屏 TG 详情 (`320×568`) | `6/6` | `46×44` | `0` | `29` | `4.83:1`（0 失败） | 无 | 均通过 |
| 放大字号 125% (`390×844`) | `14/14` | `44×44` | `0` | `51` | `4.28:1`（2 项见下） | 无 | 均通过 |
| 键盘展开 (`390×520`) | `10/10` | `44×44` | `0` | `47` | `4.28:1`（2 项见下） | 无 | Dock 自动隐藏/正文纵滚通过 |

### 5.3 如实登记的残留项与未验证项
- **已检出残留项（留待 S3 / P2 统一收口）**：
  1. 浅色 Hero 渐变最浅色标（`#156B63`）叠加 `rgba(255,255,255,0.18)` 胶囊背景时，`今日精选 · 网络工具 · 免 MITM` 与 `v1.0.0` 实测最差对比度为 `4.28:1`（低于 `4.5:1`）。
  2. 桌面侧栏 `登录 / 绑定账号` 按钮高度实测为 `174×18px` 且与顶部入口重复（已明确转入 `#108` P2 清单）。
- **未验证项**：
  1. **真机 WebView**：iOS Telegram WKWebView / Android Telegram WebView 真机安全区、原生返回与软键盘行为（按决议延期至 R4 `#206`）。
  2. **低端机 GPU 帧率**：`backdrop-filter: blur(18px)` 在低端 Android 上的真实滚动帧率与功耗（已提供 `html[data-perf="low"]` 纯色降级）。
  3. **读屏与辅助功能**：VoiceOver / TalkBack 实际播报顺序及系统 `150%–200%` 动态大字号。
  4. **跨平台中文字体回退**：方案 C 衬线标题在 Windows / Android 的回退字形（B/C 保持归档）。

---

## 6. 九维度横向对比表

| 评估维度 | A · Tide Spatial | B · Tide Minimal | C · Tide Editorial |
| --- | --- | --- | --- |
| **品牌辨识度** | ★★★★★（强延续潮汐视觉基因） | ★★★☆☆（偏通用工程工具感） | ★★★★★（独特温暖刊物气质） |
| **视觉品质** | ★★★★★（层次精致、原生感强） | ★★★★☆（克制干净、零噪音） | ★★★★★（版式节奏与艺术感强） |
| **可读性** | ★★★★☆（内容卡高对比实底） | ★★★★★（最高对比、等宽易扫） | ★★★★☆（大字清晰、衬线小字需控尺寸） |
| **操作效率** | ★★★★☆（顺手、焦点明确） | ★★★★★（信息密度与快捷键最佳） | ★★★☆☆（偏浏览阅读节奏） |
| **内容发现能力** | ★★★★☆（Hero 吸引力强） | ★★★☆☆（偏检索驱动） | ★★★★★（封面+快讯+作者三位一体） |
| **双端适配** | ★★★★★（TG 浮层与桌面岛自然映射） | ★★★★★（两端规范极简统一） | ★★★★☆（桌面无侧栏切换架构稍大） |
| **性能风险** | 中（局部 `backdrop-filter` 需降级开关） | 极低（纯平零模糊） | 低（纯平零模糊，关注字体加载） |
| **工程实现复杂度** | 中高（浮层层级、降级、安全区） | 低（最贴合 `#103` 现有基线） | 中（两套导航拓扑 + 衬线字体回退） |
| **长期扩展性** | ★★★★★（兼顾模块工具与新功能） | ★★★★★（扩展百级列表与筛选项最稳） | ★★★★☆（利于拓展作者主页与专题） |

---

## 7. 首选推荐与融合建议

### 首选建议：以 **A · Tide Spatial** 为主方向，吸收 **B · Minimal** 的效率骨架与 **C · Editorial** 的作者表达

**推荐理由**：
1. **品牌延续与原生体验最平衡**：`Tide · 潮汐` 本身定位为兼顾「发现体验」与「工具效率」的产品，A 方案完整保留了 KolaFlow 深海翡翠 + 珊瑚的辨识度，同时修正了旧版大面积模糊与桌面拉满裁切的问题，TG 手机端原生浮层感与桌面端 3 区布局都最成熟。
2. **避免极端取舍**：纯 B 虽然最稳最快，但在发现首页和 Telegram 原生场景下品牌温度偏弱；纯 C 的刊物感非常出众，但无侧栏结构在模块页/更新页高频切换时效率不如侧栏稳定。

### 可直接融合的元素（混搭菜单）
- **保留自 A（主框架）**：珠光晨雾 / 深海流萤色彩体系、桌面 3 区布局、手机悬浮胶囊 Dock、空间压暗 Sheet 详情过渡、局部毛玻璃 + `data-perf="low"` 纯色降级。
- **借用自 B（效率层）**：`推荐模块` 与 `模块` 列表页提供「紧凑表格视图」切换、全面统一 `SF Mono tabular-nums` 等宽版本/时间/快捷键（`⌘K`、`↑/↓`、`S`）、详情页规整的 2×2 核心规格格与清晰的 `2px` 键盘焦点环。
- **借用自 C（内容层）**：精选卡片的「作者署名条」与几何潮汐小插画、更新快讯的编号排版（`01 / 02 / 03`）以及未来的「作者聚焦」专题模块。

---

## 8. 维护者选型确认模板（完成后停在此处等待确认）

请回复以下四项决定后，再启动 R2-S2（Astra 独立设计评审）：

1. **主方向**：`A · Tide Spatial` / `B · Tide Minimal` / `C · Tide Editorial` / `混合方案`
2. **想保留的元素**：（例如：A 的 Dock 与色彩、B 的紧凑表格与规格格、C 的作者聚焦与编号快讯）
3. **希望调整的地方**：（例如：密度、圆角大小、主色倾向、字体偏好、桌面端导航形态）
4. **是否融合其他方案**：是 / 否（如是，请注明融合比例与页面归属）
