import { test } from './fixtures';

// R1-S4（KolaFlow/miniapp-server#197）登录联调预备用例。
// 全部 fixme：等待 Codex 提供认证/会话契约后再接入真实接口，详见 e2e/LOGIN_CONTRACT.md。
// 用例仅使用合成身份，禁止引入任何真实用户数据（#193 硬边界）。

test.describe('登录联调预备（等待 #197 契约）', () => {
  test.fixme('登录取消：用户在授权页取消后回到未登录态并可重试', async () => {
    // 契约依赖：授权跳转可被取消（弹窗关闭/用户拒绝），回调不落地任何半成品会话。
    // 步骤：1. 点登录发起 TG OIDC 2. 取消授权 3. 断言回到未登录徽章、无 session cookie、
    // 无 localStorage/sessionStorage 残留 4. 再次发起可正常重试。
  });

  test.fixme('回调失败：state 失配/code 过期/提供方 error 参数三类失败的可区分呈现', async () => {
    // 契约依赖：回调失败错误码分类（state_mismatch / code_expired / provider_error）与可重试语义。
    // 步骤：1. 用 route 注入合成失败回调 2. 断言错误 UI 显示类别文案 3. 断言未写入会话缓存
    // 4. 返回入口不携带残留 token。
  });

  test.fixme('绑定冲突：GitHub 账号已绑其他 TG 身份时返回 409 且不发放权益', async () => {
    // 契约依赖：绑定冲突错误码（github_already_bound / tg_already_bound）与解除路径提示。
    // 步骤：1. 合成已绑定冲突响应 2. 断言冲突文案与引导 3. 断言权益状态仍为未绑定
    // 4. 断言本地缓存无部分写入。
  });

  test.fixme('会员撤权：服务端撤权后下一次校验即失去权益且缓存数据不再可见', async () => {
    // 契约依赖：会员状态版本/失效传播（session 版本 bump 或 logout-all）。
    // 步骤：1. 合成会员会话并展示权益 2. route 翻转为撤权响应 3. 触发刷新/重进
    // 4. 断言权益 UI 消失、受限操作被拦截。
  });

  test.fixme('退出登录：会话与三层缓存（cookie/sessionStorage/Query+Store）全部清理', async () => {
    // 契约依赖：logout 端点语义、会话 cookie 名称与清除方式、前端缓存键清单。
    // 步骤：1. 合成登录态并产生 Query 缓存与 store 状态 2. 点退出 3. 断言 cookie 清空、
    // sessionStorage 启动参数清理、Query cache 重置 4. 后退按钮不恢复权益视图。
  });
});
