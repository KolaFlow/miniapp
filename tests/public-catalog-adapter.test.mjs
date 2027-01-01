// B2 公开目录统一适配器：内容寻址闭环、安全边界、缓存与并发测试（直接读取真实 B1 快照副本与合成 B1 快照）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  B1_FIXTURE_DIR,
  PUBLIC_DIST_URL,
  loadB1FixtureFiles,
  buildSyntheticB1Files,
  pinManifestFiles,
  createRawMock,
  sha256Hex,
  toBytes,
} from './helpers/public-catalog-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function loadAdapterSandbox() {
  const sandbox = {
    console,
    crypto: webcrypto,
    Response,
    Headers,
    Request,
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

const sandbox = loadAdapterSandbox();
const KolaPublicCatalog = sandbox.KolaPublicCatalog;
const core = sandbox.KolaCatalog;

function makeAdapter(rawMock, extra = {}) {
  return KolaPublicCatalog.createPublicCatalogAdapter({
    fetchImpl: rawMock.fetchImpl,
    crypto: webcrypto,
    catalogCore: core,
    cacheStore: extra.cacheStore || KolaPublicCatalog.createMemoryCacheStore(),
    ...extra,
  });
}

const fileOf = (url) => new URL(url).pathname.split('/').pop();

test('真实 B1 快照闭环全量加载：1715 授权模块、17 折叠别名、1431 legacy zhiaon 别名、55 held 与 2 revoked 均不混入', async () => {
  const raw = createRawMock(loadB1FixtureFiles());
  const store = KolaPublicCatalog.createMemoryCacheStore();
  const adapter = makeAdapter(raw, { cacheStore: store });
  const result = await adapter.load();
  const auth = JSON.parse((await raw.files.get('authorization.json')).toString('utf8'));
  const index = JSON.parse(raw.files.get('catalog-index.json').toString('utf8'));
  assert.equal(result.stale, false);
  assert.equal(result.items.length, 1715);
  assert.equal(Object.keys(auth.ids).length, 1715);
  assert.equal(auth.heldModuleIds.length, 55);
  assert.equal(auth.revokedModuleIds.length, 2);
  assert.equal(result.version.manifestDigest, JSON.parse(raw.files.get('public-release.json').toString('utf8')).producerManifestSha256);
  assert.equal(result.version.generation, 0);
  for (const item of result.items) {
    assert.equal(auth.ids[item.id], item.rawUrl);
    assert.ok(!auth.heldModuleIds.includes(item.id));
    assert.ok(!auth.revokedModuleIds.includes(item.id));
  }
  const aliasTotal = result.items.reduce((n, it) => n + (it.moduleAliases?.length || 0), 0);
  const legacyTotal = result.items.reduce((n, it) => n + (it.legacyIds?.length || 0), 0);
  assert.equal(aliasTotal, 17);
  assert.equal(legacyTotal, 1431);

  // legacy zhiaon 别名与折叠 moduleAliases 均能定位到同一目标模块。
  const targetByAlias = new Map();
  for (const item of result.items) {
    for (const a of item.legacyIds || []) targetByAlias.set(a, item.id);
    for (const a of item.moduleAliases || []) targetByAlias.set(a, item.id);
  }
  assert.equal(targetByAlias.size, 1431 + 17);
  const firstItemWithLegacy = result.items.find((it) => it.legacyIds?.length);
  assert.equal(targetByAlias.get(firstItemWithLegacy.legacyIds[0]), firstItemWithLegacy.id);

  // meta bundle 提供 status/changelog/authors 等完整元数据。
  for (const key of ['status.json', 'changelog.json', 'authors.json', 'module-notes.json']) {
    assert.ok(result.meta[key] && typeof result.meta[key] === 'object', key);
  }
  assert.ok(result.meta['status.json'].catalog?.lastCheckedAt);

  // 冷启动走 bundle 快路径：固定 9 个 Raw 请求，0 后端请求、0 Cookie/Authorization，内容文件均校验哈希。
  assert.equal(raw.state.requests.length, 9);
  for (const req of raw.state.requests) {
    assert.ok(req.url.startsWith(PUBLIC_DIST_URL), req.url);
    assert.equal(req.credentials, 'omit');
    assert.equal(req.mode, 'cors');
    assert.equal(req.redirect, 'error');
    assert.equal(req.headers.get('authorization'), null);
    assert.equal(req.headers.get('cookie'), null);
  }
  assert.equal(raw.state.requests[0].fileName, 'public-release.json');
  assert.equal(raw.state.requests[0].cache, 'no-cache');

  // 显式 session.get 单分片映射（含 part=2）严格匹配 index.shards。
  const session = await adapter.openPinnedSession();
  const part2 = index.shards.find((s) => s.sourceId === 'fmz200' && s.part === 2);
  const part2Doc = await session.get(`/catalog/sources/fmz200?part=2&digest=${result.version.manifestDigest}`, part2.sha256);
  assert.equal(part2Doc.sourceId, 'fmz200');
  assert.equal(part2Doc.rows.length, part2.count);
  assert.ok(raw.state.requests.some((r) => r.fileName === part2.file));
  assert.equal(sha256Hex(raw.files.get(part2.file)), part2.sha256);
  const singleDoc = await session.get(`/catalog/sources/xingjiu29-atour?digest=${result.version.manifestDigest}`);
  assert.equal(singleDoc.sourceId, 'xingjiu29-atour');
  // session.get 命中缓存或 Raw 的 catalog-index/bundle/meta-bundle 均可映射。
  const metaStatus = await session.get(`/catalog/meta/status.json?digest=${result.version.manifestDigest}`);
  assert.equal(metaStatus.catalog.lastCheckedAt, result.meta['status.json'].catalog.lastCheckedAt);

  // 并发去重：同时 3 次 load 共享同一 Promise 结果，且不会重复打一套完整请求。
  raw.state.requests.length = 0;
  const [a, b, c] = await Promise.all([adapter.load(), adapter.load(), adapter.load()]);
  assert.equal(a.items.length, 1715);
  assert.equal(b.version.manifestDigest, result.version.manifestDigest);
  assert.equal(c.items.length, 1715);
  // 上次 load 刚完成，inflight 已清空 -> 3 个并发共享 1 次新加载（9 个请求）。
  assert.equal(raw.state.requests.length, 9);
});

test('session.get 拒绝路径逃逸、编码斜杠、未知分片、未知元文件与 digest 不匹配', async () => {
  const raw = createRawMock(buildSyntheticB1Files());
  const adapter = makeAdapter(raw);
  const session = await adapter.openPinnedSession();
  const d = session.index.manifestDigest;
  const badUrls = [
    '/catalog/sources/../x?digest=' + d,
    '/catalog/sources/%2e%2e%2fx?digest=' + d,
    '/catalog/sources/src-a%2fb?digest=' + d,
    '/catalog/sources/..%2F..%2Fcatalog-index?digest=' + d,
    '/catalog/sources/src-a?part=0&digest=' + d,
    '/catalog/sources/src-a?part=-1&digest=' + d,
    '/catalog/sources/src-a?part=99&digest=' + d,
    '/catalog/sources/src-b?part=1&digest=' + d, // src-b 只有 part=2，绝不猜测文件名
    '/catalog/sources/missing-src?digest=' + d,
    '/catalog/sources/src-a?digest=' + 'f'.repeat(64),
    '/catalog/bundle?digest=' + '0'.repeat(64),
    '/catalog/meta/..%2Fsecret?digest=' + d,
    '/catalog/meta/unknown.json?digest=' + d,
    '/catalog/meta/status.json?digest=' + '0'.repeat(64),
    '/catalog/index?digest=' + '0'.repeat(64),
    '/catalog/other?digest=' + d,
    '/admin/config?digest=' + d,
  ];
  for (const url of badUrls) {
    await assert.rejects(() => session.get(url), undefined, url);
  }
});

test('shard 1 字节篡改或字节数错误被拒绝且不写缓存；bundle 篡改同样被拒绝且不写缓存', async () => {
  // 1) 关闭 bundle 快路径，强制走分片路径测试 1 字节篡改。
  const shardFiles = buildSyntheticB1Files();
  shardFiles.delete('catalog-bundle.json');
  shardFiles.delete('catalog-meta-bundle.json');
  pinManifestFiles(shardFiles);
  const goodShard = Buffer.from(shardFiles.get('catalog-src-a.json'));
  const tampered = Buffer.from(goodShard);
  tampered[Math.floor(tampered.length / 2)] ^= 0x01;
  const rawShard = createRawMock(shardFiles);
  rawShard.files.set('catalog-src-a.json', tampered);
  const store1 = KolaPublicCatalog.createMemoryCacheStore();
  const ad1 = makeAdapter(rawShard, { cacheStore: store1 });
  await assert.rejects(() => ad1.load());
  assert.equal(await store1.get(), null, '篡改分片绝不写入缓存');

  // 字节长度不符（截断分片）同样拒绝。
  const rawLen = createRawMock(shardFiles);
  rawLen.files.set('catalog-src-a.json', goodShard.subarray(0, goodShard.byteLength - 5));
  const storeLen = KolaPublicCatalog.createMemoryCacheStore();
  await assert.rejects(() => makeAdapter(rawLen, { cacheStore: storeLen }).load());
  assert.equal(await storeLen.get(), null);

  // 即使攻击者同时改 index.shards 的 sha256，manifest.files 白名单哈希仍拦截（除非改 manifest，而 manifest 受 pointer sha 保护）。
  const rawDual = createRawMock(shardFiles);
  rawDual.files.set('catalog-src-a.json', tampered);
  const badIdx = JSON.parse(rawDual.files.get('catalog-index.json').toString('utf8'));
  badIdx.shards[0].sha256 = sha256Hex(tampered);
  rawDual.files.set('catalog-index.json', toBytes(badIdx)); // 故意不重算 manifest
  await assert.rejects(() => makeAdapter(rawDual, { cacheStore: KolaPublicCatalog.createMemoryCacheStore() }).load());

  // 2) bundle 路径 1 字节篡改。
  const bundleFiles = buildSyntheticB1Files();
  const badBundle = Buffer.from(bundleFiles.get('catalog-bundle.json'));
  badBundle[10] ^= 0x01;
  const rawBundle = createRawMock(bundleFiles);
  rawBundle.files.set('catalog-bundle.json', badBundle);
  const storeB = KolaPublicCatalog.createMemoryCacheStore();
  await assert.rejects(() => makeAdapter(rawBundle, { cacheStore: storeB }).load());
  assert.equal(await storeB.get(), null);
});

test('producer-manifest 字节长度或 SHA-256 与指针不符时在解析前拒绝', async () => {
  for (const kind of ['bytes', 'sha', 'oversize', 'schema']) {
    const files = buildSyntheticB1Files();
    const ptr = JSON.parse(files.get('public-release.json').toString('utf8'));
    if (kind === 'bytes') ptr.producerManifestBytes += 1;
    if (kind === 'sha') ptr.producerManifestSha256 = '0'.repeat(64);
    if (kind === 'oversize') ptr.producerManifestBytes = 5 * 1024 * 1024;
    if (kind === 'schema') ptr.schemaVersion = 2;
    files.set('public-release.json', toBytes(ptr));
    const raw = createRawMock(files);
    const store = KolaPublicCatalog.createMemoryCacheStore();
    await assert.rejects(() => makeAdapter(raw, { cacheStore: store }).load());
    assert.equal(await store.get(), null);
    assert.ok(!raw.state.requests.some((r) => r.fileName === 'catalog-index.json'));
  }
});

test('加载中途指针代次变化触发 catalog generation changed 并整体重试一次后成功；持续变化最多重试一次', async () => {
  // 构造快照 B（新 snapshotVersion + 新 meta 事件）。
  const filesA = buildSyntheticB1Files();
  const filesB = new Map([...filesA].map(([k, v]) => [k, Buffer.from(v)]));
  const idxB = JSON.parse(filesB.get('catalog-index.json').toString('utf8'));
  const metaBundleB = JSON.parse(filesB.get('catalog-meta-bundle.json').toString('utf8'));
  metaBundleB.files['status.json'] = { catalog: { lastCheckedAt: '2026-12-31T12:00:00Z' } };
  filesB.set('catalog-meta-bundle.json', toBytes(metaBundleB));
  const idxBSha = metaBundleB && filesB.get('catalog-meta-bundle.json');
  idxB.metaBundleSha256 = sha256Hex(idxBSha);
  idxB.snapshotVersion = 'snap-syn-2';
  filesB.set('catalog-index.json', toBytes(idxB));
  pinManifestFiles(filesB, { snapshotVersion: 'snap-syn-2' });
  const digestB = JSON.parse(filesB.get('public-release.json').toString('utf8')).producerManifestSha256;
  const digestA = JSON.parse(filesA.get('public-release.json').toString('utf8')).producerManifestSha256;
  assert.notEqual(digestA, digestB);

  // 第 1 个会话起始返回 A；第 2 次 public-release（会话 1 的版本复核）与第 3 次（会话 2 起始）及之后均返回 B。
  const raw2 = createRawMock(filesA);
  const origOpenFetch = raw2.fetchImpl;
  let pointerHits = 0;
  const fetchTwoStage = async (url, init) => {
    const name = fileOf(url);
    if (name === 'public-release.json') {
      pointerHits += 1;
      const body = pointerHits >= 2 ? filesB.get('public-release.json') : filesA.get('public-release.json');
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (pointerHits >= 2 && filesB.has(name)) {
      return new Response(filesB.get(name), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return origOpenFetch(url, init);
  };
  const ad = KolaPublicCatalog.createPublicCatalogAdapter({
    fetchImpl: fetchTwoStage,
    crypto: webcrypto,
    catalogCore: core,
    cacheStore: KolaPublicCatalog.createMemoryCacheStore(),
  });
  const res = await ad.load();
  assert.equal(res.stale, false);
  assert.equal(res.version.manifestDigest, digestB);
  assert.equal(res.meta['status.json'].catalog.lastCheckedAt, '2026-12-31T12:00:00Z');
  assert.equal(pointerHits, 4, '会话1起始 + 会话1复核(切到B) + 会话2起始 + 会话2复核 = 4 次指针读取');

  // 直接对 get('/catalog/version') 验证错误消息严格为 'catalog generation changed'。
  const raw3 = createRawMock(filesA);
  const ad3 = makeAdapter(raw3);
  const s3 = await ad3.openPinnedSession();
  raw3.files.set('public-release.json', filesB.get('public-release.json'));
  await assert.rejects(() => s3.get('/catalog/version'), (err) => err.message === 'catalog generation changed');

  // 指针每次读取都变化：最多尝试 2 个会话后失败（不无限重试），无缓存时抛错。
  let n = 0;
  const flipFiles = [filesA, filesB, filesA, filesB];
  const raw4 = createRawMock(filesA);
  const flappingFetch = async (url, init) => {
    const name = fileOf(url);
    if (name === 'public-release.json') {
      const f = flipFiles[n % 4];
      n += 1;
      return new Response(f.get('public-release.json'), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return raw4.fetchImpl(url, init);
  };
  const storeFlap = KolaPublicCatalog.createMemoryCacheStore();
  const adFlap = KolaPublicCatalog.createPublicCatalogAdapter({
    fetchImpl: flappingFetch, crypto: webcrypto, catalogCore: core, cacheStore: storeFlap,
  });
  await assert.rejects(() => adFlap.load(), /catalog generation changed|invalid catalog version/);
  assert.equal(await storeFlap.get(), null);
});

test('跨域或协议降级重定向响应（resp.url 不受信）被拒绝；构造器拒绝非受信 baseUrl', async () => {
  const files = buildSyntheticB1Files();
  for (const badUrl of [
    'https://evil.example.com/KolaFlow/catalog/data/catalog/dist/catalog-bundle.json',
    'http://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/catalog-bundle.json',
    'https://raw.githubusercontent.com/evil/catalog/main/catalog/dist/catalog-bundle.json',
    'https://user:pw@raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/catalog-bundle.json',
  ]) {
    const fetchImpl = async (url, init) => {
      assert.equal(init.redirect, 'error');
      const res = new Response(files.get(fileOf(url)), { status: 200 });
      Object.defineProperty(res, 'url', { value: badUrl });
      return res;
    };
    const ad = KolaPublicCatalog.createPublicCatalogAdapter({
      fetchImpl, crypto: webcrypto, catalogCore: core, cacheStore: KolaPublicCatalog.createMemoryCacheStore(),
    });
    await assert.rejects(() => ad.load(), /untrusted catalog redirect/);
  }
  for (const baseUrl of [
    'https://evil.example.com/catalog/',
    'http://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/',
    'https://user@raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/',
  ]) {
    assert.throws(() => KolaPublicCatalog.createPublicCatalogAdapter({ baseUrl }), /untrusted public catalog base URL/);
  }
});

test('离线/弱网回退到哈希校验缓存并标记 stale；无缓存首次离线明确报错；墓碑与 held 过滤在缓存消费端持续生效', async () => {
  const files = buildSyntheticB1Files();
  const raw = createRawMock(files);
  const store = KolaPublicCatalog.createMemoryCacheStore();
  const adOnline = makeAdapter(raw, { cacheStore: store });
  const online = await adOnline.load();
  assert.equal(online.items.length, 2); // alpha + beta（held 与别名旧行被排除）
  assert.ok(online.items.find((i) => i.id === 'src-a:alpha')?.legacyIds.includes('zhiaon:legacy-alpha'));

  // 缓存记录被写入篡改：塞入 held 模块、伪造 authIds 的 extra 模块、修改 manifestDigest 绑定。
  const rawRec = await store.get();
  const heldItem = { ...online.items[0], id: 'src-b:held', rawUrl: 'https://example.com/held.sgmodule' };
  rawRec.d.push(heldItem);
  await store.set(rawRec);
  raw.state.offline = true;
  const adOffline = makeAdapter(raw, { cacheStore: store });
  const cached = await adOffline.load();
  assert.equal(cached.stale, true);
  assert.equal(cached.fromCache, true);
  assert.ok(cached.items.every((it) => it.id !== 'src-b:held'));
  assert.equal(cached.items.length, 2);

  // 篡改缓存绑定 digest 与 version 不一致 -> 拒绝缓存。
  const badRec = await store.get();
  badRec.manifestDigest = '0'.repeat(64);
  await store.set(badRec);
  const adBadCache = makeAdapter(raw, { cacheStore: store });
  await assert.rejects(() => adBadCache.load(), /simulated network failure/);

  // 首次离线且无缓存：明确抛错，无本地兜底伪数据。
  const adFirstOffline = makeAdapter(raw, { cacheStore: KolaPublicCatalog.createMemoryCacheStore() });
  await assert.rejects(() => adFirstOffline.load(), /simulated network failure/);
  assert.equal(await adFirstOffline.readCache(), null);
});

test('公开缓存使用独立 IndexedDB 库/键与 localStorage 兜底键，绝不污染 ext:catalog:v4 / v5；WebCrypto 缺失拒绝降级', async () => {
  assert.equal(KolaPublicCatalog.PUBLIC_CACHE_DB, 'kolaflow-public-catalog');
  assert.equal(KolaPublicCatalog.PUBLIC_CACHE_KEY, 'public:catalog:v1');
  const mem = new Map([['ext:catalog:v4', 'sentinel']]);
  const fakeLs = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };
  const lsStore = KolaPublicCatalog.createLocalStorageCacheStore(fakeLs);
  await lsStore.set({ v: 1, marker: true });
  assert.equal((await lsStore.get()).marker, true);
  assert.equal((await lsStore.get()).v, 1);
  assert.equal(mem.get('ext:catalog:v4'), 'sentinel');
  assert.equal(mem.size, 2);
  assert.ok(mem.has('public:catalog:meta:v1'));

  // 不提供 crypto.subtle 时绝不退化为不校验哈希。
  const noCrypto = KolaPublicCatalog.createPublicCatalogAdapter({
    fetchImpl: createRawMock(buildSyntheticB1Files()).fetchImpl,
    crypto: {},
    catalogCore: core,
    cacheStore: KolaPublicCatalog.createMemoryCacheStore(),
  });
  await assert.rejects(() => noCrypto.load(), /WebCrypto SHA-256 unavailable/);
});
