import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const miniappDir = path.join(repoRoot, 'miniapp');
const shotDir = path.join(repoRoot, 'test-results', 'qa1-screenshots');
const isExternalTarget = Boolean(process.env.QA1_BASE_URL?.trim());

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const VIEWPORTS = [
  { name: 'narrow-359', width: 359, height: 780 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 800 },
];

fs.mkdirSync(shotDir, { recursive: true });

function attachDiagnostics(page, allowedOrigin, { allowExternal = false } = {}) {
  const pageErrors = [];
  const sameOriginFailures = [];
  const unexpectedExternal = [];

  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  page.on('response', (res) => {
    const url = res.url();
    if (!url.startsWith(allowedOrigin)) return;
    const status = res.status();
    // /me intentionally returns 401/500 in expired/error demo tests, so callers filter if needed.
    if (status >= 400) {
      sameOriginFailures.push({ url, status });
    }
  });

  if (!allowExternal) {
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http://') || url.startsWith('https://')) {
        if (!url.startsWith(allowedOrigin)) {
          unexpectedExternal.push(url);
        }
      }
    });
  }

  return { pageErrors, sameOriginFailures, unexpectedExternal };
}

async function blockExternalRequests(page, allowedOrigin) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(allowedOrigin) || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
      return route.continue();
    }
    return route.abort('blockedbyclient');
  });
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(metrics.scrollWidth, `${label} horizontal overflow`).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

async function openDemo(page, baseURL, mode) {
  const origin = new URL(baseURL).origin;
  const target = isExternalTarget ? baseURL : `${baseURL}/?demo=${encodeURIComponent(mode)}`;
  await blockExternalRequests(page, origin);
  const diag = attachDiagnostics(page, origin);
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(mode === 'expired' ? '#session-expired' : '#dock', { state: 'visible' });
  await page.waitForTimeout(300);
  return diag;
}

