# Tide Next（R1-S3 隔离 PoC 脚手架）

独立 Web 入口，产物输出到仓库根 `dist-next/`，不写入旧 `miniapp/` 目录，Pages 旧上传路径不变。

## 技术栈

TS strict · React 19 · Vite 8 · CSS Modules + CSS Variables · TMA.js SDK 4（自包 `public/telegram-web-app.js` adapter）· TanStack Router/Query · Zustand · Zod · Radix（按需，当前仅 About 页 Dialog）· Vitest · Playwright · Biome。依赖精确锁定，传递依赖见根 `pnpm-lock.yaml`，CI 用 `pnpm install --frozen-lockfile`。

## 常用命令（仓库根目录）

```bash
pnpm run build:next        # 构建到 dist-next/ 并生成 manifest.json（含逐文件 sha256 与 gzip 尺寸）
pnpm run build:next:check  # 两次干净构建摘要一致 + 与已提交 dist-next 逐文件比对
pnpm run lint:next         # Biome ci
pnpm run typecheck:next    # tsc --noEmit
pnpm run test:next         # Vitest 单测
pnpm run test:next:e2e     # Playwright chromium + webkit（vite preview serve dist-next，独立 QA 入口）
```

e2e 说明：`e2e/core.spec.ts` 覆盖独立入口、合成 TG 容器启动、旧深链回跳、刷新与前进后退；
`e2e/weaknet.spec.ts` 用 route 注入模拟弱网/断连降级；`e2e/login-contract.spec.ts` 为 #197
登录联调预备用例（fixme，契约见 `e2e/LOGIN_CONTRACT.md`）。每个用例自动登记浏览器版本与
网络条件，`node scripts/report.mjs` 从 results.json 生成 `test-results/qa-report.md`
（含失败截图与复现步骤）。弱网为浏览器无关的 route 级延迟/abort，不等价于真机弱网。

## 边界

- 生产凭据与真实用户数据不进 PoC；本入口仅供 QA 与后续切片开发。
- 非 Telegram 环境自动回退浏览器会话（浅色、无 initData）。
- `telegram-web-app.js` 来源版本登记见根 `THIRD_PARTY_NOTICES.md`。
- 真机 / TG 容器验收不在本切片范围，属阶段出口门禁 D1–D6。
