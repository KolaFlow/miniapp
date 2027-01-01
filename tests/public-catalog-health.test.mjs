// B2 公开模式独立健康通道：固定 Raw URL、ETag/304、大小/结构/版本/单调性校验与降级恢复测试。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  buildSyntheticB1Files,
  createRawMock,
} from './helpers/public-catalog-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const HEALTH_URL = 'https://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/health.json';
const HEALTH_PATH = '/KolaFlow/catalog/data/catalog/health.json';
const BIZ_LAST_CHECKED = '2026-12-30T00:00:00Z';

function loadSandbox() {
  const sandbox = {
    console,
    crypto: webcrypto,
    Response,
    Headers,
    Request,
    AbortController,
    DOMException,
    TextDecoder,
    TextEncoder,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    fetch: async () => { throw new Error('unexpected global fetch'); },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'miniapp/catalog-core.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'miniapp/public-catalog-adapter.js'), 'utf8'), sandbox);
  return sandbox;
}

const sharedSandbox = loadSandbox();
const KolaPublicCatalog = sharedSandbox.KolaPublicCatalog;
const core = sharedSandbox.KolaCatalog;

const jsonRes = (body, status = 200, headers = {}) => new Response(
  typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json', ...headers } },
);

function sampleHealth(snap = 'snap-syn-1', overrides = {}) {
  return {
    schemaVersion: 1,
    status: {
      catalog: { snapshotVersion: snap, lastCheckedAt: '2026-12-31T06:00:00Z', lastSuccessAt: '2026-12-31T06:00:00Z' },
      linkCheck: { lastSuccessAt: '2026-12-31T05:00:00Z', probed: 10, ok: 9, dead: 1, unknown: 0, note: 'ok' },
      ruleset: { lastSuccessAt: '2026-12-31T04:00:00Z', okCount: 4, totalRulesets: 4, totalSources: 2 },
      unexpectedCatalogField: 'drop',
      ...(overrides.status || {}),
    },
    sourceHealth: { 'src-a': { token: 'must-not-leak' } },
    unknownTop: 12345,
    deadUrls: ['https://example.com/dead-a.js'],
    ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== 'status')),
  };
}

function setup({ healthDoc = sampleHealth(), etag = '"h-1"', healthTimeoutMs = 200, customHealthHandler = null } = {}) {
  const files = buildSyntheticB1Files();
  const raw = createRawMock(files);
  const state = {
    healthDoc,
    healthRawBody: null, // string | Buffer 直接覆盖响应体
    healthStatus: 200, // 200 | 304 | 'etag-304' | 数字错误码
    healthEtag: etag,
    healthHeaders: {},
    healthError: null, // (init, callNo) => Error | undefined
    healthCalls: [],
    allCalls: [],
  };
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url));
    state.allCalls.push({ url: String(url), pathname: u.pathname, origin: u.origin, init });
    if (u.origin === 'https://raw.githubusercontent.com' && u.pathname === HEALTH_PATH) {
      if (customHealthHandler) return customHealthHandler(url, init, state);
      const callNo = state.healthCalls.length + 1;
      const headers = new Headers(init.headers || {});
      state.healthCalls.push({ url: String(url), init, headers, callNo });
      if (state.healthError) {
        const err = state.healthError(init, callNo);
        if (err) throw err;
      }
      if (state.healthStatus === 304 || (state.healthStatus === 'etag-304' && headers.get('if-none-match') === state.healthEtag)) {
        return new Response(null, { status: 304, headers: { ETag: state.healthEtag } });
      }
      const body = state.healthRawBody !== null
        ? state.healthRawBody
        : (typeof state.healthDoc === 'string' ? state.healthDoc : JSON.stringify(state.healthDoc));
      const httpStatus = state.healthStatus === 'etag-304' ? 200 : state.healthStatus;
      return jsonRes(body, httpStatus, { ETag: state.healthEtag, ...state.healthHeaders });
    }
    return raw.fetchImpl(url, init);
  };
  const adapter = KolaPublicCatalog.createPublicCatalogAdapter({
    fetchImpl, crypto: webcrypto, catalogCore: core,
    cacheStore: KolaPublicCatalog.createMemoryCacheStore(), healthTimeoutMs,
  });
  return { adapter, raw, state, files };
}

