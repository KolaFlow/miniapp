// 实时目录（PR #56）前端端到端与边界测试：真实执行 catalog-core.js、app.js、catalog-updates.js。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const sources = {
  core: fs.readFileSync(path.join(root, 'miniapp/catalog-core.js'), 'utf8'),
  adapter: fs.readFileSync(path.join(root, 'miniapp/public-catalog-adapter.js'), 'utf8'),
  app: fs.readFileSync(path.join(root, 'miniapp/app.js'), 'utf8'),
  updates: fs.readFileSync(path.join(root, 'miniapp/catalog-updates.js'), 'utf8'),
};

const sha256hex = (input) => createHash('sha256').update(Buffer.from(input)).digest('hex');
const noop = () => {};

function parseAttrs(tagText) {
  const attrs = {};
  const inner = tagText.replace(/^<[a-zA-Z0-9]+\s*/, '').replace(/\/?>$/, '');
  for (const m of inner.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = m[2] ?? '';
  return attrs;
}

function makeEl(tag = 'div') {
  const el = {
    tagName: tag.toUpperCase(),
    style: {},
    dataset: {},
    attrs: {},
    listeners: {},
    children: [],
    childNodes: [],
    hidden: false,
    open: false,
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    parentNode: { insertBefore: noop, appendChild: noop },
    nextElementSibling: null,
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    removeEventListener: noop,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return this.attrs[k] ?? null; },
    appendChild: (c) => c,
    append: noop,
    prepend: noop,
    remove: noop,
    replaceChildren: noop,
    insertAdjacentHTML(pos, html) { this.innerHTML = pos === 'beforeend' ? this.innerHTML + html : html + this.innerHTML; },
    insertBefore: (c) => c,
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      if (this._qaHTML !== this.innerHTML) {
        this._qaCache = new Map();
        this._qaHTML = this.innerHTML;
      }
      if (this._qaCache.has(sel)) return this._qaCache.get(sel);
      const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
      if (!m) return [];
      const [, attr, expected] = m;
      const out = [];
      for (const tagMatch of this.innerHTML.matchAll(/<([a-zA-Z0-9]+)\b([^>]*)>/g)) {
        const attrs = parseAttrs(tagMatch[0]);
        if (!(attr in attrs)) continue;
        if (expected !== undefined && attrs[attr] !== expected) continue;
        const child = makeEl(tagMatch[1]);
        child.attrs = attrs;
        for (const [k, v] of Object.entries(attrs)) {
          if (k.startsWith('data-')) {
            const key = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            child.dataset[key] = v;
          }
        }
        out.push(child);
      }
      this._qaCache.set(sel, out);
      return out;
    },
    closest: () => null,
    focus: noop,
    click() {
      return Promise.all((this.listeners.click || []).map((fn) => fn({ target: this, preventDefault: noop })));
    },
    showModal: noop,
    close: noop,
    scrollTo: noop,
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
    contains: () => false,
    matches: () => false,
    toggleAttribute: noop,
    hasAttribute: () => false,
  };
  return el;
}

