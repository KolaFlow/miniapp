# Tabler 静态资产（vendored）

本目录保存 Telegram Mini App 使用的 Tabler 资产副本。页面与静态服务器只从同源加载这些文件，**禁止运行时依赖 CDN**。

## 文件

| 文件 | 说明 |
| --- | --- |
| `tabler.part1.css` | Tabler 1.7.5 官方完整 CSS 的前半片（368527 字节），按顶层规则边界切分 |
| `tabler.part2.css` | 同一份官方 CSS 的后半片（315203 字节），两片拼接后与上游原文件逐字节一致 |
| `tabler.css` | 同源载入包装（由 `internal/modulecatalog/tabler.template.css` 生成，勿手改）：用两条 `@import layer(tabler)` 按原顺序加载两片，供 Luma 样式覆盖 |
| `split-tabler.mjs` | 升级时把上游完整 `tabler.min.css` 重新切成两片的脚本（见下） |
| `LICENSE.tabler` | Tabler 的 MIT 许可证原文 |
| `../tabler-icons.svg` | 由 `@tabler/icons@3.52.0` 的 outline 图标生成的隐藏 SVG sprite，共 76 个 `symbol` |

## Tabler CSS（分片）

- 版本：Tabler 1.7.5（文件头版权块第 2 行含 `Tabler v1.7.5`）
- 来源：<https://unpkg.com/@tabler/core@1.7.5/dist/css/tabler.min.css>
- 下载日期：2026-11-24
- 上游完整文件：683730 字节，SHA256 `d1708c69e6b07a5a3138b8549bf64e00cd9d18c130b9b2ba2d9e294956f7c564`
- `tabler.part1.css`：368527 字节，SHA256 `ca1df156a172f0cd1608baec46c5b3dfdf6462d377b5db82ff27f4020f26f832`
- `tabler.part2.css`：315203 字节，SHA256 `00b94d2a3682cbc57ca14fcc1ce6abe76eb888a0bc027a9c3f4e40bd5928a02c`
- 分片原因：上游完整 CSS 约 668 KB，按顶层 `}` 边界分片便于审阅与缓存。两片在 `tabler.css` 中仍按原顺序在同一 `@layer tabler` 内 `@import`，级联结果与单文件一致；`cat tabler.part1.css tabler.part2.css` 的 SHA256 与上游完整文件相同。
- 许可：MIT，Copyright (c) 2018-2026 The Tabler Authors，许可证原文见 `LICENSE.tabler`
- 文件字节与上游一致（含 `sourceMappingURL` 注释）；上游原文件没有结尾换行，分片保持原字节。

## 版本化

`tabler.css` 内部两个 `@import` 的 `?v=` 与 `index.html` 的 CSS link 由 `go run ./cmd/kolaflow build` 按**文件内容哈希**生成，`go run ./cmd/kolaflow build --check` 与 `pnpm run verify` 都会校验。不要手写这些值，否则浏览器或 CDN 的 `immutable` 缓存会继续命中旧文件。

## tabler-icons.svg

- 来源：`@tabler/icons@3.52.0` 的 outline 图标，逐个取自
  `https://unpkg.com/@tabler/icons@3.52.0/icons/outline/<name>.svg`
- 生成方式：每个图标转成一个 `<symbol id="ti-<name>">`，根节点 `style="display:none" aria-hidden="true"`；
  只保留 `path` 等形状元素及其自身属性，去掉外层 `class`、`width`、`height` 等属性，描边由 `symbol` 统一给出（`stroke="currentColor"`、`stroke-width="2"`）
- 使用时通过 `<use href="/tabler-icons.svg#ti-home">` 引用
- 当前 sprite SHA256：`437ce5c4847875d79596dade8e527fafda82e2611c6fd35fd1df7dda61acde4a`
- sprite 引用不带 `?v=`，走静态服务器对无版本资源的短缓存；升级图标后重新构建并部署即可生效，避免为 76 个 symbol 再引入一套版本生成。

## 为什么 vendor 而不是 CDN

- Mini App 是纯静态页面，由任意静态服务器（或本地 `node demo/server.mjs`）从 `miniapp/` 同源托管；运行时不允许依赖第三方 CDN。
- Telegram 客户端与部分网络环境下第三方 CDN 可达性不稳定，CDN 故障会直接让页面丢失样式与图标。
- 同源资产可以纳入自己的缓存策略，也能通过构建检查（`pnpm run verify`）核对版本号。

## 升级步骤

1. 从新版本官方 URL 下载完整 `tabler.min.css` 到临时目录（不要直接提交到仓库：会超过 512 KB 单文件门禁）。
2. 运行 `node miniapp/vendor/split-tabler.mjs /tmp/tabler.min.css`，脚本会在顶层规则边界切成 `tabler.part1.css` / `tabler.part2.css` 并校验拼接结果。
3. 同步更新本文件的版本号、来源 URL、下载日期、两片大小与 SHA256、完整文件 SHA256。
4. 运行 `go run ./cmd/kolaflow build`：自动把 `miniapp/index.html` 的 CSS link 与 `vendor/tabler.css` 内部两个 `@import` 的 `?v=` 改成文件内容哈希（不是 Tabler 版本号）。
5. 上游许可证如有变化，同步更新 `LICENSE.tabler`。
6. 图标升级时，按新版本 `@tabler/icons` 重新抓取 outline 图标并重新生成 `../tabler-icons.svg`，同步更新本节的版本号、图标数量与 SHA256。
7. 跑一次 `pnpm run verify` 确认同源资产与 CSS 版本检查通过。

## 许可

Tabler CSS 以 MIT 许可发布，版权归 The Tabler Authors。许可证原文取自
<https://raw.githubusercontent.com/tabler/tabler/main/LICENSE>（2026-11-24），未作修改。
Tabler Icons（`../tabler-icons.svg` 的源图标）同样以 MIT 许可发布，版权归 Paweł Kuna；详见仓库根目录 `THIRD_PARTY_NOTICES.md`。
