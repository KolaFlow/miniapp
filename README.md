# KolaFlow Mini App

[KolaFlow](https://github.com/KolaFlow) · [在线演示预览](https://kolaflow.github.io/miniapp/) · [提交前端问题](https://github.com/KolaFlow/miniapp/issues)

<p align="left">
  <a href="https://kolaflow.github.io/miniapp/">
    <img src="https://img.shields.io/badge/GitHub_Pages-在线演示预览-006E69?style=for-the-badge&logo=githubpages&logoColor=white" alt="打开 GitHub Pages 演示" height="30">
  </a>
</p>

KolaFlow Telegram Mini App（Tide · 潮汐）的**开源前端与构建工具**。本仓库提供用户端页面的完整源码、模板、构建管线以及一套完全合成、可离线运行的示例数据与演示服务器，让贡献者无需任何生产凭据即可构建、运行和测试 Mini App。

> 迁移自 KolaFlow 私有仓库的白名单公开范围：仅包含用户端前端、页面模板、前端构建逻辑与合成样例；**不包含** Cloudflare Worker 生产实现、管理员控制台、正式模块数据、订阅信息或任何凭据。

## 特性

- **Tide · 潮汐**用户端：四栏导航（发现 / 模块 / 更新 / 我的）、自研库与外部库统一搜索、收藏/关注/最近浏览（按已验证 UID 本地隔离）、模块详情、分享卡片预览、更新日志与只读用户控制台。
- **确定性构建**：`go run ./cmd/kolaflow build` 从合成输入生成 `miniapp/` 下的 JSON、兼容 JS、`index.html` 与 `release-manifest.json`，所有脚本与 CSS 引用按内容哈希刷新版本。
- **合成样例数据**：`modules/` 下的 4 个示例模块、6 条外部目录样例、Surge 更新日志样例、示例链接配置，全部为 `.invalid` / `example.invalid` 等保留域名或虚构内容。
- **本地演示服务器**：`node demo/server.mjs` 提供静态托管与模拟 API（`/auth`、`/me`、`/detail`、`/install`、`/ext-config`、`/ext-copy`、`/share-message`、`/share-surge`），可切换 **会员 / 非会员 / 会话过期 / 服务错误** 四种状态；演示模式禁用外部库的源站实时兜底，不发起任何真实外网请求。
- **GitHub Pages 公开预览**：`https://kolaflow.github.io/miniapp/` 直接只读加载公开 [`KolaFlow/catalog`](https://github.com/KolaFlow/catalog) 仓的外部目录分片（逐分片校验 SHA-256），不混入上述合成示例模块，也不请求私有身份与目录接口；自研模块、导入与转交 Surge 仍引导到 Telegram 小程序内完成。
- **边界清晰**：`admin-console.js` 及管理控制台入口、样式、脚本标签已从公开版本剥离；权限判断仍由部署方服务端负责。

## 目录结构

```text
.
├── cmd/kolaflow/              # 构建命令行：build [--check]
├── contracts/                 # 公开数据契约（JSON Schema）与合成模块元数据
├── demo/server.mjs            # 本地演示服务器与模拟 API
├── internal/
│   ├── artifact/              # 产物构建、schema 校验、release manifest
│   ├── modulecatalog/         # 模块表解析、展示模型、脚本/CSS 版本哈希
│   └── surgelog/              # Surge 更新日志数据模型与离线渲染
├── miniapp/                   # 前端源码、静态资源与构建产物
│   ├── app.js / explore.js / shelf.js / catalog-core.js / console-live.js
│   ├── *.css / telegram-web-app.js / icons.svg / tabler-icons.svg / kolaflow-icon.png
│   ├── share-cards/           # 15 张分享卡素材
│   ├── vendor/                # Tabler CSS 分片（MIT）与版本说明
│   ├── links.json             # 合成链接配置（含可选 bot 链接）
│   ├── external-modules.json  # 合成外部目录样例
│   ├── surge-log.json         # 合成 Surge 更新日志样例
│   ├── index.html             # 构建产物：页面
│   ├── modules-data.js        # 构建产物：window.MODULES 等兼容数据
│   ├── module-catalog.json    # 构建产物：模块目录契约
│   ├── app-meta.json          # 构建产物：版本、日志、安装基地址、链接
│   └── release-manifest.json  # 构建产物：输入/产物摘要清单
├── modules/                   # 合成示例模块（README.md + 4 个 .sgmodule）
├── tests/                     # Node 测试（目录核心、书架、用户控制台、演示服务器）
└── THIRD_PARTY_NOTICES.md     # 第三方组件与素材声明
```

## 环境要求

- Go 1.27+（`go.mod` 声明 `go 1.27` / `toolchain go1.27.5`）
- Node.js 26.x（仅用于本地演示服务器与测试，无需安装第三方包）

## 快速开始

```bash
# 1. 生成/刷新构建产物（已提交的产物应与源码一致）
go run ./cmd/kolaflow build
go run ./cmd/kolaflow build --check

# 可选：显式输入/输出目录、固定本地扩展脚本与显式发布展示元数据（详见 contracts/README.md）
go run ./cmd/kolaflow build --input <输入根> --output <输出目录> --extension local-ext.js --release-meta release.json

# 2. 启动本地演示（默认 http://127.0.0.1:8787/）
node demo/server.mjs            # 或 pnpm run demo
```

演示模式通过查询参数设置，写入 cookie 后重定向回页面：

| URL | 状态 |
| --- | --- |
| `http://127.0.0.1:8787/?demo=member` | 会员（默认）：可查看详情配置、复制链接、安装 |
| `http://127.0.0.1:8787/?demo=nonmember` | 非会员：仅可浏览摘要，受保护操作禁用/拒绝 |
| `http://127.0.0.1:8787/?demo=expired` | 会话过期：API 返回 401，页面显示过期提示 |
| `http://127.0.0.1:8787/?demo=error` | 服务错误：API 返回 500，页面进入失败态 |

演示服务器会在返回 `index.html` 时注入 `window.__KOLAFLOW_REMOTE_FALLBACK__ = false`，使外部目录只读本地 `external-modules.json`，失败也不回退到真实源站。

## 构建与数据流

输入（均为合成样例）：

- `modules/README.md` 的「模块总览」表 + `modules/*.sgmodule` 头部（日期、作者、标签、图标、能力段）
- `contracts/module-meta.json`（slug、分类覆盖、图标 id、反馈路由、外部版本关联）
- `miniapp/links.json`（群组/频道/bot 链接；空串渲染为 `null`）
- `miniapp/surge-log.json`（Surge 更新日志样例）
- `internal/artifact/index.template.html`、`internal/modulecatalog/tabler.template.css`
- `internal/**` 与 `miniapp/**` 手写源文件（脚本与 CSS 按内容 SHA256 前 12 位刷新 `?v=`）

输出（`go run ./cmd/kolaflow build` 写入 `miniapp/`）：

| 产物 | 说明 |
| --- | --- |
| `modules-data.js` | `window.MODULES`、`MODULES_BUILD`、`LINKS`、`INSTALL_BASE`、`APP_VERSION`、`APP_CHANGELOG` |
| `module-catalog.json` | 符合 `contracts/module-catalog.schema.json` 的模块目录 |
| `app-meta.json` | 版本、更新日志、安装基地址与链接配置 |
| `surge-log.json` | 规范化后的 Surge 更新日志样例 |
| `index.html` | 由模板生成并回填脚本/样式/Surge 日志内容哈希 |
| `vendor/tabler.css` | 由模板生成的 Tabler 分片载入包装 |
| `release-manifest.json` | 构建号、产物与输入的文件清单及 SHA-256 |

构建会校验全部公开 JSON Schema、模块元数据与模块总览的一致性、链接与脚本标签唯一性、页面资源按部署基址的同源/存在/唯一/加载顺序；`build --check` 用于 CI 检查产物漂移。`links.bot`、资源解析、可选本地脚本占位与 Profile 扩展位契约见 `contracts/README.md`。

## 测试与验证

```bash
pnpm run verify        # build --check + go test ./... + node --test tests/*.test.mjs
pnpm run test:go       # Go 单元与集成测试
pnpm run test:node     # Node 测试
```

测试覆盖：模块表解析与能力推导、元数据校验、构建确定性与漂移收敛、manifest 摘要清单、schema 漂移拒绝、公开源码无私仓标识/真实快照检查、版本元数据一致性（`app-meta.json` 与 `APP_VERSION`/`APP_CHANGELOG` 及 index 缓存键）、目录核心（外部模块白名单与 strict rawUrl）、本地书架 UID 隔离、只读用户控制台、演示服务器全部模拟接口与四种状态。

## 模拟 API 约定

演示服务器位于 `demo/server.mjs`，所有 API 路径同源、`Cache-Control: no-store`：

| 方法与路径 | 说明 |
| --- | --- |
| `POST /auth` | 请求体 `{ initData }`；有效返回 `{ ok: true, uid }`，无效 400，过期 401，错误 500 |
| `GET /me`（可带 `?refresh=1`） | 返回 `{ uid, name, username, photo, role, whitelisted, member: { group, channel, bot } }` |
| `GET /detail/<模块名>?purpose=view` | 详情摘要与历史；会员额外返回 `config` 与配置统计 |
| `GET /detail/<模块名>?purpose=link` | 会员返回 `shareURL`（`/content/<slug>?demo=1`）；非会员 403 |
| `GET /install/<模块名>?initData=...` | 会员返回包含 `surge:///install-module?...` 链接的 HTML 安装中间页；非会员 403 |
| `GET /ext-config?raw=<外部 rawUrl>` | 仅接受 `https://son.zhiaon.top/m/<slug>.sgmodule`，返回合成外部配置文本 |
| `GET /ext-copy?raw=<外部 rawUrl>` | 返回合成外部复制链接 `{ url }` |
| `GET /share-message/<模块名>?slug=...` | 返回 `{ id, expirationDate }`；名称与 slug 不匹配 404 |
| `GET /share-surge?kind=stable&platform=mac&version=6.13.0` 或 `kind=beta&date=YYYY-MM-DD` | 返回 `{ id, expirationDate }` |
| `GET /content/<slug>` | 会员读取合成配置文本（复制链接目标页）；非会员 403 |

接入真实后端时，只需实现以上同源接口并替换 `miniapp/links.json`、安装基地址（`internal/modulecatalog` 中的 `installBase`）与构建输入数据即可；`admin-console` 相关能力不在本仓库范围内。

## 开源范围与已知未覆盖项

- 本仓库是迁移的第一阶段交付：用户端前端、公开构建链、合成样例、演示服务器与公开测试已就绪。
- 尚未包含：真实外部库同步 workflow、生产 Worker 部署配置与回滚链路、真机视口（390×844 / 359px）与 Telegram 真机验收。
- 分享卡图片（`miniapp/share-cards/`）沿用原项目的 15 张素材作为示例静态资源；演示服务器不依赖它们生成真实分享卡。
- 原私有仓库的完整 Go/Node 测试套件（含 Worker、管理员控制台与真实双目录集成用例）留在私有侧；本仓库测试为公开范围重新编写与适配。

## 许可证

代码以 [MIT License](LICENSE) 发布。第三方组件与品牌素材的许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