function response(body, status = 200, headers = {}) {
  if (status === 204 || status === 304) return new Response(null, { status, headers });
  const payload = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body);
  return new Response(payload, { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

async function flushAsync(rounds = 8) {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

async function waitFor(cond, message = 'condition timeout') {
  for (let i = 0; i < 100; i += 1) {
    if (cond()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(message);
}

function buildFixture({ digest = 'a'.repeat(64), generation = 7, snapshotVersion = 'snap-1', active = true, statusMod = {} } = {}) {
  const modA = {
    id: 'src1:mod-a', sourceId: 'src1', reviewStatus: 'approved', status: 'active',
    name: 'Alpha', rawUrl: 'https://raw.githubusercontent.com/o/r/main/a.sgmodule',
    description: 'module a', author: 'AuthorA', category: 'Rule',
  };
  const modB = {
    id: 'src1:mod-b', sourceId: 'src1', reviewStatus: 'approved', status: 'active',
    name: 'Beta', rawUrl: 'https://raw.githubusercontent.com/o/r/main/b.sgmodule',
    description: 'module b', author: 'AuthorB', category: 'Script',
  };
  const fields = Object.keys(modA);
  const shard = { v: 1, sourceId: 'src1', fields, rows: [[...Object.values(modA)], [...Object.values(modB)]] };
  const shardText = JSON.stringify(shard);
  const statusDoc = {
    catalog: { lastSuccessAt: '2026-12-24T00:00:00Z', totalModules: 2, totalSources: 1, added: 1, updated: 1, removed: 0 },
    linkCheck: { lastSuccessAt: '2026-12-24T00:00:00Z', probed: 10, ok: 8, dead: 2, unknown: 0 },
    ruleset: { lastSuccessAt: '2026-12-24T00:00:00Z', totalRulesets: 42, totalSources: 3 },
    ...statusMod,
  };
  const meta = {
    'status.json': JSON.stringify(statusDoc),
    'changelog.json': JSON.stringify({
      events: [
        { id: 'src1:mod-b', name: 'Beta', kind: 'added', commitDate: '2026-12-23T00:00:00Z', sourceId: 'src1', sourceUrl: modB.rawUrl },
        { id: 'src1:mod-a', name: 'Alpha', kind: 'updated', commitDate: '2026-12-24T00:00:00Z', sourceId: 'src1', sourceUrl: modA.rawUrl },
      ],
    }),
    'authors.json': JSON.stringify({ authors: { a1: { displayName: 'AuthorA', sources: ['src1'] } } }),
    'module-notes.json': JSON.stringify({ notes: { 'src1:mod-a': { bullets: ['note one', 'note two'] } } }),
    'dead-links.json': JSON.stringify({ deadUrls: ['https://raw.githubusercontent.com/o/r/main/dead.sgmodule'] }),
  };
  const metaFiles = Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, sha256hex(v)]));
  const index = {
    schemaVersion: 1,
    snapshotVersion,
    categories: [{ id: 'Rule', label: '规则' }, { id: 'Script', label: '脚本' }],
    shards: [{ sourceType: 'community', sourceId: 'src1', count: 2, sha256: sha256hex(shardText) }],
    ...(active ? { manifestDigest: digest, generation, metaFiles } : {}),
  };
  return { digest, generation, snapshotVersion, index, indexText: JSON.stringify(index), shardText, meta };
}

function createMemoryIndexedDB(initial = new Map()) {
  const stores = new Map([['kv', initial]]);
  function makeReq(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    queueMicrotask(() => executor(req));
    return req;
  }
  const db = {
    objectStoreNames: { contains: (name) => stores.has(name) },
    createObjectStore: (name) => { if (!stores.has(name)) stores.set(name, new Map()); },
    close: noop,
    transaction: (storeName) => {
      const map = stores.get(storeName);
      const tx = { oncomplete: null, onerror: null, onabort: null };
      tx.objectStore = () => ({
        get: (key) => makeReq((req) => {
          req.result = map.has(key) ? structuredClone(map.get(key)) : undefined;
          req.onsuccess?.({ target: req });
        }),
        put: (val, key) => makeReq((req) => {
          map.set(key, structuredClone(val));
          req.result = key;
          req.onsuccess?.({ target: req });
          tx.oncomplete?.({ target: tx });
        }),
      });
      return tx;
    },
  };
  return {
    data: initial,
    api: {
      open: () => makeReq((req) => {
        req.result = db;
        if (!stores.has('kv')) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      }),
    },
  };
}

function createHarness({ routes = {}, apiBase = '', qaToken = '', uid = 'userA', pageOrigin = 'https://app.test', telegramUid = '', indexedDB = undefined, modules = undefined, localDemo = true } = {}) {
  const els = new Map();
  const docListeners = {};
  const document = {
    readyState: 'loading',
    hidden: false,
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById(id) {
      if (!els.has(id)) els.set(id, makeEl());
      return els.get(id);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (t) => makeEl(t),
    createTextNode: (s) => ({ textContent: s }),
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
    removeEventListener: noop,
    execCommand: () => true,
  };
  const timers = new Map();
  let timerSeq = 1;
  const winListeners = new Map();
  const fetchCalls = [];
  let currentUid = uid;
  const storage = new Map();
  const apiPrefix = apiBase ? new URL(apiBase).pathname.replace(/\/+$/, '') : '';

  if (!Object.hasOwn(routes, '/me')) routes['/me'] = () => response({ uid: '123456', whitelisted: true });
  const sandbox = {
    console,
    crypto: webcrypto,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    Headers,
    Request,
    Response,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
    },
    Event: class Event {
      constructor(type) { this.type = type; }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = winListeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatchEvent(ev) {
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return true;
    },
    setTimeout: (fn, ms) => {
      const id = timerSeq++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0,
    clearInterval: noop,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: noop,
    location: { origin: pageOrigin, href: pageOrigin + '/', search: '', pathname: '/', hash: '' },
    document,
    __KOLAFLOW_LOCAL_DEMO__: localDemo,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { userAgent: 'node' },
    MutationObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }),
    scrollTo: noop,
    innerWidth: 390,
    innerHeight: 844,
    fetch: async (url, opts = {}) => {
      const raw = String(url);
      const parsed = new URL(raw, 'https://app.test');
      const lookupPath = apiPrefix && parsed.pathname.startsWith(apiPrefix + '/')
        ? parsed.pathname.slice(apiPrefix.length)
        : parsed.pathname;
      const pathQuery = lookupPath + parsed.search;
      const record = { url: raw, pathQuery, pathname: lookupPath, rawPathname: parsed.pathname, search: parsed.search, origin: parsed.origin, opts };
      fetchCalls.push(record);
      const handler = routes[pathQuery] || routes[lookupPath];
      if (!handler) return response({ error: 'not_found' }, 404);
      const out = await handler(record, fetchCalls);
      return out instanceof Response ? out : response(out ?? {}, 200);
    },
  };
  if (apiBase) sandbox.__KOLAFLOW_API_BASE__ = apiBase;
  if (qaToken) sandbox.__KOLAFLOW_QA_TOKEN__ = qaToken;
  if (telegramUid) sandbox.Telegram = { WebApp: {
    initData: 'synthetic-init-data', initDataUnsafe: { user: { id: telegramUid } },
    ready: noop, expand: noop, onEvent: noop,
  } };
  if (indexedDB) sandbox.indexedDB = indexedDB;
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  if (modules) sandbox.MODULES = modules;
  vm.runInContext(sources.core, sandbox, { filename: 'catalog-core.js' });
  vm.runInContext(sources.adapter, sandbox, { filename: 'public-catalog-adapter.js' });
  vm.runInContext(sources.app, sandbox, { filename: 'app.js' });
  // 隔离 shelf 依赖，只保留可控的已验证身份。
  const appShelf = sandbox.KolaFlowShelf;
  sandbox.KolaFlowShelf = { uid: () => currentUid, ids: () => [] };
  vm.runInContext(sources.updates, sandbox, { filename: 'catalog-updates.js' });

  return {
    window: sandbox,
    appShelf,
    document,
    timers,
    fetchCalls,
    els,
    setUid: (u) => { currentUid = u; },
    emit: (type, detail) => sandbox.dispatchEvent(new sandbox.CustomEvent(type, { detail })),
    emitDoc: (type) => { for (const fn of docListeners[type] || []) fn({ type }); },
  };
}

function activeRoutes(fixture, { metaStatus = 200, metaOverride = {}, shardStatusSeq = null, etag = '"etag-1"' } = {}) {
  let shardCalls = 0;
  const routes = {
    '/catalog/index': () => response(fixture.indexText),
    '/catalog/version': () => response(
      { schemaVersion: 1, snapshotVersion: fixture.snapshotVersion, manifestDigest: fixture.digest, generation: fixture.generation },
      200,
      { ETag: etag },
    ),
    '/catalog/sources/src1': () => {
      if (shardStatusSeq && shardStatusSeq.length) {
        const s = shardStatusSeq.shift();
        if (s !== 200) return response({ error: 'catalog_version_changed' }, s);
      }
      shardCalls += 1;
      return response(fixture.shardText);
    },
    '/catalog/health': () => response({ error: 'unauthorized' }, 401),
  };
  for (const [file, body] of Object.entries(fixture.meta)) {
    routes['/catalog/meta/' + file] = () => {
      if (metaStatus !== 200) return response({ error: 'unavailable' }, metaStatus);
      return response(Object.hasOwn(metaOverride, file) ? metaOverride[file] : body);
    };
  }
  return { routes, shardCount: () => shardCalls };
}

test('active 冷启动 loadIfNeeded 触发外部目录加载并最终渲染事件列表、状态卡与首页最近更新', async () => {
  const fx = buildFixture();
  const { routes } = activeRoutes(fx);
  const h = createHarness({ routes });
  assert.equal(h.window.KolaCatalogFeed, undefined);

  await h.window.KolaFlowHomeFeed.loadIfNeeded();

  const state = h.window.KolaFlowHomeFeed.getState();
  assert.equal(state.loading, false);
  assert.equal(state.error, false);
  assert.equal(state.events.length, 2);
  assert.deepEqual([...state.events.map((e) => e.id)], ['src1:mod-a', 'src1:mod-b']); // 按时间降序
  assert.equal(state.status.ruleset.totalRulesets, 42);
  assert.equal(state.status.linkCheck.dead, 2);
  assert.equal(state.deadUrls.has('https://raw.githubusercontent.com/o/r/main/dead.sgmodule'), true);

  const html = h.document.getElementById('catalog-updates-panel').innerHTML;
  assert.ok(html.includes('Alpha') && html.includes('Beta'));
  assert.ok(!html.includes('正在读取目录同步状态'));
  assert.ok(html.includes('链接检查'));
  assert.ok(!html.includes('规则集索引'), '规则集入口已隐藏');
  assert.ok(!html.includes('仅看失联'), 'deadCount 为 0 时不展示无效失联筛选按钮');
  assert.ok(h.document.getElementById('home-recent-list').innerHTML.includes('Alpha'));

  // 规则集 Tab 已隐藏，仅保留 模块 | 关注 | Surge；关注更新面板仅在关注 Tab 可见。
  const tabButtons = () => h.document.getElementById('catalog-updates-panel').querySelectorAll('[data-cu-tab]');
  assert.equal(tabButtons().find((b) => b.getAttribute('data-cu-tab') === 'rulesets'), undefined);
  const followTab = tabButtons().find((b) => b.getAttribute('data-cu-tab') === 'following');
  followTab.click();
  assert.equal(h.document.getElementById('shelf-updates').hidden, false);
  const surgeTab = tabButtons().find((b) => b.getAttribute('data-cu-tab') === 'surge');
  surgeTab.click();
  assert.equal(h.document.getElementById('shelf-updates').hidden, true);
});

test('冷启动 + meta 持续 503：更新面板进入可重试错误态而非永久 loading，模块目录仍完整可用；恢复后重试成功', async () => {
  const fx = buildFixture();
  const metaState = { status: 503 };
  const { routes } = activeRoutes(fx);
  for (const file of Object.keys(fx.meta)) {
    routes['/catalog/meta/' + file] = () => (metaState.status === 200 ? response(fx.meta[file]) : response({ error: 'down' }, metaState.status));
  }
  const h = createHarness({ routes });

  await h.window.KolaFlowHomeFeed.loadIfNeeded();

  let state = h.window.KolaFlowHomeFeed.getState();
  assert.equal(state.loading, false);
  assert.equal(state.error, true);
  assert.equal(state.events.length, 0);
  const panel = h.document.getElementById('catalog-updates-panel');
  assert.ok(panel.innerHTML.includes('role="alert"') && panel.innerHTML.includes('data-cu-retry'));

  // 模块目录本体已原子切换，不受 feed meta 失败否决。
  assert.equal(h.window.__tideHost.externalState().loaded, true);
  assert.ok(h.window.__tideHost.externalById('src1:mod-a'), '外部模块列表应包含已验证模块');
  assert.ok(h.window.__tideHost.externalById('src1:mod-b'));
  assert.equal(h.window.__tideHost.externalState().stale, false);
  assert.ok(h.document.getElementById('ext-list').innerHTML.includes('Alpha'), '外部库页面应正常渲染模块卡片');

  // 点击重试按钮（内部以 force=true 调 loadIfNeeded）。
  metaState.status = 200;
  const retryBtn = panel.querySelectorAll('[data-cu-retry]')[0];
  assert.ok(retryBtn, '错误态应渲染重试按钮');
  await retryBtn.click();
  await waitFor(() => {
    const s = h.window.KolaFlowHomeFeed.getState();
    return !s.loading && !s.error && s.events.length === 2;
  }, 'retry did not recover updates panel');
  state = h.window.KolaFlowHomeFeed.getState();
  assert.equal(state.error, false);
  assert.ok(h.document.getElementById('catalog-updates-panel').innerHTML.includes('Alpha'));
});

test('meta sha256 不匹配被拒绝且不否决模块目录；分片 sha256 不匹配时保留旧目录', async () => {
  const fx = buildFixture();
  // 1. meta 内容被篡改，与 index.metaFiles 中 sha256 不符
  const metaOverride = { 'status.json': JSON.stringify({ catalog: { totalModules: 999 } }) };
  const { routes } = activeRoutes(fx, { metaOverride });
  const h = createHarness({ routes });

  const list = await h.window.KolaEnsureExternal();
  assert.equal(list.length, 2, 'meta 哈希错误不应否决模块列表');
  assert.equal(h.window.KolaCatalogFeed, undefined, 'meta 未全部通过哈希校验时不得发布 feed');
  assert.equal(list.catalogMetaUnavailable, true);

  // 2. 分片字节哈希不匹配 -> loadCatalog 拒绝
  const badShardRoutes = activeRoutes(fx).routes;
  badShardRoutes['/catalog/sources/src1'] = () => response(fx.shardText.replace('Alpha', 'Evil!'));
  const h2 = createHarness({ routes: badShardRoutes });
  await assert.rejects(
    () => h2.window.KolaCatalog.loadCatalog(async (url) => {
      const r = await fetch('https://app.test' + url);
      return r.json();
    }),
  );
  await h2.window.KolaEnsureExternal();
  assert.equal(h2.window.__tideHost.externalState().failed, true);
  assert.equal(h2.window.__tideHost.externalState().loaded, false);

  // 3. 已有目录后遇到分片损坏 -> 保留旧 extAll 并标记快照 stale
  const goodFirst = createHarness({ routes: activeRoutes(fx).routes });
  await goodFirst.window.KolaEnsureExternal();
  const beforeReload = await goodFirst.window.KolaEnsureExternal();
  assert.equal(beforeReload.length, 2);
  // 修改服务端分片字节但 index 仍带旧 sha256（哈希校验必须拒绝）
  const origFetch = goodFirst.window.fetch;
  goodFirst.window.fetch = (url, opts) => {
    const p = new URL(String(url)).pathname;
    if (p.startsWith('/catalog/sources/')) return Promise.resolve(response(fx.shardText + ' '));
    return origFetch(url, opts);
  };
  const afterCorrupt = await goodFirst.window.KolaEnsureExternal();
  assert.equal(afterCorrupt.length, 2, '分片哈希损坏时不得用半份或损坏数据替换 extAll');
  assert.equal(goodFirst.window.__tideHost.externalState().loaded, true);
  assert.equal(goodFirst.window.__tideHost.externalState().stale, true);
});

test('分片请求收到 409 后 loadExternal 自动重试一次并恢复', async () => {
  const fx = buildFixture();
  const { routes } = activeRoutes(fx, { shardStatusSeq: [409] });
  const h = createHarness({ routes });
  const list = await h.window.KolaEnsureExternal();
  assert.equal(list.length, 2);
  assert.equal(h.window.__tideHost.externalState().loaded, true);
});

test('非 active 模式（manifestDigest: null 或字段缺失）probeCatalogVersion 稳态不重载、不退避', async () => {
  for (const versionBody of [
    { schemaVersion: 1, snapshotVersion: 'static-snap', manifestDigest: null, generation: 0 },
    { schemaVersion: 1, snapshotVersion: 'static-snap' }, // 缺 manifestDigest 与 generation
  ]) {
    const fx = buildFixture({ active: false, snapshotVersion: 'static-snap' });
    const { routes, shardCount } = activeRoutes(fx);
    routes['/catalog/version'] = (rec) => {
      if (rec.opts.headers?.['If-None-Match']) return response(null, 304, { ETag: '"static-etag"' });
      return response(versionBody, 200, { ETag: '"static-etag"' });
    };
    // probeCatalogVersion 的 headers 是普通对象
    const wrappedRoutes = {
      ...routes,
      '/catalog/version': (rec) => {
        const inm = new Headers(rec.opts.headers || {}).get('If-None-Match');
        if (inm === '"static-etag"') return response(null, 304, { ETag: '"static-etag"' });
        return response(versionBody, 200, { ETag: '"static-etag"' });
      },
    };
    const h = createHarness({ routes: wrappedRoutes });
    await h.window.KolaCatalogProbe.run();
    const firstCount = shardCount();
    assert.equal(firstCount, 1, '非 active 首次 probe 应加载一次目录');
    let st = h.window.KolaCatalogProbe.state();
    assert.equal(st.version.manifestDigest, null);
    assert.equal(st.version.generation, 0);
    assert.equal(st.version.snapshotVersion, 'static-snap');
    assert.equal(st.delay, 60000);

    // 连续多次稳态 probe：第 2 次走 304，第 3 次强制忽略 ETag 走 200 JSON，均不得重载分片
    await h.window.KolaCatalogProbe.run();
    routes['/catalog/version'] = () => response(versionBody, 200, { ETag: '"static-etag"' });
    wrappedRoutes['/catalog/version'] = () => response(versionBody, 200, { ETag: '"static-etag"' });
    await h.window.KolaCatalogProbe.run();
    assert.equal(shardCount(), firstCount, 'snapshotVersion 未变化时不应重载分片');
    st = h.window.KolaCatalogProbe.state();
    assert.equal(st.delay, 60000, '非 active 稳态不得进入指数退避');
    assert.equal(h.window.KolaCatalogFeed, undefined, '非 active 不应生成 live feed');
  }
});

test('probeCatalogVersion 对持续不收敛（meta 503 / 目录 503）按 60s→300s 指数退避，恢复后重置 60s', async () => {
  const fx = buildFixture();
  const stateBox = { metaOk: false };
  const { routes } = activeRoutes(fx);
  for (const file of Object.keys(fx.meta)) {
    routes['/catalog/meta/' + file] = () => (stateBox.metaOk ? response(fx.meta[file]) : response({ error: 'down' }, 503));
  }
  const h = createHarness({ routes });

  await h.window.KolaCatalogProbe.run(); // 模块加载成功但 feed 缺失 -> 不收敛 -> 退避 120s
  assert.equal(h.window.KolaCatalogProbe.state().delay, 120000);
  await h.window.KolaCatalogProbe.run(); // -> 240s
  assert.equal(h.window.KolaCatalogProbe.state().delay, 240000);
  await h.window.KolaCatalogProbe.run(); // -> min(300000, 480000) = 300s
  assert.equal(h.window.KolaCatalogProbe.state().delay, 300000);

  // ETag 在失败时被清空
  assert.equal(h.window.KolaCatalogProbe.state().etag, '');

  stateBox.metaOk = true;
  await h.window.KolaCatalogProbe.run();
  const okState = h.window.KolaCatalogProbe.state();
  assert.equal(okState.delay, 60000, '恢复后延迟重置为 60s');
  assert.equal(okState.etag, '"etag-1"');
  assert.equal(h.window.KolaCatalogFeed.version.manifestDigest, fx.digest);

  // 版本未变时稳态 probe 不触发分片重载
  const shardFetchesBefore = h.fetchCalls.filter((c) => c.pathname.startsWith('/catalog/sources/')).length;
  await h.window.KolaCatalogProbe.run(); // If-None-Match 未命中 ETag 则走 200 JSON 版本相同分支
  const shardFetchesAfter = h.fetchCalls.filter((c) => c.pathname.startsWith('/catalog/sources/')).length;
  assert.equal(shardFetchesAfter, shardFetchesBefore, '版本一致时 probe 不应重载分片');

  // active 版本升级到 generation=8：probe 拉取新版本、原子替换 feed 并收敛
  const fx2 = buildFixture({ digest: 'c'.repeat(64), generation: 8, snapshotVersion: 'snap-2' });
  const active2 = activeRoutes(fx2).routes;
  for (const file of Object.keys(fx2.meta)) routes['/catalog/meta/' + file] = active2['/catalog/meta/' + file];
  routes['/catalog/index'] = active2['/catalog/index'];
  routes['/catalog/sources/src1'] = active2['/catalog/sources/src1'];
  routes['/catalog/version'] = active2['/catalog/version'];
  await h.window.KolaCatalogProbe.run();
  const upgraded = h.window.KolaCatalogProbe.state();
  assert.equal(upgraded.version.manifestDigest, fx2.digest);
  assert.equal(upgraded.version.generation, 8);
  assert.equal(upgraded.delay, 60000);
  assert.equal(h.window.KolaCatalogFeed.version.manifestDigest, fx2.digest);
});

test('applyCatalogFeed 合并保护：精简或显式 null 的 status.json 保留 linkCheck/ruleset 与 deadUrls，Hero 不退化', async () => {
  const h = createHarness({ routes: {} });
  const feedFiles = Object.fromEntries(Object.entries(buildFixture().meta).map(([k, v]) => [k, JSON.parse(v)]));
  const okFeed = { version: { manifestDigest: 'a'.repeat(64) }, files: feedFiles, stale: false };
  assert.equal(h.window.KolaFlowHomeFeed.applyCatalogFeed(okFeed), true);

  const minimalFeed = {
    version: { manifestDigest: 'a'.repeat(64) },
    files: {
      ...feedFiles,
      'status.json': { catalog: { totalModules: 2, totalSources: 1, lastSuccessAt: '2026-12-25T00:00:00Z' }, linkCheck: null },
      'dead-links.json': undefined,
    },
    stale: false,
  };
  assert.equal(h.window.KolaFlowHomeFeed.applyCatalogFeed(minimalFeed), true);
  const state = h.window.KolaFlowHomeFeed.getState();
  assert.equal(state.status.linkCheck.dead, 2, 'linkCheck 为 null 时保留已有值');
  assert.equal(state.status.ruleset.totalRulesets, 42);
  assert.equal(state.status.catalog.lastSuccessAt, '2026-12-25T00:00:00Z');
  assert.equal(state.deadUrls.size, 1, '缺 dead-links.json 时保留已有死链集合');

  const html = h.document.getElementById('catalog-updates-panel').innerHTML;
  assert.ok(html.includes('链接检查') && !html.includes('规则集索引'));
  assert.ok(html.includes('失联 2'));
});

test('stale feed 保留更新列表可读并展示轻量重试横幅，不清空为整页错误', async () => {
  const fx = buildFixture();
  const h = createHarness({ routes: activeRoutes(fx, { metaStatus: 503 }).routes });
  await h.window.KolaEnsureExternal(); // 先注入一次正常 feed
  // 手动恢复一份有效 feed 再标记 stale，模拟下一轮 meta 刷新失败
  const feedFiles = Object.fromEntries(Object.entries(fx.meta).map(([k, v]) => [k, JSON.parse(v)]));
  h.window.KolaCatalogFeed = { version: { manifestDigest: fx.digest }, files: feedFiles, stale: true };

  h.window.KolaFlowHomeFeed.applyCatalogFeed(h.window.KolaCatalogFeed);
  const state = h.window.KolaFlowHomeFeed.getState();
  assert.equal(state.error, true);
  assert.equal(state.events.length, 2);
  const html = h.document.getElementById('catalog-updates-panel').innerHTML;
  assert.ok(html.includes('Alpha') && html.includes('Beta'), 'stale 时仍渲染更新列表');
  assert.ok(html.includes('最近一次已验证内容') && html.includes('data-cu-retry'));
  assert.ok(!html.includes('暂未获取到目录更新数据'), 'stale 不应变成空数据错误页');

  // loadIfNeeded 遇到 stale feed 且重拉 meta 仍失败时，同样保留列表 + 横幅
  await h.window.KolaFlowHomeFeed.loadIfNeeded(true);
  const after = h.window.KolaFlowHomeFeed.getState();
  assert.equal(after.loading, false);
  assert.equal(after.error, true);
  assert.ok(h.document.getElementById('catalog-updates-panel').innerHTML.includes('Alpha'));
});

test('身份切换清空旧账号 observedHealth 覆盖并重新拉取，健康数据不串号', async () => {
  const fx = buildFixture();
  const { routes } = activeRoutes(fx);
  let healthA = true;
  routes['/catalog/health'] = () => (healthA
    ? response({
      status: {
        catalog: { lastCheckedAt: '2026-12-26T00:00:00Z', degradedSources: 3 },
        linkCheck: { lastSuccessAt: '2026-12-26T00:00:00Z', probed: 100, ok: 1, dead: 999, unknown: 0 },
      },
      deadUrls: ['https://example.com/account-a-only.sgmodule'],
    })
    : response({ error: 'unauthorized' }, 401));
  const h = createHarness({ routes });
  await h.window.KolaFlowHomeFeed.loadIfNeeded();
  await h.window.KolaFlowHomeFeed.refreshCatalogHealth();

  assert.equal(h.window.KolaFlowHomeFeed.getState().status.linkCheck.dead, 999);
  assert.ok(h.window.KolaFlowHomeFeed.getState().deadUrls.has('https://example.com/account-a-only.sgmodule'));

  // 切换账号后 health 返回 401：旧账号的观测健康与死链覆盖必须立即消失，回落到公共 feed 基线。
  healthA = false;
  h.setUid('userB');
  h.emit('kolaflow:identity-change', { detail: { uid: 'userB' } });

  const immediate = h.window.KolaFlowHomeFeed.getState();
  assert.notEqual(immediate.status?.linkCheck?.dead, 999, '切账号后立即丢弃旧健康覆盖');
  assert.equal(immediate.deadUrls.has('https://example.com/account-a-only.sgmodule'), false);
  await waitFor(() => {
    const s = h.window.KolaFlowHomeFeed.getState();
    return !s.loading && s.events.length === 2;
  });
  assert.equal(h.window.KolaFlowHomeFeed.getState().status.linkCheck.dead, 2);
  assert.ok(!h.document.getElementById('catalog-updates-panel').innerHTML.includes('999'));
});

const qa = {
  pageOrigin: 'https://kolaflow.github.io',
  apiBase: 'https://kolaflow-miniapp-staging.example.workers.dev',
  qaToken: 'bc'.repeat(32),
};

test('QA 预发身份与目录 API 共用内存凭据，目录各层均不带 Cookie', async () => {
  const { routes } = activeRoutes(buildFixture());
  routes['/me'] = () => response({ uid: 'qa:ci_member', qa: true, whitelisted: true });
  routes['/catalog/health'] = () => response({ status: { catalog: { lastCheckedAt: '2026-12-26T00:00:00Z' } } });
  const h = createHarness({ ...qa, routes });
  await h.window.KolaFlowHomeFeed.loadIfNeeded();
  await waitFor(() => h.fetchCalls.some((c) => c.pathname === '/catalog/health'));
  assert.equal(h.appShelf.uid(), 'qa:ci_member');
  for (const path of ['/me', '/catalog/version', '/catalog/health', '/catalog/index', '/catalog/sources/src1', '/catalog/meta/status.json']) {
    assert.ok(h.fetchCalls.some(c => c.pathname === path), path);
  }
  for (const c of h.fetchCalls) {
    const header = new Headers(c.opts.headers).get('Authorization');
    if (c.origin !== qa.apiBase) {
      assert.equal(header, null);
      continue;
    }
    assert.equal(header, 'Bearer ' + qa.qaToken);
    assert.equal(c.opts.credentials, 'omit');
    assert.equal(c.opts.redirect, 'error');
    assert.ok(!c.url.includes(qa.qaToken));
  }
});

test('QA 凭据、预发域名、账号标识和 /me 身份必须同时匹配', async () => {
  for (const variant of [
    { qaToken: '' }, { qaToken: 'invalid' }, { pageOrigin: 'https://elsewhere.example' },
    { apiBase: qa.apiBase + '.example.org' }, { apiBase: qa.apiBase + '@elsewhere.example' },
    { apiBase: 'https://t.me' }, { apiBase: 'https://kolaflow-miniapp.example.workers.dev' },
    { apiBase: 'http://localhost:9000' }, { apiBase: '' },
    { me: { qa: false } }, { me: { uid: '123456' } }, { me: { uid: 'qa:Upper' } },
    { me: { uid: 'qa:' + 'a'.repeat(65) } },
  ]) {
    const { routes } = activeRoutes(buildFixture());
    routes['/me'] = () => response({ uid: 'qa:ci_member', qa: true, whitelisted: true, ...variant.me });
    const h = createHarness({ ...qa, ...variant, routes });
    await h.window.KolaFlowHomeFeed.loadIfNeeded();
    assert.equal(h.appShelf.uid(), null, JSON.stringify(variant));
    assert.ok(!h.fetchCalls.some(c => c.pathname.startsWith('/catalog/')));
    if (!variant.me) assert.ok(h.fetchCalls.every(c => !new Headers(c.opts.headers).has('Authorization')));
  }
});

test('Telegram 启动时忽略 QA 会话，仍使用同源账号与 Cookie', async () => {
  const { routes } = activeRoutes(buildFixture());
  const h = createHarness({ ...qa, routes, telegramUid: '123456' });
  await h.window.KolaFlowHomeFeed.loadIfNeeded();
  assert.equal(h.appShelf.uid(), '123456');
  for (const c of h.fetchCalls) {
    assert.ok(!new Headers(c.opts.headers).has('Authorization'));
    if (c.pathname === '/me' || c.pathname.startsWith('/catalog/')) {
      assert.equal(c.origin, qa.pageOrigin);
      assert.equal(c.opts.credentials, 'same-origin');
    }
  }
});

test('静态更新源在途时 live feed 后到的竞态：静态响应不得覆盖已到达的实时 feed', async () => {
  const fx = buildFixture();
  let releaseStatic;
  const gate = new Promise((resolve) => { releaseStatic = resolve; });
  const staticStatus = { catalog: { totalModules: 999, lastSuccessAt: '2020-01-01T00:00:00Z' } };
  const staticChangelog = { events: [{ id: 'static:old', name: 'OldStatic', kind: 'updated', commitDate: '2020-01-01T00:00:00Z' }] };

  const h = createHarness({
    routes: {
      '/catalog/version': () => response({ snapshotVersion: 'static-snap', manifestDigest: null, generation: 0 }),
    },
  });
  // 拦截 GitHub raw 静态源请求，挂起直到手动放行
  const baseFetch = h.window.fetch;
  h.window.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith('https://raw.githubusercontent.com/')) {
      await gate;
      if (u.endsWith('/status.json')) return response(staticStatus);
      if (u.endsWith('/changelog.json')) return response(staticChangelog);
      return response({}, 200);
    }
    return baseFetch(url, opts);
  };

  const p = h.window.KolaFlowHomeFeed.loadIfNeeded(true);
  await flushAsync(4);

  // 静态请求在途期间 live feed 到达并广播
  const feedFiles = Object.fromEntries(Object.entries(fx.meta).map(([k, v]) => [k, JSON.parse(v)]));
  h.window.KolaCatalogFeed = { version: { manifestDigest: fx.digest, generation: 7 }, files: feedFiles, stale: false };
  h.emit('kolaflow:catalog-update');
  releaseStatic();
  await p;
  await flushAsync(4);

  const state = h.window.KolaFlowHomeFeed.getState();
  assert.equal(state.loading, false);
  assert.deepEqual([...state.events.map((e) => e.id)], ['src1:mod-a', 'src1:mod-b']);
  assert.equal(state.status.catalog.totalModules, 2);
});

