// 用户控制台与公开页面静态边界测试（从私仓 miniapp-scripts.test.mjs 拆分出的用户端用例）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const miniappDir = path.join(root, 'miniapp');

function makeEl() {
  return {
    innerHTML: '', hidden: false, textContent: '', className: '', id: '', value: '', children: [], attrs: {}, listeners: {},
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'class') this.className = v; },
    getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...nodes) { this.children = [...nodes]; this.innerHTML = ''; },
    addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
    querySelector(sel) { this._q = this._q || {}; return (this._q[sel] ||= makeEl()); },
    querySelectorAll(sel) {
      this._qa = this._qa || {};
      if (this._qaHTML !== this.innerHTML) {
        this._qa = {};
        this._qaHTML = this.innerHTML;
      }
      if (sel === '[data-cl-tab]') {
        if (this._qa[sel]) return this._qa[sel];
        const attr = sel.slice(1, -1);
        const els = [...this.innerHTML.matchAll(new RegExp(attr + '="([^"]+)"', 'g'))].map((m) => {
          const el = makeEl();
          el.attrs[attr] = m[1];
          return el;
        });
        this._qa[sel] = els;
        return els;
      }
      return (this._qa[sel] ||= []);
    },
    focus() {}, contains() { return true; },
  };
}

function runScript(file, { search, me, extras = {}, fetchResponse, historyState, surgeVer = '' }) {
  const src = fs.readFileSync(path.join(miniappDir, file), 'utf8');
  const captured = { head: makeEl(), body: makeEl(), fetchCalls: [], alerts: [] };
  const byId = {};
  for (const id of ['dock', 'discover', 'role-badge']) byId[id] = makeEl();
  const mainEl = makeEl();
  const StubDate = class extends Date { static now() { return 0; } };
  const winListeners = {};
  const hrefInit = 'https://x/' + search;
  const locationObj = extras.location || { search, pathname: '/', href: hrefInit };
  const historyObj = extras.history || {
    state: historyState || null,
    backCalls: 0,
    pushCalls: [],
    back() { this.backCalls += 1; },
    pushState(st, _t, url) { this.state = st; this.pushCalls.push(String(url)); const u = new URL(String(url)); locationObj.search = u.search; locationObj.href = u.href; },
  };
  const global = {
    location: locationObj,
    history: historyObj,
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    dispatchEvent(ev) { for (const fn of (winListeners[ev.type] || [])) fn(ev); return true; },
    addEventListener(t, fn) { (winListeners[t] ||= []).push(fn); },
    removeEventListener(t, fn) { winListeners[t] = (winListeners[t] || []).filter((f) => f !== fn); },
    __kolaflowMe: me,
    Telegram: {
      WebApp: {
        initData: 'x',
        isVersionAtLeast: () => true,
        BackButton: { show() {}, hide() {}, onClick() {} },
        showPopup(_opts, cb) { if (cb) cb('ok'); }, disableVerticalSwipes() {}, enableVerticalSwipes() {},
      },
    },
    setTimeout: (fn) => { fn(); return 1; },
    Date: StubDate,
    confirm: () => true,
    crypto: { randomUUID: () => '12345678-1234-1234-1234-123456789abc' },
    fetch(target, init = {}) {
      captured.fetchCalls.push({ url: String(target), method: init.method || 'GET' });
      const resp = fetchResponse ? fetchResponse(String(target), init) : { ok: true, status: 200, json: async () => ({}) };
      return Promise.resolve(resp);
    },
    alert(msg) { captured.alerts.push(msg); },
    document: {
      head: captured.head,
      body: captured.body,
      documentElement: makeEl(),
      createElement: () => makeEl(),
      getElementById: (id) => (byId[id] || (byId[id] = makeEl())),
      querySelector: (sel) => (sel === 'main' ? mainEl : (sel === 'meta[name="surge-log-ver"]' && surgeVer ? { content: surgeVer } : null)),
      addEventListener() {},
    },
    ...extras,
  };
  global.window = global;
  const keys = Object.keys(global);
  new Function(...keys, src)(...keys.map((k) => global[k]));
  return { captured, byId, mainEl, global, winListeners, location: locationObj, history: historyObj };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('console：非 console 视图不激活', async () => {
  const { captured } = runScript('console-live.js', { search: '', me: { role: 'user' } });
  await tick();
  assert.strictEqual(captured.head.children.length, 0);
});

test('console：只读视图取真实数据、无本机操作或设备占位、零网络请求', async () => {
  const { captured, byId, mainEl } = runScript('console-live.js', {
    search: '?view=console',
    me: { role: 'user' },
    extras: {
      MODULES: [{ name: '示例去广告', version: 'v1.2.0' }, { name: '示例流量面板', version: 'v0.9.0' }],
      APP_VERSION: '4.0.0',
      APP_CHANGELOG: [{ version: '4.0.0', date: '2026-12-20', items: [] }],
      SURGE_LOG: { stable: [{ name: 'Surge Mac', versions: [{ version: '6.13.0', date: '2026年12月14日' }] }] },
    },
  });
  await tick();
  assert.strictEqual(captured.head.children.length, 1, '注入样式');
  assert.strictEqual(byId.dock.hidden, true, '隐藏 dock');
  assert.strictEqual(mainEl.hidden, true, '隐藏原主区');
  const html = captured.body.children[0].innerHTML;
  assert.ok(html.includes('只读'));
  assert.ok(html.includes('普通用户'), '显示服务端 role');
  assert.ok(html.includes('2 个自管模块'), '读真实模块数');
  assert.ok(html.includes('v4.0.0'), '读真实版本');
  assert.ok(html.includes('Surge Mac 6.13.0'), '读真实 Surge 版本');
  assert.match(html, /账号与版本/);
  assert.doesNotMatch(html, /本机桥|设备|在线|最近同步|Profile|检查更新|同步配置|运行诊断|清理本机缓存|立即应用/);
  assert.strictEqual(captured.fetchCalls.length, 0, '零网络请求');
});

test('console：离线切换分区和返回只使用已有会话与本地数据', async () => {
  for (const native of [false, true]) {
    const location = { search: '?view=console&lang=zh', href: 'https://x/?view=console&lang=zh#me' };
    let back;
    const BackButton = { show() {}, hide() {}, onClick(fn) { back = fn; } };
    const { captured } = runScript('console-live.js', {
      search: location.search,
      me: { role: 'user' },
      extras: {
        location,
        history: undefined,
        SURGE_LOG: { stable: [{ name: 'Surge Mac', versions: [{ version: '6.13.0', date: '2026年12月14日' }] }] },
        Telegram: native ? { WebApp: { initData: 'x', isVersionAtLeast: () => true, BackButton } } : undefined,
      },
    });
    await tick();
    const rootEl = captured.body.children[0];
    assert.equal(rootEl.className.includes('cl-native-back'), Boolean(native), '原生返回可用时标记避让类，非原生保留自研返回键');
    for (const [tab, expected] of [
      ['modules', '暂无自管模块数据'],
      ['logs', '暂无更新日志'],
      ['overview', '普通用户'],
    ]) {
      const button = rootEl.querySelectorAll('[data-cl-tab]').find((el) => el.getAttribute('data-cl-tab') === tab);
      button.listeners.click[0]();
      assert.ok(rootEl.innerHTML.includes(expected));
      assert.doesNotMatch(rootEl.innerHTML, /本机桥|设备状态|同步配置|运行诊断|立即应用/);
    }
    if (native) back();
    else rootEl.querySelector('#cl-back').listeners.click.at(-1)();
    assert.equal(location.href, 'https://x/?lang=zh#me');
    assert.equal(captured.fetchCalls.length, 0);
  }
});

test('console：离线且会话超时，保留原页面和导航', async () => {
  let now = 0;
  const { captured, byId, mainEl } = runScript('console-live.js', {
    search: '?view=console',
    extras: {
      Date: { now: () => now },
      setTimeout(fn, ms) { now += ms; fn(); },
    },
  });
  await tick();
  assert.equal(captured.body.children.length, 0);
  assert.equal(mainEl.hidden, false);
  assert.equal(byId.dock.hidden, false);
  assert.equal(captured.fetchCalls.length, 0);
});

test('控制台：/me 未成功时不接管页面', () => {
  const src = fs.readFileSync(path.join(miniappDir, 'console-live.js'), 'utf8');
  assert.match(src, /const me = await waitMe\(\);\s*if \(!me\) return;/);
  assert.doesNotMatch(src, /admin-console/);
});

test('控制台顶部避让 Telegram 原生返回栏安全区', () => {
  const src = fs.readFileSync(path.join(miniappDir, 'console-live.js'), 'utf8');
  assert.match(src, /max\(16px, env\(safe-area-inset-top\), var\(--tg-content-safe-area-inset-top, 0px\)\)/);
  assert.match(src, /\.cl-root\.cl-native-back \.cl-back \{ display: none; \}/);
});

test('控制台返回：删除 view 但保留其它查询参数与 hash', () => {
  const src = fs.readFileSync(path.join(miniappDir, 'console-live.js'), 'utf8');
  const exit = src.match(/function exitConsole\(\) \{[\s\S]*?\n  \}/);
  assert.ok(exit, '应统一返回逻辑');
  assert.match(exit[0], /new URL\(location\.href\)/);
  assert.match(exit[0], /searchParams\.delete\('view'\)/);
  assert.doesNotMatch(exit[0], /location\.pathname/, '不得丢弃 theme 等参数与 hash');
  assert.doesNotMatch(src, /location\.href = location\.pathname/, '原生返回也不得丢参数');
});

test('管理控制台已从公开仓库剥离：入口、脚本标签与样式均不存在', () => {
  const app = fs.readFileSync(path.join(miniappDir, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(miniappDir, 'index.html'), 'utf8');
  const template = fs.readFileSync(path.join(root, 'internal', 'artifact', 'index.template.html'), 'utf8');
  const css = fs.readFileSync(path.join(miniappDir, 'app.css'), 'utf8');
  for (const src of [app, html, template, css]) {
    assert.doesNotMatch(src, /admin-console/);
  }
  assert.strictEqual(fs.existsSync(path.join(miniappDir, 'admin-console.js')), false);
  assert.match(app, /id="user-console-entry"/, '普通用户仍有只读用户控制台入口');
  assert.match(app, /url\.searchParams\.set\('view', 'console'\)/);
  assert.match(css, /\n  \.console-entry \{/, '控制台入口样式位于组件层根作用域');
});

test('公开仓库不再硬编码生产 bot 或私仓地址', () => {
  const app = fs.readFileSync(path.join(miniappDir, 'app.js'), 'utf8');
  const index = fs.readFileSync(path.join(miniappDir, 'index.html'), 'utf8');
  for (const src of [app, index]) {
    assert.doesNotMatch(src, /t\.me\/kolaflow_bot/);
    assert.doesNotMatch(src, /BaiduriYe|KolaFlow-ops|kolaflow\.workers\.dev/);
  }
  assert.match(app, /links\.bot/, 'bot 链接应从 LINKS 配置读取');
  assert.doesNotMatch(app, /EXT_REMOTE_URL|son\.zhiaon\.top\/data\/modules\.json/, '不再保留历史外部源站实时兜底');
  const legacy = fs.readFileSync(path.join(miniappDir, 'modules-data.js'), 'utf8');
  assert.match(legacy, /window\.LINKS = \{ group: null, channel: null, group_id: null, channel_id: null, bot: "https:\/\/t\.me\/kolaflow_bot" \};/);
  assert.doesNotMatch(legacy, /workers\.dev|BaiduriYe|KolaFlow-ops/);
});

test('Tabler Icons：sprite 覆盖全部手写模板引用的 ti-*', () => {
  const sprite = fs.readFileSync(path.join(miniappDir, 'tabler-icons.svg'), 'utf8');
  const ids = new Set([...sprite.matchAll(/<symbol id="ti-([^"]+)"/g)].map((m) => m[1]));
  const refs = new Set();
  for (const file of ['index.html', 'app.js', 'explore.js']) {
    const src = fs.readFileSync(path.join(miniappDir, file), 'utf8');
    for (const m of src.matchAll(/tabler-icons\.svg#ti-([a-z0-9-]+)/g)) refs.add(m[1]);
    for (const m of src.matchAll(/(?:svgIcon|icon)\(\s*['"]([a-z0-9-]+)['"]/g)) refs.add(m[1]);
  }
  assert.ok(refs.size > 0, '应至少引用一个 Tabler 图标');
  for (const name of refs) assert.ok(ids.has(name), `sprite 缺少图标 ti-${name}`);
});

test('公开数据产物仅包含合成样例，不含真实快照或私仓地址', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(miniappDir, 'module-catalog.json'), 'utf8'));
  assert.deepEqual(catalog.modules.map((m) => m.slug), ['demo-adblock', 'demo-interceptor', 'demo-traffic-panel', 'demo-proxy']);
  for (const mod of catalog.modules) {
    assert.match(mod.rawUrl, /^https:\/\/raw\.githubusercontent\.com\/KolaFlow\/KolaFlow_MiniApp\/main\/modules\//);
  }
  const external = fs.readFileSync(path.join(miniappDir, 'external-modules.json'), 'utf8');
  assert.ok(external.length < 20000, '外部库样例应为小型合成快照');
  assert.doesNotMatch(external, /BaiduriYe|kolaflow/i);
  const meta = JSON.parse(fs.readFileSync(path.join(miniappDir, 'app-meta.json'), 'utf8'));
  assert.equal(meta.installBase, 'https://miniapp.example.invalid');
  assert.equal(meta.links.group, '');
  assert.equal(meta.links.channel, '');
});

test('本人反馈仅在打开工单分区后读取，展示状态并转义', async () => {
  const { captured } = runScript('console-live.js', {
    search: '?view=console', me: { uid: '7', role: 'user' },
    extras: { SURGE_LOG: { stable: [] } },
    fetchResponse: () => ({ ok: true, json: async () => ({ tickets: [
      { id: 'KF-000001', status: 'in_progress', updatedAt: '2026-12-23T00:00:00Z' }
    ] }) }),
  });
  await tick();
  assert.equal(captured.fetchCalls.length, 0);
  const root = captured.body.children[0];
  const tab = root.querySelectorAll('[data-cl-tab]').find(el => el.getAttribute('data-cl-tab') === 'feedback');
  tab.listeners.click[0]();
  await tick();
  assert.deepEqual(captured.fetchCalls, [{ url: '/me/feedback', method: 'GET' }]);
  assert.match(root.querySelector('#cl-feedback').innerHTML, /KF-000001.*处理中/);
});


test('console：无 SURGE_LOG 缓存时经共享加载器拉取 surge-log.json，并与前台同显各平台最新版', async () => {
  const { captured, global } = runScript('console-live.js', {
    search: '?view=console',
    me: { uid: '7', role: 'user' },
    surgeVer: 'abc12345',
    extras: {
      MODULES: [{ name: 'A', status: 'approved' }, { name: 'B', status: 'removed' }],
      KolaEnsureSurgeLog(cb) {
        global.fetch('surge-log.json?v=abc12345').then((r) => r.json()).then((d) => { global.SURGE_LOG = d; cb(null); });
      },
    },
    fetchResponse: () => ({ ok: true, status: 200, json: async () => ({
      stable: [
        { name: 'Surge Mac', versions: [{ version: '6.13.0' }] },
        { name: 'Surge iOS', versions: [{ version: '6.12.0' }] },
      ],
    }) }),
  });
  await tick();
  await tick();
  await tick();
  const root = captured.body.children[0];
  assert.ok(root.innerHTML.includes('Surge Mac 6.13.0 / Surge iOS 6.12.0'), '展示全部平台最新版');
  assert.ok(root.innerHTML.includes('1 个自管模块'), '过滤 status=removed 模块');
  assert.equal(captured.fetchCalls.length, 1, '共享加载器只发一次请求');
  assert.equal(captured.fetchCalls[0].url, 'surge-log.json?v=abc12345');
});

test('console：fallback 自加载复用 surge-log-ver 缓存参数', async () => {
  const { captured } = runScript('console-live.js', {
    search: '?view=console',
    me: { uid: '7', role: 'user' },
    surgeVer: 'deadbeef',
    fetchResponse: () => ({ ok: true, status: 200, json: async () => ({ stable: [{ name: 'Surge iOS', versions: [{ version: '6.11.0' }] }] }) }),
  });
  await tick();
  await tick();
  await tick();
  assert.deepEqual(captured.fetchCalls.map((c) => c.url), ['surge-log.json?v=deadbeef']);
  assert.ok(captured.body.children[0].innerHTML.includes('Surge iOS 6.11.0'));
});

test('console：SPA 返回栈不新增重复历史项，返回后恢复原页面与滚动容器状态', async () => {
  const location = { search: '?view=me', href: 'https://x/?view=me' };
  const { captured, byId, mainEl, history, winListeners, global } = runScript('console-live.js', {
    search: '?view=me',
    me: { uid: '7', role: 'user' },
    extras: {
      location,
      history: {
        state: { view: 'me' },
        backCalls: 0,
        back() { this.backCalls += 1; },
      },
    },
  });
  await tick();
  assert.equal(captured.body.children.length, 0, '初始非 console URL 不挂载');
  // 模拟 app.js 入口 pushState + 自定义事件
  location.search = '?view=console';
  location.href = 'https://x/?view=console';
  history.state = { view: 'console', kolaflowConsole: true };
  for (const fn of winListeners['kolaflow:open-console'] || []) fn();
  await tick();
  assert.equal(byId.dock.hidden, true);
  assert.equal(mainEl.hidden, true);
  const root = captured.body.children[0];
  // 点击控制台内返回：走 history.back 而不是再 location.href 压栈
  root.querySelector('#cl-back').listeners.click.at(-1)();
  assert.equal(history.backCalls, 1, '通过 history.back 返回上一项');
  assert.equal(byId.dock.hidden, false, '立即恢复 dock');
  assert.equal(mainEl.hidden, false, '立即恢复 main');
  assert.equal((global.__kolaflowIdentityListeners || []).length, 0, '解绑身份监听');
  // 浏览器 popstate 到非 console URL 幂等
  location.search = '?view=me';
  location.href = 'https://x/?view=me';
  for (const fn of winListeners['popstate'] || []) fn({ state: { view: 'me' } });
  assert.equal(byId.dock.hidden, false);
  // 浏览器前进回 console URL 可重新打开
  location.search = '?view=console';
  location.href = 'https://x/?view=console';
  history.state = { view: 'console', kolaflowConsole: true };
  for (const fn of winListeners['popstate'] || []) fn({ state: { view: 'console' } });
  await tick();
  assert.equal(mainEl.hidden, true, '前进回 console 重新挂载');
  // 浏览器直接 Back（popstate）无需点击按钮即可关闭
  location.search = '?view=me';
  location.href = 'https://x/?view=me';
  for (const fn of winListeners['popstate'] || []) fn({ state: { view: 'me' } });
  assert.equal(mainEl.hidden, false, '浏览器返回直接关闭控制台');
});

test('ensureSurgeLog：并发回调全部入队执行且使用 meta surge-log-ver', async () => {
  const app = fs.readFileSync(path.join(miniappDir, 'app.js'), 'utf8');
  const m = app.match(/  let surgeLogLoading = false;[\s\S]*?window\.KolaEnsureSurgeLog = ensureSurgeLog;/);
  assert.ok(m, '能提取 ensureSurgeLog 实现');
  const w = {};
  const calls = [];
  let resolveFetch;
  const bodyEl = { innerHTML: '' };
  const fn = new Function('window', 'document', 'fetch', 'isAuthExpiredStatus', 'surgeBodyEl', 'errorState',
    m[0] + '\nreturn ensureSurgeLog;');
  const ensure = fn(w, { querySelector: () => ({ content: 'v123' }) }, (url) => {
    calls.push(url);
    return new Promise((res) => { resolveFetch = () => res({ ok: true, status: 200, json: async () => ({ stable: [] }) }); });
  }, () => {}, bodyEl, (msg) => msg);
  const errs = [];
  ensure((e) => errs.push(e ?? 'first'));
  ensure((e) => errs.push(e ?? 'second'));
  assert.equal(calls.length, 1, '并发只请求一次');
  assert.equal(calls[0], 'surge-log.json?v=v123');
  resolveFetch();
  await tick();
  await tick();
  assert.deepEqual(errs, ['first', 'second'], '两个并发回调都被调用且收到成功结果');
});

test('app.js：控制台入口与 popstate 走 SPA 历史，不整页跳转重复压栈', () => {
  const app = fs.readFileSync(path.join(miniappDir, 'app.js'), 'utf8');
  assert.match(app, /kolaflowConsole: true/);
  assert.match(app, /window\.dispatchEvent\(new CustomEvent\('kolaflow:open-console'\)\)/);
  assert.match(app, /if \(urlView === 'console'\) return;/);
  assert.doesNotMatch(app, /url\.searchParams\.set\('view', 'console'\);[\s\S]{0,120}location\.href = url\.toString\(\)/);
});
