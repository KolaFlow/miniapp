# 公开数据契约

本目录定义 Mini App 公开产物与构建输入使用的 JSON Schema 与合成样例：

| 文件 | 说明 |
| --- | --- |
| `../apps/tide-next/tide-next-api.json` | R1 前端业务操作公开子集。按服务端合并提交 `sourceCommit` 生成，19 项操作中 11 项有响应定义，另含登录请求定义。按索引引用的 `$defs` 验证载荷 |
| `miniapp.schema.json` | `miniapp/app-meta.json` 契约：版本、更新日志、安装基地址与链接配置；`links.bot` 为可选字段 |
| `module-catalog.schema.json` | `miniapp/module-catalog.json` 与 `modules-data.js` 的模块展示字段契约 |
| `module-meta.schema.json` | `contracts/module-meta.json`（模块元数据输入）契约 |
| `release-manifest.schema.json` | `miniapp/release-manifest.json` 契约：产物与输入的文件清单及摘要 |
| `release.schema.json` | 可选显式发布展示元数据（`--release-meta`）：版本、代号与更新日志 |
| `surge-log.schema.json` | `miniapp/surge-log.json` 契约：Surge 更新日志样例结构 |
| `module-meta.json` | 合成示例模块的元数据输入（slug、图标、反馈路由与外部版本关联） |

公开仓库不包含 Worker 私有接口契约、生产数据或私仓快照。所有样例数据均为合成内容。

## 链接配置（`miniapp/links.json` 与 `app-meta.json` / `window.LINKS`）

- `links.group`、`links.channel`、`links.group_id`、`links.channel_id` 为必填字符串；空串表示未配置。
- `links.bot` 为可选字段：缺省或空串时 `app-meta.json` 不输出 `bot`，生成的 `window.LINKS.bot` 为 `null`，前端隐藏 bot 入口。
- 非空 `links.bot` 必须是 `https://t.me/<BotUsername>` 形式（用户名 5–32 位，字母开头、以 `bot` 结尾），由 schema `pattern`、`modulecatalog.Links.Validate` 与 `pnpm run verify` 共同校验；`http`、其他域名、查询串、路径或锚点一律拒绝。
- 普通跳转（`data-open` / `data-join="bot"`）直接打开 `links.bot`；`startapp` 深链使用 `<bot>?startapp=`。`app-meta.json` 的 `links` 与 `modules-data.js` 的 `window.LINKS` 归一化（缺省/空串等价于 `null`）后必须一致。

### 外部模块深链与旧 ID

Telegram 的外部模块入口使用 `<bot>?startapp=ext_<payload>`。将完整的 ASCII 模块 ID 按 base64url 编码，去掉末尾的 `=`，再加 `ext_` 前缀。含前缀的参数最长 512 个字符。普通浏览器可用 `?tgWebAppStartParam=` 传同样的参数或原始模块 ID。原有自研模块 slug 和 Surge 日志入口保持不变。

身份与目录版本确认后，深链只打开模块详情。旧 ID 映射到当前规范条目时，详情显示迁移提示，由用户决定是否重新导入。失效、已撤销或不合法的 ID 不启动安装。

版本固定的目录按规范 ID 折叠仍在分片中的镜像，静态目录优先采用同名存活条目。书架按当前目录解析收藏、关注和历史，同时保留原始记录，以便映射撤销后重新匹配。暂缓条目保留阻断详情，退出默认列表与推荐。

## 资源引用与部署基址

`kolaflow build` 生成的 `miniapp/index.html` 会按部署基址校验全部 `<script src>` 与 `<link rel="stylesheet" href>`：

- 引用按部署基址解析后必须同源（scheme 与 host 一致）且位于基址路径之下；禁止 `..`、反斜杠、跨域协议相对地址与锚点。
- 等价的相对路径（如 `app.js`、`./app.js`，根基址下的 `/app.js`）解析到同一资源时均通过。
- 每个资源必须真实存在于 `miniapp/` 目录中且只能出现一次；缺失、重复、错误来源或文件缺失都会使构建失败。
- 核心脚本顺序固定为 `telegram-web-app.js` → `modules-data.js` → `catalog-core.js` → `shelf.js` → `explore.js` → `console-live.js` → `app.js`；样式顺序固定为 `vendor/tabler.css` → `tokens.css` → `tabler-luma.css` → `app.css` → `tide.css` → `detail.css` → `shelf.css`。
- 默认部署基址为 `https://miniapp.example.invalid/`，可通过 `--base-url` 覆盖；它只参与本地解析校验，不指向任何真实服务。

## 可选本地脚本占位与 Profile 扩展位

- 模板 `internal/artifact/index.template.html` 在核心脚本之后保留唯一占位注释 `<!-- kolaflow:local-extensions -->`。公开构建不传扩展时移除该行；`--extension <name>.js`（可重复，按声明顺序）只在占位处注入本地脚本，并附带内容 SHA256 前 12 位 `?v=`。
- 扩展脚本名必须是 `<input>/miniapp/` 下真实存在的本地 `.js` 文件名：不允许 URL、路径分隔符、`..`、重复或与核心脚本同名；构建不会接受配置里的任意脚本、内联代码或远程地址。
- `renderProfile()` 在「控制台」与「帮助与关于」之间渲染通用挂载位 `<div id="profile-extension-slot" data-profile-slot>`，并在每次渲染后调用已注册扩展的 `mount({ slot, element, me, role })`。重绘前、离开「我的」以及身份/角色变化引发的重绘都会先调用上一次的 `unmount(context)`；重复渲染时先卸载并清空 slot，再重新挂载，保证同一扩展最多只有一个挂载。
- 扩展通过 `window.KolaFlowProfile.register({ id, mount, unmount })` 注册（`id` 唯一，返回注销函数）；参数不合法或重复 `id` 会抛错。辅助接口 `window.KolaFlowProfile.list()` 返回已注册 `id`。扩展异常不影响主导航与其他扩展。

## 构建输入与输出

`kolaflow build [--check] [--input DIR] [--output DIR] [--base-url URL] [--extension NAME] [--release-meta FILE]`：

- 默认读取仓库根（含合成样例 `modules/`、`contracts/`、`miniapp/links.json`、`miniapp/surge-log.json`、`internal/artifact/index.template.html`），输出到 `<输入根>/miniapp/`；不需要私有仓库或凭据即可完成构建与 `pnpm run verify`。
- `--input DIR` 指定显式输入根；`--output DIR` 指定独立输出目录（生成文件保持 `miniapp/` 下的相对结构，例如 `<output>/index.html`、`<output>/vendor/tabler.css`），manifest 中仍记录逻辑路径。`--check` 校验输出目录与源码生成结果是否一致。
- `--release-meta FILE` 可选读取显式发布展示元数据（符合 `contracts/release.schema.json`，仅含版本、代号与更新日志），覆盖默认合成样例并写入 `app-meta.json`、`modules-data.js` 与数据 BuildID；不传时保持公开内置样例不变。显式文件作为 `release-meta.json` 逻辑输入记入 `release-manifest.json`（含摘要与字节数）。