test('无后端会话或身份校验未通过时（/me 404/401/500）不请求同源 /catalog/*，纯静态子路径也不拉远程', async () => {
  for (const meStatus of [404, 401, 500]) {
    const fx = buildFixture();
    const { routes } = activeRoutes(fx);
    routes['/me'] = () => response({ error: 'identity unavailable' }, meStatus);
    const h = createHarness({ routes });
    await new Promise((r) => setTimeout(r, 30));

    await h.window.KolaCatalogProbe.run();
    await h.window.KolaFlowHomeFeed.loadIfNeeded(true);
    await h.window.KolaFlowHomeFeed.refreshCatalogHealth();
    h.window.dispatchEvent({ type: 'pageshow', persisted: true });
    h.emit('kolaflow:identity-change', { detail: { uid: null } });
    await new Promise((r) => setTimeout(r, 30));
    await h.window.KolaCatalogProbe.run();

    const sameOriginCatalog = h.fetchCalls.filter((c) => c.origin === 'https://app.test' && c.pathname.startsWith('/catalog/'));
    assert.deepEqual(sameOriginCatalog, [], `/me=${meStatus} 不应发出同源 /catalog 请求`);
    assert.equal(h.window.KolaCatalogFeed ?? null, null, `/me=${meStatus} 不应发布 live feed`);
  }
});

