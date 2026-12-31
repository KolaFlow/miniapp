import { pinManifestFiles, sha256Hex, toBytes } from '../helpers/public-catalog-fixture.mjs';
import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

const DIST_BASE = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/';
const CONFIG_RAW_URL = 'https://raw.githubusercontent.com/example/modules/main/demo.sgmodule';
const CONFIG_TEXT = '[General]\nhttp-backend = true\n\n[Rule]\nDOMAIN-SUFFIX,example.com,REJECT\n';

function buildShard(sourceId, file, items, part) {
  const fields = [
    'id', 'sourceId', 'sourceName', 'name', 'description', 'author', 'categoryId',
    'rawUrl', 'version', 'updatedAt', 'status', 'reviewStatus', 'tags',
  ];
  const rows = items.map(item => [
    item.id,
    sourceId,
    sourceId,
    item.name,
    item.description || '公开目录测试模块',
    'tester',
    item.categoryId || 'adblock',
    item.rawUrl || CONFIG_RAW_URL,
    '1.0.0',
    '2026-12-20',
    'active',
    'approved',
    [],
  ]);
  const shard = { v: 1, sourceId, ...(part ? { part } : {}), fields, rows };
  const buf = toBytes(shard);
  const meta = { sourceId, file, sourceType: 'third_party', count: items.length, sha256: sha256Hex(buf), bytes: buf.byteLength, ...(part ? { part } : {}) };
  return { shard, buf, meta };
}

function buildPinnedPublicFixture() {
  const s1 = buildShard('alpha-src', 'catalog-alpha-src-p1.json', [
    { id: 'alpha-src:clean-home', name: '公开测试去广告', description: '来自公开分片的真实格式条目' },
  ], 1);
  const s2 = buildShard('beta-src', 'catalog-beta-src.json', [
    { id: 'beta-src:clean-privacy', name: '隐私净化测试', categoryId: 'privacy' },
  ], null);
  const bundleBuf = toBytes({ v: 1, shards: [s1.shard, s2.shard] });
  const metaFiles = {
    'status.json': { catalog: { lastCheckedAt: '2026-12-28T00:00:00Z' } },
    'changelog.json': { events: [] },
    'authors.json': { authors: {} },
    'module-notes.json': { notes: {} },
    'dead-links.json': { deadUrls: [] },
  };
  const metaBuf = toBytes({ v: 1, files: metaFiles });
  const indexDoc = {
    schemaVersion: 1,
    snapshotVersion: '2026-12-28T00-00-00Z',
    generatedAt: '2026-12-28T00:00:00Z',
    taxonomyVersion: 'v1',
    taxonomySha256: 'a'.repeat(64),
    categories: [{ id: 'adblock', label: '广告拦截' }, { id: 'privacy', label: '隐私保护' }],
    sourceTypes: ['third_party'],
    bundleSha256: sha256Hex(bundleBuf),
    metaBundleSha256: sha256Hex(metaBuf),
    shards: [s1.meta, s2.meta],
    summary: { totalModules: 2, totalSources: 2, unmappedCount: 0, excludedByReview: 0, fallbackSources: [] },
  };
  const files = new Map([
    [s1.meta.file, s1.buf],
    [s2.meta.file, s2.buf],
    ['catalog-bundle.json', bundleBuf],
    ['catalog-meta-bundle.json', metaBuf],
    ['catalog-index.json', toBytes(indexDoc)],
    ['authorization.json', toBytes({
      ids: { 'alpha-src:clean-home': CONFIG_RAW_URL, 'beta-src:clean-privacy': CONFIG_RAW_URL },
      heldModuleIds: [],
      revokedModuleIds: [],
    })],
    ['aliases.json', toBytes({ schemaVersion: 1, aliases: {} })],
    ['legacy-id-aliases.json', toBytes({ schemaVersion: 1, aliases: {} })],
  ]);
  return pinManifestFiles(files, { snapshotVersion: indexDoc.snapshotVersion });
}

