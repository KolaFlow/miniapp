# 示例模块总览（合成数据）

本目录中的模块均为**合成示例数据**，只用于公开展示 Mini App 的构建流程与界面，不代表任何真实模块，也不会访问真实网络。

| 模块 | 版本 | MITM | 配套脚本 | 说明 |
| --- | --- | --- | --- | --- |
| [示例去广告](示例去广告.sgmodule) | v1.2.0 | 不需要 | —— | 合成示例：拦截两个示例广告域名；零证书、纯规则 |
| [示例拦截器](示例拦截器.sgmodule) | v1.0.0 | **需要**（示例 CA） | [示例拦截器.js](../scripts/http/示例拦截器.js) | 合成示例：演示 MITM、脚本与 URL 重写声明；仅用于界面与测试 |
| [示例流量面板](示例流量面板.sgmodule) | v0.9.0 | 不涉及 | [示例流量面板.js](../scripts/panel/示例流量面板.js) | 合成示例：展示 Panel 与 Script 能力推导；数据均为虚构 |
| [示例代理](示例代理.sgmodule) | v1.0.0 | 不涉及 | —— | 合成示例：代理规则段样例，分类由元数据标注为「代理」 |

> 该表同时是构建的输入之一：`go run ./cmd/kolaflow build` 会解析此表与各 `.sgmodule` 头部，生成 `miniapp/modules-data.js`、`miniapp/module-catalog.json`、`miniapp/app-meta.json` 等产物。