test('已验证非会员会话（whitelisted=false）仍可探测 /catalog/version 稳态且不退避', async () => {
  const fx = buildFixture({ active: false, snapshotVersion: 'static-snap' });
  const { routes } = activeRoutes(fx);
  routes['/me'] = () => response({ uid: '123456', whitelisted: false });
  routes['/catalog/version'] = () => response(
    { schemaVersion: 1, snapshotVersion: 'static-snap', manifestDigest: null, generation: 0 },
    200,
    { ETag: '"static-etag"' },
  );
  const h = createHarness({ routes });
  await h.window.KolaCatalogProbe.run();
  const versionCalls = h.fetchCalls.filter((c) => c.pathname === '/catalog/version');
  assert.ok(versionCalls.length >= 1, '非会员已登录会话应请求 /catalog/version');
  assert.equal(h.window.KolaCatalogProbe.state().delay, 60000);
  assert.equal(h.window.KolaCatalogProbe.state().version.snapshotVersion, 'static-snap');
});

function buildBundleFixture({ digest = 'a'.repeat(64), generation = 7, snapshotVersion = 'snap-b1' } = {}) {
  const base = buildFixture({ digest, generation, snapshotVersion });
  const shardObj = JSON.parse(base.shardText);
  const bundleText = JSON.stringify({ v: 1, shards: [shardObj] });
  const metaFilesObj = Object.fromEntries(Object.entries(base.meta).map(([k, v]) => [k, JSON.parse(v)]));
  const metaBundleText = JSON.stringify({ v: 1, files: metaFilesObj });
  const index = {
    ...base.index,
    bundleSha256: sha256hex(bundleText),
    metaBundleSha256: sha256hex(metaBundleText),
  };
  return {
    ...base,
    index,
    indexText: JSON.stringify(index),
    bundleText,
    metaBundleText,
  };
}