async function setupPublicCatalog(page, { tamperBundle = false } = {}) {
  const files = buildPinnedPublicFixture();
  const originalBundle = Buffer.from(files.get('catalog-bundle.json'));
  if (tamperBundle) {
    // 1 字节篡改：与 producer-manifest 中的 sha256 不匹配。
    const bad = Buffer.from(originalBundle);
    bad[bad.length - 3] ^= 0x01;
    files.set('catalog-bundle.json', bad);
  }

  const originRequests = [];
  const backendCatalogRequests = [];
  const publicRequests = [];
  page.on('request', req => {
    const u = new URL(req.url());
    if (u.origin === 'http://127.0.0.1:4173') {
      if (u.pathname === '/me' || /^\/catalog\//.test(u.pathname)) {
        originRequests.push(u.pathname + u.search);
      }
      if (/^\/catalog\//.test(u.pathname)) backendCatalogRequests.push(u.pathname + u.search);
    }
  });

  await page.route('https://raw.githubusercontent.com/**', async route => {
    const url = route.request().url();
    publicRequests.push(url);
    if (url === CONFIG_RAW_URL) {
      return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: CONFIG_TEXT });
    }
    const u = new URL(url);
    const name = u.pathname.slice(u.pathname.lastIndexOf('/') + 1);
    if (url.startsWith(DIST_BASE) && files.has(name)) {
      return route.fulfill({
        status: 200,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'ETag',
          'Content-Type': 'application/json',
        },
        body: files.get(name),
      });
    }
    return route.fulfill({
      status: 404,
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: '{"error":"not_found"}',
    });
  });

  await page.addInitScript(() => {
    window.__KOLAFLOW_PUBLIC_CATALOG_DEMO__ = true;
    window.__copiedMiniappLinks = [];
    if (navigator.clipboard?.writeText) {
      const original = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.writeText = (text) => {
        window.__copiedMiniappLinks.push(String(text));
        return original(text).catch(() => {});
      };
    }
  });

  return { originRequests, backendCatalogRequests, publicRequests };
}

test.describe('Pages 公开目录预览', () => {
  test('展示公开分片外部目录，不请求内部身份/目录接口，详情提供 TG 深链', async ({ page }) => {
    const { originRequests, backendCatalogRequests, publicRequests } = await setupPublicCatalog(page);
    await page.goto('/?view=explore');

    await expect(page.locator('#public-demo-banner')).toBeVisible();
    await expect(page.getByRole('button', { name: '查看 公开测试去广告 详情' })).toBeVisible();
    await expect(page.getByRole('button', { name: '查看 隐私净化测试 详情' })).toBeVisible();
    const allModules = page.getByRole('region', { name: '全部模块' });
    await expect(allModules).not.toContainText('示例代理');
    await expect(allModules).not.toContainText('示例去广告');

    // 搜索定位到目标外部模块并打开详情。
    await page.getByRole('searchbox', { name: '搜索模块、作者或功能' }).fill('公开测试去广告');
    await expect(page.getByRole('button', { name: '查看 隐私净化测试 详情' })).toHaveCount(0);
    await page.getByRole('button', { name: '查看 公开测试去广告 详情' }).click();

    await expect(page.locator('#ext-detail')).toBeVisible();
    await expect(page.locator('#ext-detail-title')).toContainText('公开测试去广告');
    await expect(page.locator('#ext-config-text')).toContainText('DOMAIN-SUFFIX,example.com,REJECT');
    const installBtn = page.locator('#ext-install-confirm');
    await expect(installBtn).toBeEnabled();
    await expect(installBtn).toContainText('在 Telegram 小程序中打开');
    // The popup's initial navigation belongs to the browser context, not the opener.
    await page.context().route('https://t.me/**', route =>
      route.fulfill({ contentType: 'text/html', body: '<title>Telegram deep link</title>' }),
    );
    const [popup] = await Promise.all([
      page.context().waitForEvent('page'),
      installBtn.click(),
    ]);
    await expect(popup).toHaveURL(/^https:\/\/t\.me\/kolaflow_bot\?startapp=ext_[A-Za-z0-9_-]+$/);
    expect(popup.url().length).toBeLessThanOrEqual('https://t.me/kolaflow_bot?startapp='.length + 64);
    const deepLinkUrl = popup.url();
    await popup.close();

    const shareMiniappBtn = page.locator('[data-ext-share-miniapp]');
    await expect(shareMiniappBtn).toBeVisible();
    await shareMiniappBtn.click();
    await expect.poll(() => page.evaluate(() => window.__copiedMiniappLinks)).toEqual([deepLinkUrl]);
    await expect(page.locator('[data-ext-detail-copy]')).toHaveAttribute('aria-label', '复制 Surge 安装链接');

    expect(publicRequests.some(u => u.includes('catalog-bundle.json'))).toBe(true);
    expect(publicRequests.some(u => u.includes('producer-manifest.json'))).toBe(true);
    expect(publicRequests.some(u => u.includes('catalog-meta-bundle.json'))).toBe(true);
    expect(originRequests).toEqual([]);
    expect(backendCatalogRequests).toEqual([]);
  });

  test('bundle 1 字节篡改摘要不匹配时不渲染被篡改条目且不回退后端', async ({ page }) => {
    const { originRequests, backendCatalogRequests } = await setupPublicCatalog(page, { tamperBundle: true });
    await page.goto('/?view=external');
    await expect(page.locator('#public-demo-banner')).toBeVisible();
    await expect(page.locator('#ext-list')).toContainText('公开目录加载失败');
    await expect(page.locator('#ext-list')).not.toContainText('公开测试去广告');
    expect(originRequests).toEqual([]);
    expect(backendCatalogRequests).toEqual([]);
  });
});
