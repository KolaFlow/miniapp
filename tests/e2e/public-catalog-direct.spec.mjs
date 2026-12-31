// B2 公开目录统一适配器：真实 B1 快照浏览器直读（非 demo/QA 模式）、跨页更新、离线缓存与实测网络开销。
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import {
  PUBLIC_DIST_URL,
  loadB1FixtureFiles,
  createRawMock,
  pinManifestFiles,
  toBytes,
  sha256Hex,
} from '../helpers/public-catalog-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cleanIndexHtml = fs.readFileSync(path.resolve(here, '../../miniapp/index.html'), 'utf8');

// 从 B1 fixture 派生测试锚点：一个授权目标及其 legacy zhiaon 别名、held、revoked。
const b1Auth = JSON.parse(loadB1FixtureFiles().get('authorization.json').toString('utf8'));
const b1Legacy = JSON.parse(loadB1FixtureFiles().get('legacy-id-aliases.json').toString('utf8')).aliases;
const b1Bundle = JSON.parse(loadB1FixtureFiles().get('catalog-bundle.json').toString('utf8'));
const b1TargetId = Object.keys(b1Auth.ids)[0];
const b1LegacyAlias = Object.entries(b1Legacy).find(([, target]) => target === b1TargetId)?.[0] || null;
const b1TargetRow = (() => {
  for (const s of b1Bundle.shards) {
    for (const r of s.rows) {
      const i = s.fields.indexOf('id');
      if (r[i] === b1TargetId) return Object.fromEntries(s.fields.map((f, j) => [f, r[j]]));
    }
  }
  return null;
})();

async function setupPublicBrowser(page, baseURL, rawMock, { compress = false } = {}) {
  test.skip(Boolean(process.env.QA1_BASE_URL), '仅在本地拦截固定 Raw 源测试公开直读');
  const origin = new URL(baseURL).origin;
  const backendCatalogRequests = [];
  const originCatalogRequests = [];

  await page.route('https://raw.githubusercontent.com/**', rawMock.handleRoute({ compress }));

  await page.route((url) => url.origin === origin && url.pathname.startsWith('/catalog/'), async (route) => {
    const u = new URL(route.request().url());
    backendCatalogRequests.push(u.pathname + u.search);
    await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"backend_forbidden"}' });
  });

  await page.route((url) => url.origin === origin && url.pathname === '/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ uid: '123456', whitelisted: true, member: { group: true, channel: true, bot: true } }),
    });
  });

  // 直接提供生产构建 index.html（不经 demo/server.mjs 注入 __KOLAFLOW_LOCAL_DEMO__），确保是非 demo 公开浏览模式。
  await page.route((url) => url.origin === origin && url.pathname === '/', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: cleanIndexHtml });
  });

  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.origin === origin && u.pathname.startsWith('/catalog/')) originCatalogRequests.push(u.pathname + u.search);
  });

  return { backendCatalogRequests, originCatalogRequests };
}