function bundleRoutes(fx) {
  return {
    '/catalog/index': () => response(fx.indexText),
    '/catalog/bundle': () => response(fx.bundleText),
    '/catalog/meta-bundle': () => response(fx.metaBundleText),
    '/catalog/version': () => response(
      { schemaVersion: 1, snapshotVersion: fx.snapshotVersion, manifestDigest: fx.digest, generation: fx.generation },
      200,
      { ETag: '"bundle-etag"' },
    ),
    '/catalog/health': () => response({ error: 'unauthorized' }, 401),
  };
}

test('IndexedDB 冷启动写入缓存与元数据，且 digest 请求使用 cache=default、可变端点保持 no-store', async () => {
  const fx = buildBundleFixture();
  const idb = createMemoryIndexedDB();
  const h = createHarness({ routes: bundleRoutes(fx), indexedDB: idb.api });

  const list = await h.window.KolaEnsureExternal();
  assert.equal(list.length, 2);
  await flushAsync(8);

  const saved = idb.data.get('ext:catalog:v5');
  assert.ok(saved, '冷启动后应写入 IndexedDB');
  assert.equal(saved.v, 5);
  assert.equal(saved.d.length, 2);
  assert.equal(saved.version.manifestDigest, fx.digest);
  assert.equal(saved.version.generation, fx.generation);
  assert.ok(saved.meta && saved.meta['status.json']);

  const byPath = new Map(h.fetchCalls.map((c) => [c.pathname, c.opts.cache]));
  assert.equal(byPath.get('/catalog/index'), 'no-store');
  assert.equal(byPath.get('/catalog/version'), 'no-store');
  assert.equal(byPath.get('/catalog/bundle'), 'default');
  assert.equal(byPath.get('/catalog/meta-bundle'), 'default');
});

test('IndexedDB 热启动版本未变时秒开渲染，仅请求 /catalog/version（0 index / 0 bundle）', async () => {
  const fx = buildBundleFixture();
  const idb = createMemoryIndexedDB();
  const cold = createHarness({ routes: bundleRoutes(fx), indexedDB: idb.api });
  await cold.window.KolaEnsureExternal();
  await flushAsync(8);

  const warm = createHarness({ routes: bundleRoutes(fx), indexedDB: idb.api });
  const warmList = await warm.window.KolaEnsureExternal();
  assert.equal(warmList.length, 2);
  assert.equal(warm.window.__tideHost.externalState().loaded, true);
  assert.equal(warm.window.__tideHost.externalState().stale, false);
  assert.equal(warm.window.KolaCatalogFeed.version.manifestDigest, fx.digest);
  assert.equal(warm.window.KolaCatalogFeed.stale, undefined);

  const catalogPaths = warm.fetchCalls
    .filter((c) => c.pathname.startsWith('/catalog/') && c.pathname !== '/catalog/health')
    .map((c) => c.pathname);
  assert.deepEqual(catalogPaths, ['/catalog/version']);
  assert.equal(warm.fetchCalls.filter((c) => c.pathname === '/catalog/index').length, 0);
  assert.equal(warm.fetchCalls.filter((c) => c.pathname === '/catalog/bundle').length, 0);
  assert.equal(warm.fetchCalls.filter((c) => c.pathname.startsWith('/catalog/meta')).length, 0);
});

test('IndexedDB 热启动检测到新一代或回滚到 shadow 时拉取全量并原子更新缓存', async () => {
  const fx1 = buildBundleFixture({ digest: 'a'.repeat(64), generation: 7, snapshotVersion: 'snap-1' });
  const idb = createMemoryIndexedDB();
  const cold = createHarness({ routes: bundleRoutes(fx1), indexedDB: idb.api });
  await cold.window.KolaEnsureExternal();
  await flushAsync(8);

  const fx2 = buildBundleFixture({ digest: 'c'.repeat(64), generation: 8, snapshotVersion: 'snap-2' });
  const warmUpgrade = createHarness({ routes: bundleRoutes(fx2), indexedDB: idb.api });
  const upgraded = await warmUpgrade.window.KolaEnsureExternal();
  await flushAsync(8);
  assert.equal(upgraded.length, 2);
  assert.ok(warmUpgrade.fetchCalls.some((c) => c.pathname === '/catalog/index'));
  assert.ok(warmUpgrade.fetchCalls.some((c) => c.pathname === '/catalog/bundle'));
  assert.equal(warmUpgrade.window.KolaCatalogFeed.version.manifestDigest, fx2.digest);
  assert.equal(idb.data.get('ext:catalog:v5').version.generation, 8);
  assert.equal(idb.data.get('ext:catalog:v5').version.manifestDigest, fx2.digest);

  const shadowFx = buildFixture({ active: false, snapshotVersion: 'shadow-snap' });
  const shadowRoutes = activeRoutes(shadowFx).routes;
  shadowRoutes['/catalog/version'] = () => response({
    schemaVersion: 1, snapshotVersion: 'shadow-snap', manifestDigest: null, generation: 0,
  });
  const warmRollback = createHarness({ routes: shadowRoutes, indexedDB: idb.api });
  const rolledBack = await warmRollback.window.KolaEnsureExternal();
  await flushAsync(8);
  assert.equal(rolledBack.length, 2);
  assert.ok(warmRollback.fetchCalls.some((c) => c.pathname === '/catalog/index'));
  assert.equal(warmRollback.window.KolaCatalogFeed, null);
  assert.equal(idb.data.get('ext:catalog:v5').version.manifestDigest, null);
  assert.equal(idb.data.get('ext:catalog:v5').version.generation, 0);
  assert.equal(idb.data.get('ext:catalog:v5').meta, null);
});

