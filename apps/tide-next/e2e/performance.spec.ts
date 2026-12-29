import { readFile } from 'node:fs/promises';
import { expect, recordNetwork, recordRepro, test } from './fixtures';

function checkLimit(name: string, value: number) {
  const raw = process.env[name];
  if (!raw) return;
  const limit = Number(raw);
  expect(Number.isSafeInteger(limit) && limit > 0, `${name} 应为正整数`).toBe(true);
  expect(value, name).toBeLessThanOrEqual(limit);
}

test('访客冷启动：首屏脚本 gzip 与首次可用收藏按钮', async ({ page }, testInfo) => {
  recordNetwork(testInfo, '本地静态预览，独立上下文，禁用 HTTP 缓存，合成访客会话');
  recordRepro(testInfo, '打开首页，记录首次可用的收藏按钮及首屏 JS，点击晨光收藏并检查状态。');
  const scripts = new Set<string>();
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path.endsWith('.js')) scripts.add(path.slice(1));
  });
  await page.route('**/v1/session', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('article button[aria-pressed]:enabled')) return;
      performance.mark('guest-ready');
      observer.disconnect();
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true });
  });
  await page.goto('/');
  const favorite = page.getByRole('article', { name: '晨光' }).getByRole('button');
  await expect(favorite).toBeEnabled();
  const readyMs = await page.evaluate(() =>
    Math.ceil(performance.getEntriesByName('guest-ready')[0]?.startTime ?? 0),
  );
  expect(readyMs).toBeGreaterThan(0);
  expect(scripts.has('telegram-web-app.js')).toBe(true);
  expect([...scripts].some((file) => file.startsWith('assets/index-'))).toBe(true);
  const { files } = JSON.parse(await readFile('../../dist-next/manifest.json', 'utf8'));
  let gzipBytes = 0;
  for (const file of scripts) {
    expect(files[file]?.gzipBytes, file).toBeGreaterThan(0);
    gzipBytes += files[file].gzipBytes;
  }
  testInfo.annotations.push({
    type: 'performance',
    description: `首屏 JS gzip ${gzipBytes} B，访客收藏按钮就绪 ${readyMs} ms，脚本 ${[...scripts].sort().join('、')}`,
  });
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  checkLimit('TIDE_NEXT_JS_GZIP_BYTES', gzipBytes);
  checkLimit('TIDE_NEXT_GUEST_READY_MS', readyMs);
});