test.describe('QA1 浏览器回归（无密钥 / 合成数据）', () => {
  test('四栏导航、搜索筛选、详情 Sheet 与更新通道切换', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const diag = await openDemo(page, baseURL, 'member');

    // 发现页首屏
    await expect(page.locator('#discover')).toBeVisible();
    await expect(page.locator('#dock button[data-view="home"]')).toHaveAttribute('aria-current', 'page');
    await assertNoHorizontalOverflow(page, 'home-390');
    await page.screenshot({ path: path.join(shotDir, 'flow-01-home.png'), fullPage: false });

    // 模块页：搜索 + 切换分类 + 打开并关闭详情
    await page.locator('#dock button[data-view="explore"]').click();
    await expect(page.locator('#explore')).toBeVisible();
    await expect(page.locator('#dock button[data-view="explore"]')).toHaveAttribute('aria-current', 'page');
    await page.waitForTimeout(200);
    await assertNoHorizontalOverflow(page, 'explore-390');
    await page.screenshot({ path: path.join(shotDir, 'flow-02-explore.png'), fullPage: false });

    const searchInput = page.locator('#explore-search');
    await searchInput.fill('广告');
    await page.waitForTimeout(200);
    await page.locator('#explore-kinds button[data-explore-kind="modules"]').click();
    await page.waitForTimeout(150);
    await expect(page.locator('#explore-kinds button[data-explore-kind="modules"]')).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: path.join(shotDir, 'flow-03-search.png'), fullPage: false });

    // 如果有结果按钮/卡片，验证可以打开详情 Sheet 再关闭
    const firstResult = page.locator('#explore-results button, #explore-results [data-module-id], #explore-results .tide-row').first();
    if (await firstResult.count() > 0 && await firstResult.isVisible()) {
      await firstResult.click();
      await page.waitForTimeout(250);
      const modalOpen = await page.locator('#modal[open]').count();
      const extOpen = await page.locator('#ext-detail[open]').count();
      if (modalOpen > 0) {
        await page.screenshot({ path: path.join(shotDir, 'flow-04-detail.png'), fullPage: false });
        await page.locator('#modal-close').click();
        await expect(page.locator('#modal')).not.toHaveAttribute('open', '');
      } else if (extOpen > 0) {
        await page.screenshot({ path: path.join(shotDir, 'flow-04-detail.png'), fullPage: false });
        await page.locator('#ext-detail-close').click();
        await expect(page.locator('#ext-detail')).not.toHaveAttribute('open', '');
      }
    }

    // 更新页：先切到「Surge」子标签，再切换 正式版 / Beta
    await page.locator('#dock button[data-view="surge"]').click();
    await expect(page.locator('#surge')).toBeVisible();
    await page.locator('#catalog-updates-panel [role="tab"]', { hasText: 'Surge' }).click();
    await page.locator('#surge .surge-tab[data-channel="beta"]').click();
    await expect(page.locator('#surge .surge-tab[data-channel="beta"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#surge .surge-tab[data-channel="stable"]').click();
    await expect(page.locator('#surge .surge-tab[data-channel="stable"]')).toHaveAttribute('aria-pressed', 'true');
    await assertNoHorizontalOverflow(page, 'surge-390');
    await page.screenshot({ path: path.join(shotDir, 'flow-05-updates.png'), fullPage: false });

    // 我的页
    await page.locator('#dock button[data-view="me"]').click();
    await expect(page.locator('#profile')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'profile-390');
    await page.screenshot({ path: path.join(shotDir, 'flow-06-me.png'), fullPage: false });

    expect(diag.pageErrors, 'page errors').toEqual([]);
    expect(diag.sameOriginFailures, 'same-origin HTTP >= 400').toEqual([]);
    expect(diag.unexpectedExternal, 'unexpected external requests in offline QA1').toEqual([]);
  });

  for (const vp of VIEWPORTS) {
    for (const colorScheme of ['light', 'dark']) {
      test(`多视口与深浅色：${vp.name} / ${colorScheme}`, async ({ browser, baseURL }) => {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          colorScheme,
        });
        const page = await context.newPage();
        try {
          const diag = await openDemo(page, baseURL, 'member');
          await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
          await expect(page.locator('#discover')).toBeVisible();
          await assertNoHorizontalOverflow(page, `${vp.name}-${colorScheme}`);
          await page.screenshot({
            path: path.join(shotDir, `viewport-${vp.name}-${colorScheme}.png`),
            fullPage: false,
          });
          expect(diag.pageErrors).toEqual([]);
          expect(diag.sameOriginFailures).toEqual([]);
          expect(diag.unexpectedExternal).toEqual([]);
        } finally {
          await context.close();
        }
      });
    }
  }

  test.describe('合成身份状态回归', () => {
    test.skip(isExternalTarget, '外部静态站点无 demo/server.mjs 身份切换端点');

    for (const mode of ['member', 'nonmember', 'expired', 'error']) {
      test(`演示模式：${mode}`, async ({ page, baseURL }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const diag = await openDemo(page, baseURL, mode);

        if (mode === 'expired') {
          await expect(page.locator('#session-expired')).toBeVisible();
          await page.screenshot({ path: path.join(shotDir, 'state-expired.png'), fullPage: false });
        } else {
          await expect(page.locator('#discover')).toBeVisible();
          if (mode === 'nonmember' || mode === 'error') {
            await page.screenshot({ path: path.join(shotDir, `state-${mode}.png`), fullPage: false });
          }
        }

        const unexpectedSameOrigin = diag.sameOriginFailures.filter((item) => {
          if (mode === 'expired' && item.url.endsWith('/me') && item.status === 401) return false;
          if (mode === 'error' && item.url.endsWith('/me') && item.status === 500) return false;
          return true;
        });

        expect(diag.pageErrors, `${mode} page errors`).toEqual([]);
        expect(unexpectedSameOrigin, `${mode} unexpected HTTP >= 400`).toEqual([]);
        expect(diag.unexpectedExternal, `${mode} external requests`).toEqual([]);
      });
    }
  });

  test('静态子路径 /miniapp/ 模拟（等价 GitHub Pages 无后端模式）', async ({ browser }) => {
    test.skip(isExternalTarget, '外部目标直接由 QA1_BASE_URL 验证');

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (reqUrl.pathname === '/miniapp') {
        res.writeHead(302, { Location: '/miniapp/' });
        res.end();
        return;
      }
      if (!reqUrl.pathname.startsWith('/miniapp/')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      let rel = decodeURIComponent(reqUrl.pathname.slice('/miniapp'.length));
      if (rel === '/' || rel.endsWith('/')) rel += 'index.html';
      const filePath = path.resolve(miniappDir, '.' + rel);
      if (filePath !== miniappDir && !filePath.startsWith(miniappDir + path.sep)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const data = fs.readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      let body = data;
      if (path.basename(filePath) === 'index.html') {
        body = Buffer.from(
          data.toString('utf8').replace(
            '<meta charset="UTF-8" />',
            '<meta charset="UTF-8" />\n  <script>window.__KOLAFLOW_REMOTE_FALLBACK__ = false;</script>',
          ),
          'utf8',
        );
      }
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(body);
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const origin = `http://127.0.0.1:${addr.port}`;
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    try {
      await blockExternalRequests(page, origin);
      const diag = attachDiagnostics(page, origin);
      await page.goto(`${origin}/miniapp/`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#dock', { state: 'visible' });
      await page.waitForTimeout(300);

      // 页面应正常渲染，不崩溃
      await expect(page.locator('#discover')).toBeVisible();
      await assertNoHorizontalOverflow(page, 'static-pages-subpath');
      await page.screenshot({ path: path.join(shotDir, 'static-pages-subpath.png'), fullPage: false });

      // 除无后端导致的 /me 404 外，所有静态资源（CSS/JS/SVG/JSON/PNG）必须全部 200
      const staticFailures = diag.sameOriginFailures.filter((item) => !item.url.endsWith('/me'));
      expect(diag.pageErrors, 'static subpath page errors').toEqual([]);
      expect(staticFailures, 'static asset failures under /miniapp/').toEqual([]);
      expect(diag.unexpectedExternal, 'unexpected external requests').toEqual([]);
    } finally {
      await context.close();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