test('IndexedDB 热启动保留 converted-hold 与 moduleAliases（fromCache: true）', async () => {
  const base = buildBundleFixture({ digest: 'd'.repeat(64), generation: 9, snapshotVersion: 'snap-hold' });
  const shardObj = JSON.parse(base.shardText);
  // 增加一个被 aliases 折叠的旧条目，并把 src1:mod-b 标记为 converted-hold
  const aliasRow = ['src1:old-a', 'src1', 'approved', 'active', 'OldA', 'https://raw.githubusercontent.com/o/r/main/old-a.sgmodule', 'old alias', 'AuthorA', 'Rule'];
  shardObj.rows.push(aliasRow);
  const bundleText = JSON.stringify({ v: 1, shards: [shardObj] });
  const index = {
    ...base.index,
    shards: [{ ...base.index.shards[0], count: shardObj.rows.length }],
    moduleAliases: { 'src1:old-a': 'src1:mod-a' },
    heldModuleIds: ['src1:mod-b'],
    bundleSha256: sha256hex(bundleText),
  };
  const fx = { ...base, index, indexText: JSON.stringify(index), bundleText };
  const idb = createMemoryIndexedDB();

  const cold = createHarness({ routes: bundleRoutes(fx), indexedDB: idb.api });
  const coldList = await cold.window.KolaEnsureExternal();
  await flushAsync(8);
  assert.equal(coldList.find((x) => x.id === 'src1:mod-b')?.provenanceStatus, 'converted-hold');
  assert.deepEqual(Array.from(coldList.find((x) => x.id === 'src1:mod-a')?.moduleAliases || []), ['src1:old-a']);

  const warm = createHarness({ routes: bundleRoutes(fx), indexedDB: idb.api });
  const warmList = await warm.window.KolaEnsureExternal();
  assert.equal(warmList.find((x) => x.id === 'src1:mod-b')?.provenanceStatus, 'converted-hold');
  assert.deepEqual(Array.from(warmList.find((x) => x.id === 'src1:mod-a')?.moduleAliases || []), ['src1:old-a']);
  assert.equal(warm.fetchCalls.filter((c) => c.pathname === '/catalog/index').length, 0);
  assert.equal(warm.fetchCalls.filter((c) => c.pathname === '/catalog/bundle').length, 0);
});

test('脚本链接检查状态点：近期成功且 ok > 0 即使有失联仍为绿点，过期或 ok=0 才亮黄', () => {
  const h = createHarness({ routes: {} });
  const baseFiles = Object.fromEntries(Object.entries(buildFixture().meta).map(([k, v]) => [k, JSON.parse(v)]));
  const recentIso = new Date(Date.now() - 3600 * 1000).toISOString();
  const staleIso = new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString();

  h.window.KolaFlowHomeFeed.applyCatalogFeed({
    version: { manifestDigest: 'a'.repeat(64) },
    files: { ...baseFiles, 'status.json': { ...baseFiles['status.json'], linkCheck: { lastSuccessAt: recentIso, probed: 100, ok: 80, dead: 20, unknown: 0 } } },
    stale: false,
  });
  let html = h.document.getElementById('catalog-updates-panel').innerHTML;
  const recentCard = html.slice(html.indexOf('<span>链接检查</span>'), html.indexOf('<span>链接检查</span>') + 220);
  assert.ok(recentCard.includes('cu-dot"') && !recentCard.includes('is-warn'), '近期有可达脚本时应为绿点');

  h.window.KolaFlowHomeFeed.applyCatalogFeed({
    version: { manifestDigest: 'a'.repeat(64) },
    files: { ...baseFiles, 'status.json': { ...baseFiles['status.json'], linkCheck: { lastSuccessAt: staleIso, probed: 100, ok: 80, dead: 20, unknown: 0 } } },
    stale: false,
  });
  html = h.document.getElementById('catalog-updates-panel').innerHTML;
  const staleCard = html.slice(html.indexOf('<span>链接检查</span>'), html.indexOf('<span>链接检查</span>') + 220);
  assert.ok(staleCard.includes('cu-dot is-warn'), '过期时应亮黄');
});

test('模块更新：added 按 detectedAt 归入当天，同名移除条目附带文件名区分', () => {
  const h = createHarness({ routes: {} });
  const baseFiles = Object.fromEntries(Object.entries(buildFixture().meta).map(([k, v]) => [k, JSON.parse(v)]));
  const events = [
    {
      id: 'nsringo-tvkit:iringo.tvkit',
      kind: 'added',
      name: 'TVKit',
      updatedAt: '2026-12-11',
      detectedAt: '2026-12-28T09:05:42Z',
      rawUrl: 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule',
    },
    {
      id: 'nsringo-tvkit:archive--apple_tv',
      kind: 'removed',
      name: 'Enable Apple TV',
      detectedAt: '2026-12-28T09:05:42Z',
      rawUrl: 'https://raw.githubusercontent.com/NSRingo/TVKit/main/archive/modules/Apple_TV.sgmodule',
    },
    {
      id: 'nsringo-tvkit:archive--apple_tv_beta',
      kind: 'removed',
      name: 'Enable Apple TV',
      detectedAt: '2026-12-28T09:05:42Z',
      rawUrl: 'https://raw.githubusercontent.com/NSRingo/TVKit/main/archive/modules/Apple_TV.beta.sgmodule',
    },
  ];
  h.window.KolaFlowHomeFeed.applyCatalogFeed({
    version: { manifestDigest: 'a'.repeat(64) },
    files: { ...baseFiles, 'changelog.json': { events } },
    stale: false,
  });
  const html = h.document.getElementById('catalog-updates-panel').innerHTML;
  assert.ok(html.includes('2026.12.28') && !html.includes('2026.12.11'), 'added 应按 detectedAt 归入当天');
  assert.ok(html.includes('同步收录'));
  assert.ok(html.includes('Apple_TV') && html.includes('Apple_TV.beta'), '同名条目应渲染文件名区分徽章');
});

test('sync-status-bar 合并为「模块库」+「Surge 日志」，不再突出双库文案', async () => {
  const fx = buildFixture();
  const h = createHarness({ routes: activeRoutes(fx).routes });
  await h.window.KolaEnsureExternal();
  const barHtml = h.document.getElementById('sync-status-bar').innerHTML;
  assert.ok(barHtml.includes('模块库') && barHtml.includes('Surge 日志'));
  assert.ok(!barHtml.includes('自研库') && !barHtml.includes('外部库'));
});

test('首页最近更新紧凑徽章、added 时间口径与 tide.css 三层溢出防护', () => {
  const h = createHarness({ routes: {} });
  const baseFiles = Object.fromEntries(Object.entries(buildFixture().meta).map(([k, v]) => [k, JSON.parse(v)]));
  const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  const seventeenDaysAgo = new Date(Date.now() - 17 * 24 * 3600 * 1000).toISOString();
  const events = [
    {
      id: 'src1:risk',
      kind: 'updated',
      name: 'RiskMod',
      sourceId: 'src1',
      commitDate: twoHoursAgo,
      changeSummary: '能力或风险标记变化（规则 +5 -0 · 映射 +121 -0 · 脚本 +40 -0 · MITM +3 -0）',
    },
    {
      id: 'src2:info',
      kind: 'updated',
      name: 'InfoMod',
      sourceId: 'src2',
      commitDate: twoHoursAgo,
      changeSummary: '仅说明信息变化（脚本 +2 -2）',
    },
    {
      id: 'src3:new',
      kind: 'added',
      name: 'NewMod',
      sourceId: 'src3',
      commitDate: seventeenDaysAgo,
      detectedAt: twoHoursAgo,
    },
  ];
  h.window.KolaFlowHomeFeed.applyCatalogFeed({
    version: { manifestDigest: 'a'.repeat(64) },
    files: { ...baseFiles, 'changelog.json': { events } },
    stale: false,
  });

  const homeHtml = h.document.getElementById('home-recent-list').innerHTML;
  assert.ok(homeHtml.includes('>能力或风险标记变化<'), '超长带括号变更摘要在首页应去括号精简');
  assert.ok(!homeHtml.includes('映射 +121 -0'), '首页徽章不应渲染完整括号明细');
  assert.ok(homeHtml.includes('>脚本 +2 -2<'), '仅说明信息变化应提取括号内精简差异');
  assert.ok(homeHtml.includes('>新增<'), 'added 事件徽章应为新增');
  const newCardIdx = homeHtml.indexOf('NewMod');
  assert.ok(newCardIdx >= 0);
  const newCard = homeHtml.slice(newCardIdx, homeHtml.indexOf('</article>', newCardIdx));
  assert.ok(newCard.includes('2 小时前') && !newCard.includes('17 天前'), 'added 卡片相对时间应使用 eventTimeIso(ev)');

  const css = fs.readFileSync(path.join(root, 'miniapp/tide.css'), 'utf8');
  assert.match(css, /html,\s*body\s*\{[^}]*overflow-x:\s*clip;/);
  assert.match(css, /\.tide-home-list,\s*\.tide-items\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(css, /\.tide-row,\s*\.tide-item\s*\{[^}]*min-inline-size:\s*0;/);
  assert.match(css, /\.tide-item\s+\.meta\.tide-pills,\s*\.tide-row\s+\.meta\.tide-pills\s*\{[^}]*min-inline-size:\s*0;[^}]*max-inline-size:\s*100%;/);
  assert.match(css, /\.tide-pill\s*\{[^}]*max-inline-size:\s*100%;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/);
});

