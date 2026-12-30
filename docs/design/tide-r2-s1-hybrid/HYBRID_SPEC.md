# KolaFlow Tide Next · A+ 融合版设计说明（Tide Spatial × Minimal × Editorial）

> **最终选型结论（维护者确认）**：对比原版 A 与 A+ 融合版后，**最终确定采用原版 A · Tide Spatial（潮汐灵境）**（见 `docs/design/tide-r2-s1/renders/a-spatial-*.png`）进入后续 R2-S2 独立设计评审。本目录（A+ 融合版）一并归档于 PR #111 作为探索对照参考，不修改任何业务代码/依赖/令牌。

---

## 1. 跨方案融合矩阵（为什么这样混搭）

| 页面区域 / 能力 | 主干来源 | 融入的具体元素 | 价值 |
| --- | --- | --- | --- |
| **色彩、材质与桌面架构** | **A · Tide Spatial** | 珠光晨雾 / 深海流萤双生色板、内容卡高对比实底、浮层克制毛玻璃（`blur(18px) saturate(160%)`）、`html[data-perf="low"]` 纯色降级、桌面 **3 区独立悬浮玻璃岛**、TG 悬浮胶囊 Dock、空间压暗 Sheet 详情 | 保留 Tide 品牌温度与原生精致感，同时规避大面积模糊风险 |
| **数据排印与快捷键语法** | **B · Tide Minimal** | 全站版本号（`v1.0.0`）、收藏计数、时间与快捷键（`⌘K` / `/` / `↑↓` / `Enter` / `S`）统一为 `SF Mono tabular-nums` | 纵向对齐清晰，提升高频扫读效率 |
| **推荐模块列表** | **A + B** | 桌面端提供 `卡片 / 紧凑表` 切换（默认紧凑表），移动端提供 `舒适 / 紧凑` 切换并收拢进单张 Spatial 圆角容器；显式 `2px solid` 键盘焦点环 | 兼顾美观与百级条目可扩展性，解决旧版宽屏扫读跨度大问题 |
| **左栏快捷视图** | **B · Tide Minimal** | 桌面左岛增加 `快捷视图`（已收藏 `2` / 通道：稳定 / 免 MITM `2`） | 重度用户一键直达常用筛选 |
| **今日精选 Hero 卡** | **A + C** | 右侧独立圆角几何潮汐插画框（图文分离，杜绝文字叠画）+ `RS` 圆形工作室署名章 | 提升首屏视觉记忆点与作者归属感，同时确保文字 100% 高对比 |
| **最近更新** | **A + C** | 保留 Spatial 圆角容器，左侧升级为高对比珊瑚色 `01 / 02 / 03` 编号快讯索引 | 增强时间线阅读节奏与刊物感 |
| **作者聚焦（桌面右栏）** | **C · Tide Editorial** | 圆形工作室印章（`RS` / `RL`）+ 简介 + `代表作：晨光 · 海风` / `代表作：夜航` | 为后续作者主页与专题化留出自然扩展位 |
| **模块详情页（晨光）** | **A + B + C** | A 的空间 Sheet 与悬浮底栏 + C 的几何封标/`RS` 作者署名条/`01–03` 编号更新日志 + B 的 `2×2` 边框键值规格格 | 一屏内同时完成「身份识别 → 核心参数 → 用途 → 更新 → 操作」 |

---

## 2. 产物清单（仓外独立目录 `docs/design/tide-r2-s1-hybrid/`）

- **对比板（混搭前 vs 混搭后）**：[overview-a-vs-hybrid.png](./renders/overview-a-vs-hybrid.png)
- **A+ 融合版全套 7 张总览**：[overview-hybrid-showcase.png](./renders/overview-hybrid-showcase.png)
- **交互式实时预览画廊**：[index.html](./index.html)
- **7 张独立原尺寸设计稿（`@2x`）**：
  - `a-hybrid-tg-mobile-light-discover.png`（`780×1688`）
  - `a-hybrid-tg-mobile-dark-discover.png`（`780×1688`）
  - `a-hybrid-web-mobile-light-discover.png`（`780×1688`）
  - `a-hybrid-web-mobile-dark-discover.png`（`780×1688`）
  - `a-hybrid-web-desktop-light-discover.png`（`2880×1920`）
  - `a-hybrid-web-desktop-dark-discover.png`（`2880×1920`）
  - `a-hybrid-tg-mobile-light-detail.png`（`780×1688`）
- **可编辑源文件**：`src/data.js`、`src/base.css`、`src/direction-a-hybrid.css`、`src/render-hybrid.js`、`src/artboard.html`、`src/overview.html`
- **自动化审计报告**：[audit-report.json](./audit-report.json)

---

## 3. 核心设计令牌（供后续 S3/S4 收敛 `tokens.css` 参考）

| 语义角色 | 浅色（珠光晨雾） | 深色（深海流萤） |
| --- | --- | --- |
| 画布背景 `--a-bg` | `#ECF3F5` | `#071118` |
| 实底内容卡 `--a-card` | `#FFFFFF` | `#101F2A` |
| 浮层玻璃 `--a-glass` | `rgba(255,255,255,0.80)` | `rgba(16,31,42,0.82)` |
| 主文字 `--a-ink` | `#0F242D` | `#EAF3F7` |
| 次要文字 `--a-muted` | `#49606C` | `#93AAB9` |
| 品牌主色 `--a-accent` | `#007069`（配白字） | `#5CE0C4`（配 `#06211F` 深墨字） |
| 珊瑚点睛 / 编号 `--a-coral` | `#AE410E`（配 `#FDECE3`） | `#FF9D5C`（配 `rgba(255,157,92,0.16)`） |
| 细分割线 `--a-border` | `rgba(15,36,45,0.09)` | `rgba(205,232,240,0.11)` |

- **动效与降级**：`prefers-reduced-motion: reduce` 关闭所有过渡；`html[data-perf="low"]` 关闭全部 `backdrop-filter` 回退为纯色高对比卡片。
- **未验证项**：真机 iOS/Android Telegram WebView 安全区与软键盘行为（延期至 R4）、低端 Android `backdrop-filter` 实测帧率、系统动态大字号缩放（130%–200%）。

---

## 4. 下一步确认（准备进入 R2-S2）

如确认锁定此 **A+ 融合版**，请告知：
1. 是否作为 R2-S1 最终定型稿（以及是否需要同步更新进 `PR #111` 与 `Issue #106`）；
2. 是否有细节需微调（例如桌面端默认展开「卡片」还是「紧凑表」、移动端默认「舒适」还是「紧凑」、是否调整珊瑚编号色饱和度）。
