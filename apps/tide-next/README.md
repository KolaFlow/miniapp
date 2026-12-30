# Tide Next（R1 隔离 PoC）

独立 Web 和 Telegram 入口。产物写入仓库根 `dist-next/`，旧 `miniapp/` 和 Pages 上传路径不变。首页的「同步测试目录」只包含三条合成记录。

## 本地验证

使用 `toolchain/package.json` 锁定的 Node.js 和 pnpm，在仓库根目录运行。

```bash
pnpm install --frozen-lockfile
pnpm run contracts:next:check
pnpm run lint:next
pnpm run typecheck:next
pnpm run test:next
pnpm run build:next
pnpm run build:next:check
pnpm -F tide-next exec playwright install chromium webkit
pnpm run test:next:e2e
pnpm -F tide-next exec node scripts/report.mjs
```

`build:next:check` 比较两次干净构建的清单摘要，并重新读取已提交的目录，核对文件集合、每个文件的 SHA-256、字节数和 gzip 大小。此命令不改写产物。

## 契约更新

`auth-contract.json`、`sync-contract.json` 和 `tide-next-api.json` 的 `$defs` 同时提供客户端静态类型和运行时校验规则。更新契约后运行 `pnpm run contracts:next`，将 JSON 和 `src/generated/` 一并提交。生成器只在开发阶段使用，不加载外部引用。生成文件带源文件摘要，长度、正则等不会体现在 TS 类型中的约束发生变化时也需重新生成。

`contractValidator(schema, key)` 根据文档和定义名推导输出类型，并用 Zod 从同一份 JSON Schema 创建校验器。CI 单独执行只读检查，缺失或过期的类型文件都会阻断测试。跨仓修改仍须与服务端契约对账。

## 浏览器验收

- `core.spec.ts`、`explore.spec.ts` 和 `weaknet.spec.ts` 覆盖入口、合成 Telegram 启动、旧深链回跳、筛选刷新与路由级延迟或断连。
- `login-contract.spec.ts` 使用[合成认证响应](e2e/LOGIN_CONTRACT.md)。`sync-panel.spec.ts` 验证访客收藏先预览后确认、删除冲突不重试和本地记录保留。仅运行 Vite 静态预览时没有账户后端。
- `performance.spec.ts` 使用独立浏览器上下文、禁用 HTTP 缓存、本地预览与合成访客会话。按首页实际请求的 JS 路径去重，累加构建清单中的 gzip 字节数（含 Telegram SDK 和共享依赖）。从导航开始计时至访客收藏按钮首次启用，再实际点击验证。结果写入 `test-results/qa-report.md`。
- 维护者确认阈值后，可在 GitHub Actions 仓库变量或本地环境中设置 `TIDE_NEXT_JS_GZIP_BYTES` 和 `TIDE_NEXT_GUEST_READY_MS`。每项未设置时只报告，已设置时必须为正整数，超过上限则测试失败。该测量不代表真机 WebView、完整可交互时间或线上网络表现。

生产凭据和真实用户数据不进 PoC。真机登录、撤权、性能预算确认和发布审批仍须单独验收。Telegram 脚本来源见仓库根 `THIRD_PARTY_NOTICES.md`。
