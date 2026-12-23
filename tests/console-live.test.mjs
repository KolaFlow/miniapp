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

function runScript(file, { search, me, extras = {}, fetchResponse }) {
  const src = fs.readFileSync(path.join(miniappDir, file), 'utf8');
  const captured = { head: makeEl(), body: makeEl(), fetchCalls: [], alerts: [] };
  const byId = {};
  for (const id of ['dock', 'discover', 'role-badge']) byId[id] = makeEl();
  const mainEl = makeEl();
  const StubDate = class extends Date { static now() { return 0; } };
  const global = {
    location: { search, pathname: '/', href: 'https://x/?' + search },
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
      querySelector: (sel) => (sel === 'main' ? mainEl : null),
      addEventListener() {},
    },
    ...extras,
  };
  global.window = global;
  const keys = Object.keys(global);
  new Function(...keys, src)(...keys.map((k) => global[k]));
  return { captured, byId, mainEl, global };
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
        Telegram: native ? { WebApp: { initData: 'x', isVersionAtLeast: () => true, BackButton } } : undefined,
      },
    });
    await tick();
    const rootEl = captured.body.children[0];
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
