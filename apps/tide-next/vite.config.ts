/// <reference types="vitest/config" />

import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: '../../dist-next',
    emptyOutDir: true,
    // 兼容基线：iOS Safari / Telegram WKWebView 17.5+（Baseline Widely Available）
    // 运行期 ES2026 API 由 src/lib/es-compat.ts 做特征检测与零依赖回退
    target: 'es2023',
    // iOS 17.5+ / Android WebView 123+ 已原生支持 <link rel="modulepreload">，保留原生发射、跳过旧浏览器 polyfill
    modulePreload: { polyfill: false },
    // 使用 Rolldown 默认分包：手写 vendor 分组会强制跨 chunk 导出并拆分 gzip 字典，
    // 在引入 Base UI / Lucide 后使首屏 JS gzip 超出 192000 B 预算；默认分包仍自动拆出异步路由。
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