test.describe('B2 公开目录统一直读（真实 B1 快照，非 demo/QA）', () => {
  test('列表/搜索/详情/别名/held/revoked/更新页全部直读 Raw，0 后端 /catalog/*', async ({ page, baseURL }) => {
    const raw = createRawMock(loadB1FixtureFiles(), { etag: '"b1-pw-1"' });
    const { backendCatalogRequests, originCatalogRequests } = await setupPublicBrowser(page, baseURL, raw);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(baseURL + '/?view=external');
    await expect.poll(() => page.evaluate(() => window.KolaPublicCatalogMode)).toBe(true);
    await page.waitForFunction(() => window.__tideHost?.externalState().loaded && window.KolaCatalogFeed?.version?.manifestDigest);

    const check = await page.evaluate(({ targetId, legacyAlias, heldId, revokedId }) => {
      const byId = (id) => window.__tideHost.externalById(id);
      const target = byId(targetId);
      return {
        targetFound: Boolean(target),
        targetName: target?.name || '',
        legacyMatches: legacyAlias ? byId(legacyAlias)?.id === targetId : true,
        heldVisible: Boolean(heldId && byId(heldId)),
        revokedVisible: Boolean(revokedId && byId(revokedId)),
        state: window.__tideHost.externalState(),
        lastCheckedAt: window.KolaCatalogFeed?.files?.['status.json']?.catalog?.lastCheckedAt,
        eventsCount: window.KolaFlowHomeFeed?.getState()?.events?.length || 0,
      };
    }, {
      targetId: b1TargetId,
      legacyAlias: b1LegacyAlias,
      heldId: b1Auth.heldModuleIds[0],
      revokedId: b1Auth.revokedModuleIds[0],
    });

    expect(check.targetFound).toBe(true);
    expect(check.targetName).toBe(b1TargetRow.name);
    expect(check.legacyMatches).toBe(true);
    expect(check.heldVisible).toBe(false);
    expect(check.revokedVisible).toBe(false);
    expect(check.state.stale).toBe(false);
    expect(check.lastCheckedAt).toBeTruthy();
    expect(check.eventsCount).toBeGreaterThan(0);

    // explore 视图搜索框过滤已验证外部快照并命中目标模块。
    await page.locator('#explore-search').fill(b1TargetRow.name);
    await expect.poll(() => page.locator('#explore-results').textContent()).toContain(b1TargetRow.name);
    // 详情读取：通过宿主 externalById 打开目标详情入口或校验详情数据字段完整。
    const detailFields = await page.evaluate((id) => {
      const item = window.__tideHost.externalById(id);
      return item ? { id: item.id, name: item.name, rawUrl: item.rawUrl } : null;
    }, b1TargetId);
    expect(detailFields?.rawUrl).toBeTruthy();
    expect(detailFields?.name).toBe(b1TargetRow.name);

    // 切换 Surge 更新页：读取已验证 meta bundle 的 status/changelog。
    await page.locator('#explore-search').blur();
    await page.locator('[data-view="surge"]').click({ force: true });
    await expect(page.locator('#catalog-updates-panel')).toBeVisible();
    await expect(page.locator('#catalog-updates-panel')).not.toContainText('加载失败');

    expect(backendCatalogRequests).toEqual([]);
    expect(originCatalogRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('跨页更新：新 changelog/status 随 manifest 校验后的 meta bundle 原子到达更新页，不回退未校验静态 JSON', async ({ page, baseURL }) => {
    const files = loadB1FixtureFiles();
    const markerA = 'B2跨页更新标记AlphaV1';
    const markerB = 'B2跨页更新标记BetaV2';
    const mb = JSON.parse(files.get('catalog-meta-bundle.json').toString('utf8'));
    const templateEvent = { ...mb.files['changelog.json'].events[0] };
    const makeMetaBundle = (marker, ts, snapshotVersion) => {
      const ev = { ...templateEvent, name: marker, commitMessage: marker, changeSummary: marker, commitDate: ts, detectedAt: ts, id: 'b2-cross-page-marker' };
      return {
        v: 1,
        files: {
          ...mb.files,
          'status.json': { ...mb.files['status.json'], catalog: { ...mb.files['status.json'].catalog, lastCheckedAt: ts, snapshotVersion } },
          'changelog.json': { ...mb.files['changelog.json'], generatedAt: ts, events: [ev, ...mb.files['changelog.json'].events.slice(0, 5)] },
        },
      };
    };
    files.set('catalog-meta-bundle.json', toBytes(makeMetaBundle(markerA, '2026-12-31T08:00:00Z', 'snap-pw-a')));
    const idxA = JSON.parse(files.get('catalog-index.json').toString('utf8'));
    idxA.metaBundleSha256 = sha256Hex(files.get('catalog-meta-bundle.json'));
    files.set('catalog-index.json', toBytes(idxA));
    pinManifestFiles(files, { snapshotVersion: 'snap-pw-a' });

    const raw = createRawMock(files, { etag: '"pw-snap-a"' });
    const { backendCatalogRequests } = await setupPublicBrowser(page, baseURL, raw);
    await page.goto(baseURL + '/?view=external');
    await page.waitForFunction(() => window.KolaCatalogFeed?.files?.['changelog.json']);
    await page.locator('[data-view="surge"]').click({ force: true });
    await expect(page.locator('#catalog-updates-panel')).toContainText(markerA);

    // 原子发布代次 B：更新 raw.files（mock 实际服务的 Map）内的 meta bundle，并重新固定 manifest + 指针。
    raw.files.set('catalog-meta-bundle.json', toBytes(makeMetaBundle(markerB, '2026-12-31T09:00:00Z', 'snap-pw-b')));
    const idxB = JSON.parse(raw.files.get('catalog-index.json').toString('utf8'));
    idxB.metaBundleSha256 = sha256Hex(raw.files.get('catalog-meta-bundle.json'));
    idxB.snapshotVersion = 'snap-pw-b';
    raw.files.set('catalog-index.json', toBytes(idxB));
    pinManifestFiles(raw.files, { snapshotVersion: 'snap-pw-b' });
    raw.state.etag = '"pw-snap-b"';

    await page.evaluate(() => window.KolaCatalogProbe.run());
    await expect(page.locator('#catalog-updates-panel')).toContainText(markerB);
    await expect(page.locator('#catalog-updates-panel')).not.toContainText(markerA);
    expect(backendCatalogRequests).toEqual([]);
    // 绝不请求未经 manifest 单独校验的 Raw dist/status.json 或 dist/changelog.json。
    expect(raw.state.requests.some((r) => r.fileName === 'status.json' || r.fileName === 'changelog.json')).toBe(false);
  });

  test('公开缓存隔离：写入 kolaflow-public-catalog/public:catalog:v1，离线重载使用标 stale 的已验证缓存；首次离线无缓存明确报错', async ({ page, context, baseURL }) => {
    const raw = createRawMock(loadB1FixtureFiles(), { etag: '"b1-cache-1"' });
    const { backendCatalogRequests } = await setupPublicBrowser(page, baseURL, raw);
    await page.goto(baseURL + '/?view=external');
    await page.evaluate(() => localStorage.setItem('ext:catalog:v4', 'sentinel-do-not-touch'));
    await page.waitForFunction(() => window.__tideHost?.externalState().loaded && window.KolaCatalogFeed?.version?.manifestDigest);

    const cacheInfo = await page.evaluate(async () => {
      const rec = await new Promise((resolve, reject) => {
        const open = indexedDB.open('kolaflow-public-catalog');
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('kv', 'readonly');
          const req = tx.objectStore('kv').get('public:catalog:v1');
          req.onsuccess = () => { const v = req.result; db.close(); resolve(v); };
          req.onerror = () => { db.close(); reject(req.error); };
        };
        open.onerror = () => reject(open.error);
      });
      const dbs = await indexedDB.databases();
      return {
        digest: rec?.manifestDigest,
        version: rec?.version?.manifestDigest,
        itemCount: rec?.d?.length,
        dbNames: dbs.map((d) => d.name),
        legacyLs: localStorage.getItem('ext:catalog:v4'),
      };
    });
    expect(cacheInfo.digest).toBeTruthy();
    expect(cacheInfo.digest).toBe(cacheInfo.version);
    expect(cacheInfo.itemCount).toBe(1715);
    expect(cacheInfo.dbNames).not.toContain('kolaflow-catalog-cache');
    expect(cacheInfo.legacyLs).toBe('sentinel-do-not-touch');

    // 离线重载同一 context：IndexedDB 已验证缓存兜底并标 stale。
    raw.state.offline = true;
    await page.reload();
    await page.waitForFunction(() => window.__tideHost?.externalState().loaded && window.KolaCatalogFeed?.stale === true);
    const offlineState = await page.evaluate(() => ({
      stale: window.__tideHost.externalState().stale,
      events: window.KolaFlowHomeFeed.getState().events.length,
      feedStale: window.KolaCatalogFeed.stale,
    }));
    expect(offlineState.stale).toBe(true);
    expect(offlineState.feedStale).toBe(true);
    expect(offlineState.events).toBeGreaterThan(0);
    expect(backendCatalogRequests).toEqual([]);

    // 全新 context 首次离线且无缓存：明确错误态，不回退后端。
    const freshCtx = await context.browser().newContext({ serviceWorkers: 'block' });
    const freshPage = await freshCtx.newPage();
    const freshRaw = createRawMock(loadB1FixtureFiles());
    freshRaw.state.offline = true;
    const freshBackend = [];
    freshPage.on('request', (req) => {
      const u = new URL(req.url());
      if (u.origin === new URL(baseURL).origin && u.pathname.startsWith('/catalog/')) freshBackend.push(u.pathname);
    });
    await setupPublicBrowser(freshPage, baseURL, freshRaw);
    await freshPage.goto(baseURL + '/?view=external');
    await expect(freshPage.locator('#ext-list')).toContainText('公开目录加载失败，请检查网络后重试');
    await expect(freshPage.locator('#ext-list [data-ext-retry]')).toHaveCount(1);
    expect(freshBackend).toEqual([]);
    await freshCtx.close();
  });

  test('实测：真实 B1 快照冷启动请求数/传输字节/耗时与版本探测（200 指针 / 304）开销，硬断言后端 /catalog/* === 0', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const raw = createRawMock(loadB1FixtureFiles(), { etag: '"b1-measure-v1"' });
    // Playwright fulfill 不经网络栈解压，因此直接传输未压缩字节并用 CDP encodedDataLength 计量，另附 gzip 估算对照。
    const { backendCatalogRequests } = await setupPublicBrowser(page, baseURL, raw, { compress: false });
    const pointerStatuses = [];
    page.on('response', (r) => {
      if (r.url().startsWith(PUBLIC_DIST_URL + 'public-release.json')) pointerStatuses.push(r.status());
    });

    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const urlsById = new Map();
    let encodedBytesTotal = 0;
    let encodedBytesRaw = 0;
    const rawBodyBytes = { sum: 0 };
    let uncompressed200Bytes = 0;
    cdp.on('Network.responseReceived', (ev) => {
      urlsById.set(ev.requestId, { url: ev.response.url, encoded: 0, status: ev.response.status });
    });
    cdp.on('Network.loadingFinished', (ev) => {
      const info = urlsById.get(ev.requestId);
      if (!info) return;
      encodedBytesTotal += ev.encodedDataLength || 0;
      if (info.url.startsWith(PUBLIC_DIST_URL)) {
        encodedBytesRaw += ev.encodedDataLength || 0;
        info.encoded = ev.encodedDataLength || 0;
      }
    });

    const t0 = Date.now();
    await page.goto(baseURL + '/?view=external', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__tideHost?.externalState().loaded && window.KolaCatalogFeed?.version?.manifestDigest);
    const coldWallMs = Date.now() - t0;
    const coldPerfNowMs = Math.round(await page.evaluate(() => performance.now()));

    // 记录冷启动 Raw GET 请求的文件字节总和（含指针复查重复请求）与去重文件字节。
    const coldRequestsSnapshot = raw.state.requests.filter((r) => r.method === 'GET').map((r) => ({ fileName: r.fileName, status: r.status }));
    const coldUniqueFiles = [...new Set(coldRequestsSnapshot.map((r) => r.fileName))];
    let allGetBodyBytes = 0;
    for (const r of coldRequestsSnapshot) {
      const b = raw.files.get(r.fileName);
      if (b) allGetBodyBytes += b.byteLength;
    }
    for (const f of coldUniqueFiles) {
      const b = raw.files.get(f);
      if (b) uncompressed200Bytes += b.byteLength;
    }
    void rawBodyBytes;

    // 初始 loadExternal 不写 probe ETag，因此第 1 次 probe 是 200 轻量指针，第 2 次带 ETag 命中 304。
    const bytesAfterCold = encodedBytesRaw;
    const tProbe200 = Date.now();
    await page.evaluate(() => window.KolaCatalogProbe.run());
    const probe200Ms = Date.now() - tProbe200;
    const probe200Encoded = encodedBytesRaw - bytesAfterCold;
    const etagState = await page.evaluate(() => window.KolaCatalogProbe.state());
    expect(etagState.etag).toBeTruthy();
    expect(etagState.etag).toBe('"b1-measure-v1"');

    const bytesBefore304 = encodedBytesRaw;
    const rawCountBefore304 = raw.state.requests.length;
    const ptrCountBefore304 = raw.state.requests.filter((r) => r.fileName === 'public-release.json').length;
    const t304 = Date.now();
    await page.evaluate(() => window.KolaCatalogProbe.run());
    const probe304Ms = Date.now() - t304;
    const probe304Encoded = encodedBytesRaw - bytesBefore304;
    const newRequestsDuring304 = raw.state.requests.slice(rawCountBefore304);
    const newPtrDuring304 = raw.state.requests.filter((r) => r.fileName === 'public-release.json').length - ptrCountBefore304;

    const metrics = {
      snapshotVersion: etagState.version.snapshotVersion,
      manifestDigest: etagState.version.manifestDigest,
      coldWallMs,
      coldPerfNowMs,
      coldRawGetRequests: coldRequestsSnapshot.length,
      coldRawUniqueFiles: coldUniqueFiles.length,
      coldUniqueFilesBodyBytes: uncompressed200Bytes,
      coldAllGetBodyBytes: allGetBodyBytes,
      coldRawEncodedBodyBytesCdp: encodedBytesRaw,
      coldAllEncodedBodyBytesCdp: encodedBytesTotal,
      coldOptionsPreflightCount: raw.state.optionsRequests.length,
      probe200Ms,
      probe200EncodedBodyBytesCdp: probe200Encoded,
      probe304Ms,
      probe304EncodedBodyBytesCdp: probe304Encoded,
      probe304PointerRequests: newPtrDuring304,
      probePointerStatuses: pointerStatuses,
      probe304OnlyPointerRequested: newPtrDuring304 === 1 && newRequestsDuring304.length === 1,
      backendCatalogRequestCount: backendCatalogRequests.length,
      gzipEquivalentBodyBytes: coldUniqueFiles.reduce((sum, f) => sum + (raw.files.get(f) ? zlib.gzipSync(raw.files.get(f)).byteLength : 0), 0),
      basis: 'uncompressed body bytes via Chromium CDP Network.loadingFinished encodedDataLength (Playwright fulfill)',
    };
    // 复核 304 最后一次请求确实命中 public-release.json 且响应为 304（probe state etag 保持）。
    const lastRawGet = raw.state.requests[raw.state.requests.length - 1];
    expect(lastRawGet.fileName).toBe('public-release.json');
    expect(lastRawGet.headers['if-none-match']).toBe('"b1-measure-v1"');
    expect(lastRawGet.status).toBe(304);
    expect(metrics.probe304EncodedBodyBytesCdp).toBeLessThan(1024);
    expect(pointerStatuses[pointerStatuses.length - 1]).toBe(304);
    expect(pointerStatuses[pointerStatuses.length - 2]).toBe(200);
    expect(newRequestsDuring304.length).toBe(1);
    expect(backendCatalogRequests).toEqual([]);

    process.stdout.write('\nB2_PUBLIC_MEASUREMENT ' + JSON.stringify(metrics, null, 2) + '\n');
    await context.close();
  });
});
