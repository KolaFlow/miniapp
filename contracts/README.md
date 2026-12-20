# 公开数据契约

本目录定义 Mini App 公开产物与构建输入使用的 JSON Schema 与合成样例：

| 文件 | 说明 |
| --- | --- |
| `miniapp.schema.json` | `miniapp/app-meta.json` 契约：版本、更新日志、安装基地址与链接配置；`links.bot` 为可选字段 |
| `module-catalog.schema.json` | `miniapp/module-catalog.json` 与 `modules-data.js` 的模块展示字段契约 |
| `module-meta.schema.json` | `contracts/module-meta.json`（模块元数据输入）契约 |
| `release-manifest.schema.json` | `miniapp/release-manifest.json` 契约：产物与输入的文件清单及摘要 |
| `surge-log.schema.json` | `miniapp/surge-log.json` 契约：Surge 更新日志样例结构 |
| `module-meta.json` | 合成示例模块的元数据输入（slug、图标、反馈路由与外部版本关联） |

公开仓库不包含 Worker 私有接口契约、生产数据或私仓快照。所有样例数据均为合成内容。
