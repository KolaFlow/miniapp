# Tide Next `src/components/ui/`（shadcn/ui · Base UI 模式）

- **模式与来源**：组件源码归项目所有，手工审阅后落码（未直接运行 shadcn CLI 写文件）。Button / Input 源自已签收原型 `s3-batch2/src/components/ui/button.tsx` 与 `input.tsx`（基于 `@base-ui/react` 1.10.0 + CVA 0.7.1），并保留仓库既有 API 契约。
- **别名**：`@/` 映射到 `apps/tide-next/src/`（配置于 `tsconfig.json` `compilerOptions.paths` 与 `vite.config.ts` `resolve.alias`，Vitest 共用 Vite resolve）。`cn` 位于 `@/lib/utils`，运行时仅使用 `clsx` 2.1.1。`components.json` 记录对应 shadcn 别名约定。
- **`cn` 与 `tailwind-merge` 取舍**：`tailwind-merge` 3.7.3 按指定精确版本保留在依赖中，但不进入首屏热路径——其词典约增加 9 KB gzip，会使首屏 JS 突破 192000 B 硬预算。项目 Preflight 关闭、CVA `variant` 互斥输出，且将 `px-*` 内边距只放在 `size`（不重复放进 `variant`），避免不同优先级工具类冲突，因此 `cn` 用 `clsx` 拼接已足够。
- **版本与精确锁定**：`@base-ui/react@1.10.0`、`lucide-react@1.97.0`、`class-variance-authority@0.7.1`、`clsx@2.1.1`、`tailwind-merge@3.7.3`，与原型一致。
- **兼容与升级策略**：
  - 新组件优先用 Base UI 原语与 Tailwind 工具类（Preflight 保持关闭，按钮/输入/弹层/卡片显式带 `border-solid`、`box-border` 与 `font-sans`）。批 2 已移除 `@radix-ui/react-dialog`，统一使用 `@base-ui/react/dialog`，不再并行维护两套弹层。
  - 升级 Base UI / Lucide / Tailwind 时，先核对 peer 依赖与 WebView 基线（iOS 17.5+、Android WebView 123+），再逐项跑组件单测与双引擎 e2e，不做未经审阅的批量重生成。
- **API 摘要**：
  - `ui/button`：`Button`（`variant: 'ghost' | 'primary' | 'danger'`，默认 `ghost`；`size: 'default' | 'sm' | 'lg' | 'icon'`；默认 `type="button"`；`loading` 时禁用 + `aria-busy="true"` 并保留文本；透传 HTML 属性与 React 19 `ref`）及 `buttonVariants`。
  - `ui/icon-button` / `components/IconButton`：`IconButton` 强制 `aria-label` 或 `aria-labelledby`，固定 `size="icon"`（44×44 CSS px 命中区）。
  - `ui/input`：`Input`（Base UI Input 底层）；`components/TextField` 保留 `label` / `hint` / `error` / `id` 复合包装，合并外部 `aria-describedby` 并维护 `aria-invalid` 与 `role="alert"`。
  - `ui/dialog`：`Dialog` / `DialogTrigger` / `DialogPortal` / `DialogBackdrop` / `DialogPopup`（`variant: 'dialog' | 'sheet'`，含 `env(safe-area-inset-bottom)` 与 `overscroll-contain`）/ `DialogTitle` / `DialogDescription` / `DialogClose`（仅子路径导入 `@base-ui/react/dialog`）；`components/Modal` 与 `components/Sheet` 保留既有 `ModalProps`，封装单参 `onOpenChange` 与 `render` 防嵌套 `<button>`。
  - `ui/card`：`Card` / `CardHeader` / `CardTitle` / `CardAction` / `CardContent`（Tailwind v4 语义令牌）；`components/Card` 保持 `CardProps` 与 `<section>` 直属子元素结构。
- **批 3 样式收敛**：已迁移 `router.tsx`、`pages/Home.tsx`、`pages/Explore.tsx`、`pages/About.tsx` 与 `SyncPanel.tsx` 至 Tailwind v4 语义令牌与响应式布局，并删除最后 5 个 `*.module.css`（`apps/tide-next/src/` 下现存 0 个 `*.module.css`）。Preflight 保持关闭，导航/筛选链接保持 ≥44px 命中区、安全区 inset 与 `aria-[current=page]` / `aria-[pressed=true]` 状态样式。
