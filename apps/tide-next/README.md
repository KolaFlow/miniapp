# Tide Next（R1-S3 隔离 PoC 脚手架）

独立 Web 入口，产物输出到仓库根 `dist-next/`，不写入旧 `miniapp/` 目录，Pages 旧上传路径不变。

## 技术栈

TS strict · React 19 · Vite 8 · CSS Modules + CSS Variables · TMA.js SDK 4（自包 `public/telegram-web-app.js` adapter）· TanStack Router/Query · Zustand · Zod · Radix（按需，当前仅 About 页 Dialog）· Vitest · Playwright · Biome。依赖精确锁定，传递依赖见根 `package-lock.json`，CI 用 `npm ci`。

## 常用命令（仓库根目录）

```bash
npm run build:next        # 构建到 dist-next/ 并生成 manifest.json（含逐文件 sha256 与 gzip 尺寸）
npm run build:next:check  # 两次干净构建摘要一致 + 与已提交 dist-next 逐文件比对
npm run lint:next         # Biome ci
npm run typecheck:next    # tsc --noEmit
npm run test:next         # Vitest 单测
npm run test:next:e2e     # Playwright chromium（vite preview  serve dist-next，独立 QA 入口）
```

## 边界

- 生产凭据与真实用户数据不进 PoC；本入口仅供 QA 与后续切片开发。
- 非 Telegram 环境自动回退浏览器会话（浅色、无 initData）。
- `telegram-web-app.js` 来源版本登记见根 `THIRD_PARTY_NOTICES.md`。
- 真机 / TG 容器验收不在本切片范围，属阶段出口门禁 D1–D6。