async function loadBusiness(s) {
  const result = await s.adapter.load();
  return { result, feed: { version: result.version, files: result.meta } };
}

test('1. 固定健康 URL 与无凭据请求参数：零后端 /catalog/*、零 api.github.com、零 Authorization/Cookie', async () => {
  const s = setup();
  const { feed } = await loadBusiness(s);
  s.state.allCalls.length = 0;
  s.raw.state.requests.length = 0;
  const resp = await s.adapter.fetchHealth({ feed });
  assert.equal(resp.status, 200);
  assert.equal(s.state.healthCalls.length, 1);
  const call = s.state.healthCalls[0];
  assert.equal(call.url, HEALTH_URL);
  assert.equal(KolaPublicCatalog.PUBLIC_CATALOG_HEALTH_URL, HEALTH_URL);
  assert.equal(call.init.credentials, 'omit');
  assert.equal(call.init.mode, 'cors');
  assert.equal(call.init.redirect, 'error');
  assert.equal(call.init.cache, 'no-cache');
  assert.ok(call.init.signal, '带超时 AbortSignal');
  assert.equal(call.headers.get('authorization'), null);
  assert.equal(call.headers.get('cookie'), null);
  assert.equal(s.raw.state.requests.length, 0, '健康检查不拉取任何 dist 文件');
  assert.ok(s.state.allCalls.every(c => c.url === HEALTH_URL && !c.url.includes('api.github.com')));
});

test('1b. 无业务快照时返回 null 且不发请求', async () => {
  const s = setup();
  const resp = await s.adapter.fetchHealth({ feed: null });
  assert.equal(resp, null);
  assert.equal(s.state.healthCalls.length, 0);
});

