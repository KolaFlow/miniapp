# R1 登录联调

`login-contract.spec.ts` 通过 Playwright 路由注入合成响应。字段和错误码以 [auth-contract.json](../auth-contract.json) 为准。测试不连接真实身份提供方。

| 场景     | 客户端预期                                                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 取消登录 | `POST /v1/auth/start` 返回授权 URL。模拟提供方返回 `/?auth_error=cancelled`，账户区显示取消提示并允许重试。                             |
| 回调异常 | 区分 `state_mismatch`、`code_expired`、`provider_error`、`reauth_required`，显示提示并从地址栏清除错误码。                              |
| 绑定冲突 | 模拟 409 响应，显示身份已占用，保持原账户权益。真实授权回调中的冲突由服务端用例验证。                                                   |
| 会员撤权 | 刷新权益重新读取 `GET /v1/session`，以最新的 `member` 为准。                                                                            |
| 退出     | `POST /v1/logout` 携带 `X-R1-CSRF: 1`。退出后检查启动参数清理和刷新后的访客态。Query、Zustand 及最近搜索的清理另见 `src/auth.test.ts`。 |

Web 与 Telegram 分别使用 `/v1/session` 和 `/v1/tg/session`。绑定前应先重新验证当前账户已有的登录方式。缺少许可时，服务端在发起授权前返回 409 和 `reauth_required`。跳转期间许可过期时回到首页显示相同提示。

真实 OAuth、Telegram initData 验签、跨端 Cookie 隔离和会员撤权传播需要在隔离环境用获准的测试身份验证。浏览器桩不提供这些验收证据。
