# 登录联调契约需求（等待 #197 / Codex）

本文件是 `login-contract.spec.ts` 五个预备用例的契约依赖清单。Codex 侧契约就绪后，按此表接入真实接口并把 fixme 用例转为可执行；未列语义视为未约定，先补契约再改测试。

## 端点与流程

| 项                    | 需要约定                                                                                                           | 关联用例     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------ |
| TG OIDC 登录          | 发起端点、跳转 URL 形态、取消行为（关闭弹窗/拒绝授权的可观测信号）                                                 | 登录取消     |
| GitHub OAuth 测试登录 | 发起端点、回调路由、`error`/`error_description` 参数语义                                                           | 回调失败     |
| 回调失败分类          | `state_mismatch` / `code_expired` / `provider_error` 的错误码与前端文案映射；失败后是否允许同一会话重试            | 回调失败     |
| 账户绑定              | 绑定端点、冲突错误码（`github_already_bound` / `tg_already_bound`）、解除/换绑路径（#193 硬边界：禁昵称/邮件归并） | 绑定冲突     |
| 会员状态              | 权益判定来源（服务端快照或 token claim）、撤权传播方式（session 版本 bump / logout-all / TTL）                     | 会员撤权     |
| 退出登录              | logout 端点、会话 cookie 名称与属性、服务端失效与前端缓存清理的先后关系                                            | 退出缓存清理 |

## 前端缓存键清单（logout 必须清理）

- Cookie：会话 cookie（名称待定）
- sessionStorage：TG 启动参数缓存（tma.js SDK 会保存 launch params）
- TanStack Query 缓存：`build-manifest` 与后续同步类查询键
- Zustand：账户/权益状态（切片接入后补键名）

## 测试环境约束

- 仅合成身份：固定测试 Bot + 合成 user id / hash，禁用真实用户数据与生产凭据。
- 失败注入优先用 Playwright `page.route`（跨 chromium/webkit 可用），不依赖 CDP。
- 深链回跳契约（`legacy.ts`）在登录态下同样生效：登录后旧深链仍应回跳旧入口并保留参数。