test('2. 健康合并快乐路径：白名单字段、lastCheckedAt 钳制、不修改业务 meta/授权', async () => {
  const s = setup();
  const { result, feed } = await loadBusiness(s);
  const beforeMetaJson = JSON.stringify(result.meta);
  const bizLastChecked = result.meta['status.json'].catalog.lastCheckedAt;
  assert.equal(bizLastChecked, BIZ_LAST_CHECKED);

  // 健康 lastCheckedAt 早于业务值 -> 输出钳制到业务值。
  s.state.healthDoc = sampleHealth('snap-syn-1');
  s.state.healthDoc.status.catalog.lastCheckedAt = '2026-12-29T00:00:00Z';
  const body = await (await s.adapter.fetchHealth({ feed })).json();
  assert.equal(body.schemaVersion, 1);
  assert.equal(body.status.catalog.lastCheckedAt, bizLastChecked);
  assert.equal(body.status.catalog.snapshotVersion, 'snap-syn-1');
  assert.equal(body.status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');
  assert.equal(body.status.linkCheck.probed, 10);
  assert.equal(body.status.ruleset.lastSuccessAt, '2026-12-31T04:00:00Z');
  assert.deepEqual(body.deadUrls, ['https://example.com/dead-a.js']);
  assert.equal(body.sourceHealth, undefined);
  assert.equal(body.unknownTop, undefined);
  assert.equal(body.status.unexpectedCatalogField, undefined);
  assert.equal(body.authorization, undefined);
  assert.equal(JSON.stringify(result.meta), beforeMetaJson, '业务 meta 对象未被修改');

  // 更晚的健康 lastCheckedAt 原样透传。
  s.state.healthDoc.status.catalog.lastCheckedAt = '2026-12-31T07:00:00Z';
  const body2 = await (await s.adapter.fetchHealth({ feed })).json();
  assert.equal(body2.status.catalog.lastCheckedAt, '2026-12-31T07:00:00Z');
});

test('3. ETag/If-None-Match 与 304：返回缓存正文且不重新拉取目录文件；无缓存 304 去 ETag 重试一次', async () => {
  const s = setup({ etag: '"h-tag-1"' });
  s.state.healthStatus = 'etag-304';
  const { feed } = await loadBusiness(s);
  const first = await (await s.adapter.fetchHealth({ feed })).json();
  const distRequestsBefore = s.raw.state.requests.length;

  const secondResp = await s.adapter.fetchHealth({ feed });
  assert.equal(secondResp.status, 200);
  assert.deepEqual(await secondResp.json(), first);
  assert.equal(s.state.healthCalls.length, 2);
  assert.equal(s.state.healthCalls[1].headers.get('if-none-match'), '"h-tag-1"');
  assert.equal(s.raw.state.requests.length, distRequestsBefore, '304 不触发任何 dist 文件或指针请求');

  // 从未有缓存时服务端始终 304：去掉 If-None-Match 重试一次仍 304 -> 回退业务 status.json，不抛错。
  const always304Seen = [];
  const s4 = setup({
    customHealthHandler: (url, init) => {
      always304Seen.push(new Headers(init.headers || {}).get('if-none-match'));
      return new Response(null, { status: 304 });
    },
  });
  const { feed: feed4 } = await loadBusiness(s4);
  const r4 = await s4.adapter.fetchHealth({ feed: feed4 });
  assert.equal(r4.status, 200);
  const b4 = await r4.json();
  assert.equal(b4.status.catalog.lastCheckedAt, BIZ_LAST_CHECKED);
  assert.equal(always304Seen.length, 2, '304 无缓存仅重试一次');
  assert.deepEqual(always304Seen, [null, null]);

  // ETag 更新：服务端换发新 ETag 与正文后返回 200，下一次带新 ETag。
  const s5 = setup();
  const { feed: feed5 } = await loadBusiness(s5);
  await s5.adapter.fetchHealth({ feed: feed5 });
  s5.state.healthEtag = '"h-2"';
  s5.state.healthDoc = sampleHealth('snap-syn-1', { status: { linkCheck: { lastSuccessAt: '2026-12-31T05:30:00Z' } } });
  await s5.adapter.fetchHealth({ feed: feed5 });
  assert.equal(s5.state.healthCalls[1].headers.get('if-none-match'), '"h-1"');
  assert.equal(s5.state.healthCalls.length, 2);
  assert.equal((await (await s5.adapter.fetchHealth({ feed: feed5 })).json()).status.linkCheck.lastSuccessAt, '2026-12-31T05:30:00Z');
  assert.equal(s5.state.healthCalls[2].headers.get('if-none-match'), '"h-2"');
});

test('4. 离线/超时/503：有缓存回退 last good，无缓存回退业务 status.json；健康持续失败不阻断业务快照加载', async () => {
  const s = setup();
  const { feed } = await loadBusiness(s);
  // 无缓存时健康离线：业务 status.json 回退。
  s.state.healthError = () => new TypeError('network offline');
  const fb1 = await (await s.adapter.fetchHealth({ feed })).json();
  assert.equal(fb1.status.catalog.lastCheckedAt, BIZ_LAST_CHECKED);
  assert.equal(fb1.status.linkCheck, undefined);

  // 有缓存后健康 503：回退 last good（含较新 linkCheck）。
  s.state.healthError = null;
  const good = await (await s.adapter.fetchHealth({ feed })).json();
  assert.equal(good.status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');
  s.state.healthStatus = 503;
  const fb503 = await (await s.adapter.fetchHealth({ feed })).json();
  assert.equal(fb503.status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');
  s.state.healthStatus = 200;

  // 超时（AbortSignal 触发 abort）：快速回退 last good，不抛出。
  const sTimeout = setup({
    healthTimeoutMs: 25,
    customHealthHandler: (url, init) => new Promise((resolve, reject) => {
      const fail = () => reject(new DOMException('The operation was aborted', 'AbortError'));
      if (init.signal?.aborted) fail();
      else init.signal?.addEventListener('abort', fail, { once: true });
    }),
  });
  const { feed: feedT } = await loadBusiness(sTimeout);
  const t0 = Date.now();
  const rT = await sTimeout.adapter.fetchHealth({ feed: feedT });
  assert.ok(Date.now() - t0 < 2000, '超时在合理时间内收敛');
  assert.equal(rT.status, 200);
  assert.equal((await rT.json()).status.catalog.lastCheckedAt, BIZ_LAST_CHECKED);

  // 业务快照加载期间健康通道始终失败：load 完全成功，后续健康检查也不抛错。
  const sBiz = setup({ customHealthHandler: () => { throw new TypeError('health permanently down'); } });
  const { result } = await loadBusiness(sBiz);
  assert.equal(result.stale, false);
  assert.equal(result.items.length, 2);
  const hResp = await sBiz.adapter.fetchHealth({ feed: { version: result.version, files: result.meta } });
  assert.equal(hResp.status, 200);
  assert.equal((await hResp.json()).status.catalog.lastCheckedAt, BIZ_LAST_CHECKED);

  // 恢复：后续有效 200 正常生效。
  const sRec = setup();
  const { feed: feedR } = await loadBusiness(sRec);
  sRec.state.healthError = () => new TypeError('offline');
  await sRec.adapter.fetchHealth({ feed: feedR });
  sRec.state.healthError = null;
  const rec = await (await sRec.adapter.fetchHealth({ feed: feedR })).json();
  assert.equal(rec.status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');
});

test('5. 损坏/越界/跨版本/重定向响应全部被优雅拒绝并回退，绝不抛出', async () => {
  const oversizedJson = JSON.stringify({ ...sampleHealth(), pad: 'x'.repeat(263000) });
  assert.ok(Buffer.byteLength(oversizedJson) > 262144);
  const cases = [
    ['非法 JSON', (s) => { s.state.healthRawBody = '{broken json'; }],
    ['schemaVersion=2', (s) => { s.state.healthDoc = { ...sampleHealth(), schemaVersion: 2 }; }],
    ['status 为数组', (s) => { s.state.healthDoc = { ...sampleHealth(), status: [] }; }],
    ['缺失 snapshotVersion', (s) => { const d = sampleHealth(); delete d.status.catalog.snapshotVersion; s.state.healthDoc = d; }],
    ['空 snapshotVersion', (s) => { s.state.healthDoc = sampleHealth(''); }],
    ['snapshotVersion 非字符串', (s) => { s.state.healthDoc = sampleHealth(123); }],
    ['snapshotVersion 属于其他代次', (s) => { s.state.healthDoc = sampleHealth('snap-OLD-generation'); }],
    ['catalog.lastCheckedAt 非法', (s) => { s.state.healthDoc = sampleHealth('snap-syn-1', { status: { catalog: { snapshotVersion: 'snap-syn-1', lastCheckedAt: 'not-a-date' } } }); }],
    ['linkCheck.lastSuccessAt 非法', (s) => { s.state.healthDoc = sampleHealth('snap-syn-1', { status: { linkCheck: { lastSuccessAt: 'nope' } } }); }],
    ['ruleset.lastSuccessAt 非有限', (s) => { s.state.healthDoc = sampleHealth('snap-syn-1', { status: { ruleset: { lastSuccessAt: 'not-time' } } }); }],
    ['linkCheck 数值字段非法', (s) => { s.state.healthDoc = sampleHealth('snap-syn-1', { status: { linkCheck: { lastSuccessAt: '2026-12-31T05:00:00Z', probed: -1 } } }); }],
    ['note 超长', (s) => { s.state.healthDoc = sampleHealth('snap-syn-1', { status: { linkCheck: { lastSuccessAt: '2026-12-31T05:00:00Z', note: 'x'.repeat(501) } } }); }],
    ['deadUrls 含非字符串', (s) => { s.state.healthDoc = { ...sampleHealth(), deadUrls: ['https://ok.example', 123] }; }],
    ['deadUrls 非数组', (s) => { s.state.healthDoc = { ...sampleHealth(), deadUrls: 'nope' }; }],
    ['deadUrls 超上限', (s) => { s.state.healthDoc = { ...sampleHealth(), deadUrls: Array.from({ length: 50001 }, (_, i) => 'https://e/' + i) }; }],
    ['body 超 262144 字节', (s) => { s.state.healthRawBody = oversizedJson; }],
    ['Content-Length 超上限', (s) => { s.state.healthHeaders = { 'Content-Length': '300000' }; }],
    ['Content-Length 非数字', (s) => { s.state.healthHeaders = { 'Content-Length': 'abc' }; }],
    ['HTTP 403', (s) => { s.state.healthStatus = 403; }],
  ];
  for (const [name, apply] of cases) {
    const s = setup();
    const { feed } = await loadBusiness(s);
    apply(s);
    const resp = await s.adapter.fetchHealth({ feed });
    assert.ok(resp, name);
    assert.equal(resp.status, 200, name);
    const body = await resp.json();
    // 回退到业务 status.json：不含健康通道的 linkCheck 或源外 lastSuccessAt 05:00:00Z
    assert.equal(body.status.catalog.lastCheckedAt, BIZ_LAST_CHECKED, name);
    assert.equal(body.status.linkCheck, undefined, name);
    assert.equal(body.sourceHealth, undefined, name);
  }

  // resp.url 不可信 / redirected=true 单独覆盖（Object.defineProperty 构造）。
  for (const mode of ['redirected', 'evil-url']) {
    const raw = createRawMock(buildSyntheticB1Files());
    const ad = KolaPublicCatalog.createPublicCatalogAdapter({
      fetchImpl: async (url, init) => {
        if (String(url) === HEALTH_URL) {
          const r = jsonRes(sampleHealth(), 200);
          if (mode === 'redirected') Object.defineProperty(r, 'redirected', { value: true });
          else Object.defineProperty(r, 'url', { value: 'https://evil.example/KolaFlow/catalog/data/catalog/health.json' });
          return r;
        }
        return raw.fetchImpl(url, init);
      },
      crypto: webcrypto, catalogCore: core, cacheStore: KolaPublicCatalog.createMemoryCacheStore(),
    });
    const res = await ad.load();
    const resp = await ad.fetchHealth({ feed: { version: res.version, files: res.meta } });
    assert.equal(resp.status, 200);
    assert.equal((await resp.json()).status.linkCheck, undefined);
  }

  // 损坏响应发生在已有 last-good 之后：返回同代 last-good 而非业务回退。
  const sGood = setup();
  const { feed } = await loadBusiness(sGood);
  await sGood.adapter.fetchHealth({ feed });
  sGood.state.healthRawBody = '{bad';
  const fallbackGood = await (await sGood.adapter.fetchHealth({ feed })).json();
  assert.equal(fallbackGood.status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');
});

test('6. 时间单调性（同代拒绝回退、相等幂等、更新恢复）与业务代次切换隔离', async () => {
  const s = setup();
  const { feed } = await loadBusiness(s);
  const withLink = (ts, ruleTs = '2026-12-31T04:00:00Z', checked = '2026-12-31T06:00:00Z') => sampleHealth('snap-syn-1', {
    status: {
      linkCheck: { lastSuccessAt: ts, probed: 10, ok: 9 },
      ruleset: { lastSuccessAt: ruleTs, okCount: 4, totalRulesets: 4 },
      catalog: { snapshotVersion: 'snap-syn-1', lastCheckedAt: checked },
    },
  });

  s.state.healthDoc = withLink('2026-12-31T05:00:00Z');
  assert.equal((await (await s.adapter.fetchHealth({ feed })).json()).status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');

  // 旧 linkCheck 时间戳被拒：仍返回 T1。
  s.state.healthDoc = withLink('2026-12-31T04:30:00Z');
  assert.equal((await (await s.adapter.fetchHealth({ feed })).json()).status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');

  // 相等时间戳幂等可接受（例如只更新 deadUrls）。
  const eqDoc = withLink('2026-12-31T05:00:00Z');
  eqDoc.deadUrls = ['https://example.com/updated-idempotent.js'];
  s.state.healthDoc = eqDoc;
  const eqBody = await (await s.adapter.fetchHealth({ feed })).json();
  assert.deepEqual(eqBody.deadUrls, ['https://example.com/updated-idempotent.js']);

  // ruleset 回退同样拒绝（即使 linkCheck 前进）。
  s.state.healthDoc = withLink('2026-12-31T06:00:00Z', '2026-12-31T03:00:00Z');
  assert.equal((await (await s.adapter.fetchHealth({ feed })).json()).status.linkCheck.lastSuccessAt, '2026-12-31T05:00:00Z');

  // 更新且更晚的观测恢复生效。
  s.state.healthDoc = withLink('2026-12-31T06:30:00Z', '2026-12-31T06:00:00Z');
  const recovered = await (await s.adapter.fetchHealth({ feed })).json();
  assert.equal(recovered.status.linkCheck.lastSuccessAt, '2026-12-31T06:30:00Z');
  assert.equal(recovered.status.ruleset.lastSuccessAt, '2026-12-31T06:00:00Z');

  // 业务代次推进到 snap-syn-2：旧代缓存与旧代 health 绝不混入新代（显式 feed 上下文验证隔离）。
  const feedB = {
    version: { ...feed.version, snapshotVersion: 'snap-syn-2' },
    files: feed.files, // 业务 status.json 无 snapshotVersion，版本以 version.snapshotVersion 为准
  };
  s.state.healthEtag = '"h-gen2-old"';
  s.state.healthDoc = sampleHealth('snap-syn-1'); // 服务端仍是旧代 health
  const mismatchResp = await (await s.adapter.fetchHealth({ feed: feedB })).json();
  assert.equal(mismatchResp.status.catalog.snapshotVersion, undefined, '业务 status.json 原样回退，不返回旧代 last-good');
  assert.equal(mismatchResp.status.catalog.lastCheckedAt, BIZ_LAST_CHECKED);

  // 新代首个请求不得携带旧代 ETag；且新代允许比旧代观测更晚时间戳不同的时间线（按 snapshotVersion 独立单调）。
  s.state.healthCalls.length = 0;
  s.state.healthDoc = sampleHealth('snap-syn-2');
  s.state.healthDoc.status.linkCheck.lastSuccessAt = '2026-12-20T01:00:00Z';
  s.state.healthEtag = '"h-gen2"';
  const newGen = await (await s.adapter.fetchHealth({ feed: feedB })).json();
  assert.equal(newGen.status.catalog.snapshotVersion, 'snap-syn-2');
  assert.equal(newGen.status.linkCheck.lastSuccessAt, '2026-12-20T01:00:00Z');
  assert.equal(s.state.healthCalls[0].headers.get('if-none-match'), null, '跨代不发送旧代 If-None-Match');
});

test('7. 单飞：并发健康请求共享同一次 fetch', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  let healthFetches = 0;
  const s = setup({
    customHealthHandler: async () => {
      healthFetches += 1;
      await gate;
      return jsonRes(sampleHealth(), 200, { ETag: '"sf"' });
    },
  });
  const { feed } = await loadBusiness(s);
  const pending = Array.from({ length: 8 }, () => s.adapter.fetchHealth({ feed }));
  // 让 microtask 启动 fetch。
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(healthFetches, 1, '8 个并发请求只触发 1 次 fetch');
  release();
  const bodies = await Promise.all(pending.map(async p => (await p).json()));
  assert.ok(bodies.every(b => b.status.linkCheck.lastSuccessAt === '2026-12-31T05:00:00Z'));
  assert.equal(healthFetches, 1);
});