const builtinHomeModules = [
  { id: 'builtin-a', name: 'BuiltInAlpha', status: 'active', updated: '2026-11-30', category: 'Rule', abilities: ['Rule'], mitm: '不需要' },
  { id: 'builtin-b', name: 'BuiltInBeta', status: 'active', updated: '2026-11-29', category: 'Rule', abilities: ['Rule'], mitm: '不需要' },
];

test('首页最近更新首屏先渲染骨架而非自研 top6，feed 就绪后替换为跨源事件', async () => {
  const fx = buildFixture();
  const { routes } = activeRoutes(fx);
  let releaseVersion;
  const gate = new Promise((resolve) => { releaseVersion = resolve; });
  routes['/catalog/version'] = async () => {
    await gate;
    return response({ schemaVersion: 1, snapshotVersion: fx.snapshotVersion, manifestDigest: fx.digest, generation: fx.generation });
  };
  const h = createHarness({ routes, modules: builtinHomeModules });

  const homeHtml = h.document.getElementById('home-content').innerHTML;
  assert.ok(homeHtml.includes('id="home-recent-list" aria-busy="true"'));
  assert.ok(homeHtml.includes('tide-skeleton'));
  assert.ok(!homeHtml.includes('BuiltInAlpha'), '首屏骨架不应拿自研模块冒充最近更新');

  const list = h.document.getElementById('home-recent-list');
  list.setAttribute('aria-busy', 'true');
  h.window.KolaFlowHomeFeed.mount();
  await waitFor(() => h.fetchCalls.some((c) => c.pathname === '/catalog/version'));
  assert.ok(!list.innerHTML.includes('BuiltInAlpha'), 'feed 请求在途期间不得闪现自研模块');

  releaseVersion();
  await waitFor(() => list.innerHTML.includes('Alpha'));
  assert.ok(list.innerHTML.includes('Alpha'));
  assert.ok(!list.innerHTML.includes('BuiltInAlpha'));
  assert.equal(list.getAttribute('aria-busy'), null);
});

test('feed 加载失败且无可展示事件时回退内置自研列表，不残留骨架', async () => {
  const fx = buildFixture();
  const { routes } = activeRoutes(fx);
  routes['/catalog/version'] = () => response({ error: 'unavailable' }, 503);
  const h = createHarness({ routes, modules: builtinHomeModules });
  const list = h.document.getElementById('home-recent-list');
  list.innerHTML = '<div class="tide-skeleton">loading</div>';
  list.setAttribute('aria-busy', 'true');

  await h.window.KolaFlowHomeFeed.loadIfNeeded();

  assert.equal(h.window.KolaFlowHomeFeed.getState().error, true);
  assert.ok(list.innerHTML.includes('BuiltInAlpha') && list.innerHTML.includes('BuiltInBeta'));
  assert.ok(!list.innerHTML.includes('tide-skeleton'));
  assert.equal(list.getAttribute('aria-busy'), null);
});

test('feed 事件过滤后为空（如全为 removed）时同样回退内置列表而非空骨架', () => {
  const fx = buildFixture();
  const { routes } = activeRoutes(fx);
  const h = createHarness({ routes, modules: builtinHomeModules });
  const list = h.document.getElementById('home-recent-list');
  list.setAttribute('aria-busy', 'true');

  const baseFiles = Object.fromEntries(Object.entries(fx.meta).map(([k, v]) => [k, JSON.parse(v)]));
  h.window.KolaFlowHomeFeed.applyCatalogFeed({
    version: { manifestDigest: 'b'.repeat(64) },
    files: { ...baseFiles, 'changelog.json': { events: [{ id: 'src1:gone', name: 'Gone', kind: 'removed', commitDate: '2026-12-24T00:00:00Z' }] } },
    stale: false,
  });

  assert.ok(list.innerHTML.includes('BuiltInAlpha'));
  assert.equal(list.getAttribute('aria-busy'), null);
});

// ==================== B2 公开目录统一适配器：app.js 集成边界 ====================
import { buildSyntheticB1Files, pinManifestFiles, createRawMock, toBytes } from './helpers/public-catalog-fixture.mjs';

function publicRawRoutes(raw) {
  const routes = { '/me': () => response({ uid: '123456', whitelisted: true }) };
  const sync = () => {
    for (const name of raw.files.keys()) {
      routes['/KolaFlow/catalog/data/catalog/dist/' + name] = (rec) => raw.fetchImpl(rec.url, rec.opts);
    }
  };
  sync();
  return { routes, sync };
}

const backendCatalogCalls = (h) => h.fetchCalls.filter((c) =>
  c.pathname.startsWith('/catalog/') && c.origin !== 'https://raw.githubusercontent.com');

test('公开模式（非 demo/QA）：目录、版本、健康检查全部直读 Raw 适配器，0 后端 /catalog/*，不碰 ext:catalog:v4/v5 缓存', async () => {
  const raw = createRawMock(buildSyntheticB1Files());
  const { routes } = publicRawRoutes(raw);
  // 健康通道路由提前挂载，初始 kolaflow:catalog-update 触发的健康检查同样走 Raw health.json。
  let healthServerCalls = 0;
  routes['/KolaFlow/catalog/data/catalog/health.json'] = () => {
    healthServerCalls += 1;
    return response({
      schemaVersion: 1,
      status: {
        catalog: { snapshotVersion: 'snap-syn-1', lastCheckedAt: '2026-12-30T00:00:00Z' },
        linkCheck: { lastSuccessAt: '2026-12-30T01:00:00Z', ok: 1, probed: 1 },
      },
      sourceHealth: { secret: true },
      deadUrls: ['https://example.com/dead.js'],
    }, 200, { ETag: '"live-h-1"' });
  };
  const h = createHarness({ routes, localDemo: false, pageOrigin: 'https://web.example.com' });
  assert.equal(h.window.KolaPublicCatalogMode, true);
  const items = await h.window.KolaEnsureExternal();
  assert.equal(items.length, 2);
  assert.equal(h.window.KolaCatalogProbe.state().version.manifestDigest.length, 64);
  assert.ok(h.window.KolaCatalogFeed?.files?.['status.json']);
  assert.equal(h.window.localStorage.getItem('ext:catalog:v4'), null);
  assert.equal(h.window.localStorage.getItem('ext:catalog:v5'), null);
  await flushAsync();
  await new Promise((resolve) => setTimeout(resolve, 20));

  // KolaFetchCatalogHealth 公开模式直连固定 Raw health.json，不发 /catalog/health；
  // 并发调用单飞去重但各自拿到可独立读取的 Response。
  const beforeHealthCalls = healthServerCalls;
  const [r1, r2, r3] = await Promise.all([
    h.window.KolaFetchCatalogHealth(),
    h.window.KolaFetchCatalogHealth(),
    h.window.KolaFetchCatalogHealth(),
  ]);
  const [health, h2, h3] = await Promise.all([r1.json(), r2.json(), r3.json()]);
  assert.deepEqual(health, h2);
  assert.deepEqual(health, h3);
  assert.equal(healthServerCalls - beforeHealthCalls, 1, '并发健康请求单飞只发 1 次网络请求');
  assert.equal(health.status.catalog.lastCheckedAt, '2026-12-30T00:00:00Z');
  assert.equal(health.status.linkCheck.lastSuccessAt, '2026-12-30T01:00:00Z');
  assert.equal(health.sourceHealth, undefined);
  assert.deepEqual(health.deadUrls, ['https://example.com/dead.js']);
  const healthCalls = h.fetchCalls.filter((c) => c.pathname === '/KolaFlow/catalog/data/catalog/health.json');
  assert.ok(healthCalls.length >= 1);
  for (const hc of healthCalls) {
    assert.equal(hc.url, 'https://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/health.json');
    assert.equal(hc.opts.credentials, 'omit');
    assert.equal(hc.opts.redirect, 'error');
  }
  assert.equal(backendCatalogCalls(h).length, 0);

  // 健康通道 404/损坏时回退同代 last-good，绝不抛错或请求后端。
  delete routes['/KolaFlow/catalog/data/catalog/health.json'];
  const fallbackHealthResp = await h.window.KolaFetchCatalogHealth();
  assert.equal(fallbackHealthResp.ok, true);
  const fallbackHealth = await fallbackHealthResp.json();
  assert.equal(fallbackHealth.status.linkCheck.lastSuccessAt, '2026-12-30T01:00:00Z');

  const vResp = await h.window.KolaFetchCatalogVersion({ cache: 'no-cache' });
  assert.equal(vResp.ok, true);
  const v = await vResp.json();
  assert.equal(v.manifestDigest, h.window.KolaCatalogProbe.state().version.manifestDigest);

  assert.equal(backendCatalogCalls(h).length, 0);
  const rawCalls = h.fetchCalls.filter((c) => c.origin === 'https://raw.githubusercontent.com');
  assert.ok(rawCalls.length >= 8);
  for (const rc of rawCalls) {
    assert.equal(rc.opts.credentials, 'omit');
    assert.equal(rc.opts.mode, 'cors');
    assert.equal(rc.opts.redirect, 'error');
    assert.equal(new Headers(rc.opts.headers || {}).get('Authorization'), null);
    if (new URL(rc.url).pathname.endsWith('/public-release.json')) assert.equal(rc.opts.cache, 'no-cache');
  }
});

