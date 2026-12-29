# 第三方组件与素材声明

本项目源代码以根目录 `LICENSE`（MIT）发布。下列第三方组件与品牌素材按其各自许可或授权随仓库分发：

## Tabler CSS 1.7.5

- 文件：`miniapp/vendor/tabler.part1.css`、`miniapp/vendor/tabler.part2.css`（由 `tabler.css` 按原顺序 `@import`）
- 来源：<https://unpkg.com/@tabler/core@1.7.5/dist/css/tabler.min.css>
- 许可：MIT，Copyright (c) 2018-2026 The Tabler Authors
- 许可证原文：`miniapp/vendor/LICENSE.tabler`（未作修改）
- 说明：两片拼接后与上游完整文件逐字节一致，详细版本与 SHA256 见 `miniapp/vendor/README.md`。

## Tabler Icons 3.52.0

- 文件：`miniapp/tabler-icons.svg`（由 `@tabler/icons@3.52.0` 的 outline 图标生成的本地 SVG sprite）
- 来源：<https://unpkg.com/@tabler/icons@3.52.0/icons/outline/>，上游仓库 <https://github.com/tabler/tabler-icons>
- 许可：MIT，Copyright (c) Paweł Kuna

```text
The MIT License (MIT)

Copyright (c) Paweł Kuna

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Telegram WebApp SDK

- 文件：`miniapp/telegram-web-app.js`
- 来源：Telegram 官方 Web App SDK 脚本（由 Telegram 随 Mini App 文档分发，文件保持原样）
- 版权：© Telegram FZ-LLC
- 说明：该文件用于与 Telegram 客户端 WebApp API 集成，不属于本项目 MIT 许可范围；使用时请遵守 Telegram 的服务条款与 Bot 平台规则。若需确认再分发条件，可替换为从 `https://telegram.org/js/telegram-web-app.js` 按固定版本获取。

## Telegram WebApp SDK（Tide Next 自包副本）

- 文件：`apps/tide-next/public/telegram-web-app.js`（构建时原样复制到 `dist-next/telegram-web-app.js`）
- 来源：<https://telegram.org/js/telegram-web-app.js>，2026-12-29 抓取
- SHA256：`baa788a6f686f4238db1b82ce8e76470930af7411b18b521ebb95a2c1480a267`
- 版本登记：上游脚本不携带版本号；以上述抓取日期与 SHA256 作为来源登记，且与旧版内嵌副本 `miniapp/telegram-web-app.js` 逐字节一致。
- 版权：© Telegram FZ-LLC，不属于本项目 MIT 许可范围，使用须遵守 Telegram 服务条款与 Bot 平台规则。
- 说明：Tide Next 的 pnpm 依赖（React、Vite、TMA.js SDK 等）在 `apps/tide-next/package.json` 精确锁定，传递依赖由根 `pnpm-lock.yaml` 锁定，CI 使用 `pnpm install --frozen-lockfile` 安装。

## KolaFlow 品牌素材与分享卡

- 文件：`miniapp/kolaflow-icon.png`、`miniapp/icons.svg`、`miniapp/share-cards/*.jpg`（15 张分享卡）
- 版权：KolaFlow 项目
- 授权：经项目所有者确认，这些品牌素材与分享卡随本项目以 MIT 许可一并公开（分享卡中的模块名称与图标仅用于展示对应模块的概览卡片）。

## 合成示例数据

`modules/`、`contracts/module-meta.json`、`miniapp/links.json`、`miniapp/surge-log.json`、`miniapp/external-modules.json`、`miniapp/external-overrides.json` 以及构建生成的 `miniapp/*.json` / `modules-data.js` 均为合成数据，不含任何真实模块配置、邀请链接、群组 ID、订阅凭据或生产地址，随项目以 MIT 许可发布。

## 外部模块来源标识

前端 `miniapp/catalog-core.js` 保留对外部社区目录 `https://son.zhiaon.top/m/<slug>.sgmodule` 的严格地址校验与 `zhiaon:` 稳定 ID 规则，用于兼容既有的外部模块索引格式；仓库不包含该站点的真实快照数据。