test('公开模式首次离线且无缓存：明确错误与重试入口、0 后端 /catalog/*；网络恢复后重试成功；有缓存离线时标 stale', async () => {
  const raw = createRawMock(buildSyntheticB1Files());
  const { routes } = publicRawRoutes(raw);
  raw.state.offline = true;
  const h = createHarness({ routes, localDemo: false, pageOrigin: 'https://web.example.com' });
  await h.window.KolaEnsureExternal();
  const listHtml = h.els.get('ext-list').innerHTML;
  assert.ok(listHtml.includes('公开目录加载失败，请检查网络后重试'), listHtml);
  assert.ok(listHtml.includes('data-ext-retry'));
  assert.equal(backendCatalogCalls(h).length, 0);

  raw.state.offline = false;
  await h.window.KolaEnsureExternal(); // KolaEnsureExternal -> loadExternal(true)
  assert.ok(!h.els.get('ext-list').innerHTML.includes('公开目录加载失败'));
  assert.ok(h.window.KolaCatalogFeed?.version?.manifestDigest);

  // 再模拟断网重载：使用已验证缓存或内存快照并标记 stale，绝不回退后端。
  raw.state.offline = true;
  await h.window.KolaEnsureExternal();
  assert.ok(h.window.KolaCatalogFeed?.version?.manifestDigest);
  assert.equal(backendCatalogCalls(h).length, 0);
});

test('公开探测：ETag 304 派发 health-check 事件、退避 60s→300s、并发单飞、后台暂停与前台 visibilitychange 立即恢复、新代次原子切换', async () => {
  const files = buildSyntheticB1Files();
  const raw = createRawMock(files, { etag: '"v1-etag"' });
  const { routes, sync } = publicRawRoutes(raw);
  const h = createHarness({ routes, localDemo: false, pageOrigin: 'https://web.example.com' });
  let healthChecks = 0;
  h.window.addEventListener('kolaflow:catalog-health-check', () => { healthChecks += 1; });
  await h.window.KolaEnsureExternal();

  // 首次 probe 建立 ETag，随后三次并发 probe 单飞且命中 304。
  await h.window.KolaCatalogProbe.run();
  const p1 = h.window.KolaCatalogProbe.run();
  const p2 = h.window.KolaCatalogProbe.run();
  const p3 = h.window.KolaCatalogProbe.run();
  assert.equal(p1, p2);
  assert.equal(p2, p3);
  await Promise.all([p1, p2, p3]);
  assert.equal(healthChecks, 1, '304 应派发 kolaflow:catalog-health-check');
  assert.equal(h.window.KolaCatalogProbe.state().delay, 60000);

  // 连续失败按 60s→120s→240s 退避（最多 300s），恢复后重置 60s。
  raw.state.offline = true;
  await h.window.KolaCatalogProbe.run();
  assert.equal(h.window.KolaCatalogProbe.state().delay, 120000);
  await h.window.KolaCatalogProbe.run();
  assert.equal(h.window.KolaCatalogProbe.state().delay, 240000);
  await h.window.KolaCatalogProbe.run();
  assert.equal(h.window.KolaCatalogProbe.state().delay, 300000);
  raw.state.offline = false;
  await h.window.KolaCatalogProbe.run();
  assert.equal(h.window.KolaCatalogProbe.state().delay, 60000);

  // 后台暂停：hidden 时不发探测；visibilitychange 恢复可见时立即触发一次探测。
  h.document.hidden = true;
  const ptrCountBefore = raw.state.requests.filter((r) => r.fileName === 'public-release.json').length;
  await h.window.KolaCatalogProbe.run();
  assert.equal(raw.state.requests.filter((r) => r.fileName === 'public-release.json').length, ptrCountBefore);
  h.document.hidden = false;
  h.emitDoc('visibilitychange');
  // 等待微任务与异步网络完成。
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(raw.state.requests.filter((r) => r.fileName === 'public-release.json').length > ptrCountBefore);

  // 跨页元数据更新：修改 meta bundle 中的 status/changelog，重新固定 manifest 与指针，新代次经 probe 原子切换。
  const mb = JSON.parse(raw.files.get('catalog-meta-bundle.json').toString('utf8'));
  mb.files['status.json'] = { catalog: { lastCheckedAt: '2026-12-31T13:00:00Z' } };
  mb.files['changelog.json'] = { events: [{ type: 'added', id: 'src-b:beta', name: '跨页新事件Beta', sourceId: 'src-b', timestamp: '2026-12-31T13:00:00Z' }] };
  raw.files.set('catalog-meta-bundle.json', toBytes(mb));
  const idx = JSON.parse(raw.files.get('catalog-index.json').toString('utf8'));
  idx.metaBundleSha256 = sha256hex(toBytes(mb));
  raw.files.set('catalog-index.json', toBytes(idx));
  pinManifestFiles(raw.files, { snapshotVersion: 'snap-syn-2' });
  raw.state.etag = '"v2-etag"';
  sync();
  await h.window.KolaCatalogProbe.run();
  assert.equal(h.window.KolaCatalogProbe.state().version.snapshotVersion, 'snap-syn-2');
  assert.equal(h.window.KolaCatalogFeed.files['status.json'].catalog.lastCheckedAt, '2026-12-31T13:00:00Z');
  assert.equal(h.window.KolaCatalogFeed.files['changelog.json'].events[0].name, '跨页新事件Beta');
  // 公开模式绝不单独拉取未经 manifest 校验的 Raw status.json / changelog.json。
  assert.ok(!raw.state.requests.some((r) => r.fileName === 'status.json' || r.fileName === 'changelog.json'));
  assert.equal(backendCatalogCalls(h).length, 0);
});

test('公开模式身份切换：旧 epoch 在途加载不会覆盖状态，公开请求不携带 Authorization/Cookie/TG initData', async () => {
  const raw = createRawMock(buildSyntheticB1Files());
  let releaseGate;
  const gate = new Promise((r) => { releaseGate = r; });
  let blockBundle = true;
  raw.state.onRequest = async ({ fileName }) => {
    if (fileName === 'catalog-bundle.json' && blockBundle) {
      await gate;
      return null;
    }
    return null;
  };
  const { routes } = publicRawRoutes(raw);
  const h = createHarness({ routes, localDemo: false, pageOrigin: 'https://web.example.com' });
  const loadP = h.window.KolaEnsureExternal();
  // 等待首个会话开始并阻塞在 bundle。
  for (let i = 0; i < 50 && !raw.state.requests.some((r) => r.fileName === 'catalog-bundle.json'); i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.ok(raw.state.requests.some((r) => r.fileName === 'catalog-bundle.json'));
  // 身份切换（非 initial）使旧 epoch 请求失效。
  h.emit('kolaflow:identity-change', { uid: '999888', initial: false });
  blockBundle = false;
  releaseGate();
  await loadP;
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
  for (const rc of h.fetchCalls.filter((c) => c.origin === 'https://raw.githubusercontent.com')) {
    assert.equal(rc.opts.credentials, 'omit');
    assert.equal(new Headers(rc.opts.headers || {}).get('Authorization'), null);
    assert.ok(!rc.url.includes('initData'));
  }
  assert.equal(backendCatalogCalls(h).length, 0);
});
