// 前端 DOM 测试夹具：只构造内存 DOM 与合成响应，不访问网络、不依赖私有仓库。
// 支持可冒泡事件，测试通过公开选择器（如 data-ext-install-id）触发交互，
// 不依赖内部监听数组下标或具体 DOM 层级。
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const miniappDir = path.resolve(here, '../../miniapp');

export const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function parseAttrs(text) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(text || ''))) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

function parseSelector(sel) {
  const spec = { tag: null, id: null, classes: [], attrs: [] };
  const s = sel.trim();
  let i = 0;
  const tag = /^[a-zA-Z][\w-]*/.exec(s);
  if (tag) { spec.tag = tag[0].toLowerCase(); i = tag[0].length; }
  const piece = /^#([-\w]+)|^\.([-\w]+)|^\[([-\w]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]/;
  while (i < s.length) {
    const m = piece.exec(s.slice(i));
    if (!m) return { unsupported: true };
    if (m[1]) spec.id = m[1];
    else if (m[2]) spec.classes.push(m[2]);
    else spec.attrs.push({ name: m[3].toLowerCase(), value: m[4] ?? m[5] ?? m[6] ?? null });
    i += m[0].length;
  }
  return spec;
}

const selectorList = (sel) => sel.split(',').map(parseSelector);

function matchSpec(attrs, tag, spec) {
  if (spec.unsupported) return false;
  if (spec.tag && spec.tag !== tag) return false;
  if (spec.id && attrs.id !== spec.id) return false;
  if (spec.classes.length) {
    const classes = String(attrs.class || '').split(/\s+/);
    if (!spec.classes.every((name) => classes.includes(name))) return false;
  }
  for (const attr of spec.attrs) {
    if (!(attr.name in attrs)) return false;
    if (attr.value !== null && attrs[attr.name] !== attr.value) return false;
  }
  return true;
}

function scanTags(html) {
  const out = [];
  const re = /<([a-zA-Z][\w-]*)(\s[^<>]*)?>/g;
  let m;
  while ((m = re.exec(String(html || '')))) out.push({ tag: m[1].toLowerCase(), attrs: parseAttrs(m[2] || '') });
  return out;
}

export function runMiniApp(options = {}) {
  const {
    inTelegram = true,
    meStatus = 200,
    modules = [],
    links = {},
    installBase = 'https://miniapp.invalid',
    fetchApi,
    externalDeferred = false,
  } = options;
  const scriptOrder = ['catalog-core.js', 'public-catalog-adapter.js', 'shelf.js', 'explore.js', 'app.js'];
  const src = scriptOrder.map((file) => fs.readFileSync(path.join(miniappDir, file), 'utf8')).join('\n;\n');

  const byId = {};
  const docListeners = {};
  const body = makeEl('body');
  const head = makeEl('head');

  function makeEl(tag = 'div', id = '') {
    const classes = new Set();
    const listeners = {};
    const el = {
      tagName: String(tag).toUpperCase(),
      id: id || '',
      attrs: {},
      children: [],
      parentNode: null,
      innerHTML: '',
      textContent: '',
      value: '',
      hidden: false,
      disabled: false,
      checked: false,
      open: false,
      scrollTop: 0,
      listeners,
      style: {
        setProperty(name, value) { this[name] = String(value); },
        removeProperty(name) { delete this[name]; },
      },
      dataset: {},
      classList: {
        add(...names) { for (const n of names) classes.add(n); },
        remove(...names) { for (const n of names) classes.delete(n); },
        contains(name) { return classes.has(name); },
        toggle(name, force) {
          const on = force === undefined ? !classes.has(name) : Boolean(force);
          if (on) classes.add(name); else classes.delete(name);
          return on;
        },
      },
      addEventListener(type, fn) {
        if (typeof fn === 'function') (listeners[type] ||= []).push(fn);
      },
      removeEventListener(type, fn) {
        if (listeners[type]) listeners[type] = listeners[type].filter((item) => item !== fn);
      },
      setAttribute(name, value) {
        const key = String(name).toLowerCase();
        el.attrs[key] = String(value);
        if (key === 'id') { el.id = String(value); }
        if (key === 'class') {
          classes.clear();
          for (const item of String(value).split(/\s+/).filter(Boolean)) classes.add(item);
        }
      },
      getAttribute(name) {
        const key = String(name).toLowerCase();
        return key in el.attrs ? el.attrs[key] : null;
      },
      hasAttribute(name) { return String(name).toLowerCase() in el.attrs; },
      removeAttribute(name) { delete el.attrs[String(name).toLowerCase()]; },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((item) => item !== child);
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      replaceChildren(...nodes) {
        el.children = [];
        el.innerHTML = '';
        for (const node of nodes) el.appendChild(node);
      },
      contains(other) {
        for (let node = other; node; node = node.parentNode) if (node === el) return true;
        return false;
      },
      get isConnected() {
        for (let node = el; node; node = node.parentNode) if (node === body) return true;
        return false;
      },
      focus() {}, blur() {}, select() {}, setSelectionRange() {}, scrollIntoView() {},
      showModal() { el.open = true; },
      close() {
        if (!el.open) return;
        el.open = false;
        dispatchEvent(el, 'close', { bubbles: false });
      },
      showPopover() {}, hidePopover() {},
      insertAdjacentHTML(position, html) {
        if (position === 'beforeend') el.innerHTML += String(html);
      },
      remove() {
        if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((item) => item !== el);
        el.parentNode = null;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const specs = selectorList(sel);
        const out = [];
        const visit = (container) => {
          for (const found of scanTags(container.innerHTML)) {
            if (!specs.some((spec) => matchSpec(found.attrs, found.tag, spec))) continue;
            let node;
            if (found.attrs.id) {
              node = byId[found.attrs.id] || (byId[found.attrs.id] = makeEl(found.tag, found.attrs.id));
            } else {
              node = makeEl(found.tag);
            }
            node.attrs = { ...found.attrs };
            node.id = found.attrs.id || '';
            node.parentNode = container;
            if (!out.includes(node)) out.push(node);
          }
          for (const child of container.children) visit(child);
        };
        visit(el);
        return out;
      },
      closest(sel) {
        const specs = selectorList(sel);
        for (let node = el; node; node = node.parentNode) {
          if (!node.attrs) continue;
          const tag = String(node.tagName || '').toLowerCase();
          if (specs.some((spec) => matchSpec(node.attrs, tag, spec))) return node;
        }
        return null;
      },
      matches(sel) {
        const specs = selectorList(sel);
        return specs.some((spec) => matchSpec(el.attrs, String(el.tagName || '').toLowerCase(), spec));
      },
    };
    return el;
  }

  const getById = (id) => {
    if (!byId[id]) {
      const created = makeEl('div', id);
      byId[id] = created;
    }
    return byId[id];
  };

  // 预置对话框的嵌套关系，使冒泡事件能沿真实祖先链到达事件委托节点。
  const extDetailEl = getById('ext-detail');
  extDetailEl.tagName = 'DIALOG';
  const extDetailBodyEl = getById('ext-detail-body');
  const extDetailFooterEl = getById('ext-detail-footer');
  extDetailEl.appendChild(extDetailBodyEl);
  extDetailEl.appendChild(extDetailFooterEl);
  extDetailEl.innerHTML = '<button id="ext-detail-close" type="button" aria-label="关闭详情">关闭</button>';
  body.appendChild(getById('modal'));
  body.appendChild(extDetailEl);
  body.appendChild(getById('profile'));

  const document = {
    head,
    body,
    documentElement: makeEl('html'),
    activeElement: null,
    visibilityState: 'visible',
    createElement: (tag) => makeEl(tag),
    createTextNode: (text) => ({ textContent: String(text) }),
    getElementById: getById,
    querySelector: () => makeEl('div'),
    querySelectorAll: () => [],
    addEventListener(type, fn) { if (typeof fn === 'function') (docListeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) {
      if (docListeners[type]) docListeners[type] = docListeners[type].filter((item) => item !== fn);
    },
    execCommand: () => false,
    createRange: () => ({ selectNodeContents() {}, setStart() {}, setEnd() {} }),
  };

  function dispatchEvent(target, type, init = {}) {
    const event = {
      type,
      target,
      currentTarget: null,
      bubbles: true,
      defaultPrevented: false,
      _stopped: false,
      preventDefault() { event.defaultPrevented = true; },
      stopPropagation() { event._stopped = true; },
      stopImmediatePropagation() { event._stopped = true; },
      ...init,
    };
    for (let node = target; node; node = event.bubbles ? node.parentNode : null) {
      event.currentTarget = node;
      for (const fn of (node.listeners?.[type] || []).slice()) {
        fn(event);
        if (event._stopped) break;
      }
      if (event._stopped) break;
    }
    if (event.bubbles && !event._stopped) {
      event.currentTarget = document;
      for (const fn of (docListeners[type] || []).slice()) fn(event);
    }
    return event;
  }

  const fetchCalls = [];
  const openCalls = [];
  const prefs = new Map(Object.entries(options.stored || {}));
  const cloudStore = new Map();
  const noop = () => {};
  const location = {
    origin: 'https://miniapp.invalid',
    search: options.search || '',
    pathname: '/',
    href: 'https://miniapp.invalid/' + (options.search || ''),
    reload() {},
  };
  const tg = {
    initData: inTelegram ? 'synthetic-init-data' : '',
    initDataUnsafe: { start_param: options.startParam },
    colorScheme: 'light',
    themeParams: {},
    isVersionAtLeast: () => true,
    ready: noop,
    expand: noop,
    setHeaderColor: noop,
    setBackgroundColor: noop,
    setBottomBarColor: noop,
    onEvent: noop,
    close: noop,
    showPopup: noop,
    openLink(target) { openCalls.push(String(target)); },
    openTelegramLink(target) { openCalls.push(String(target)); },
    shareMessage(id, cb) { if (typeof cb === 'function') cb(true); },
    enableVerticalSwipes: noop,
    disableVerticalSwipes: noop,
    BackButton: { onClick: noop, show: noop, hide: noop },
    SecondaryButton: { onClick: noop, show: noop, hide: noop },
    MainButton: { hide: noop, hideProgress: noop },
    HapticFeedback: { notificationOccurred: noop, selectionChanged: noop, impactOccurred: noop },
    CloudStorage: {
      getItem(_key, cb) { cb(null, ''); },
      setItem(_key, _value, cb) { if (cb) cb(null, true); },
      removeItem(_key, cb) { if (cb) cb(null, true); },
      removeItems(_keys, cb) { if (cb) cb(null, true); },
    },
  };
  const windowListeners = {};
  const history = {
    state: null,
    replaceState(state) { this.state = state; },
    pushState(state) { this.state = state; },
  };
  let raf = 0;
  const global = {
    location,
    document,
    Telegram: { WebApp: tg },
    MODULES: modules,
    MODULES_BUILD: 'synthetic-build',
    LINKS: links,
    INSTALL_BASE: installBase,
    __KOLAFLOW_LOCAL_DEMO__: options.localDemo ?? true,
    crypto: options.crypto || globalThis.crypto,
    Response: globalThis.Response,
    Headers: globalThis.Headers,
    history,
    localStorage: {
      get length() { return prefs.size; },
      key: (index) => [...prefs.keys()][index] ?? null,
      getItem: (key) => (prefs.has(key) ? prefs.get(key) : null),
      setItem: (key, value) => { prefs.set(key, String(value)); },
      removeItem: (key) => { prefs.delete(key); },
    },
    navigator: { clipboard: options.clipboard || { writeText: async () => {} } },
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
    requestAnimationFrame: (fn) => { raf += 1; fn(); return raf; },
    cancelAnimationFrame: noop,
    setTimeout: (fn, ms) => { if (!(ms >= 20000)) fn(); return 1; },
    clearTimeout: noop,
    addEventListener: (type, fn) => { (windowListeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => {
      if (windowListeners[type]) windowListeners[type] = windowListeners[type].filter((item) => item !== fn);
    },
    scrollY: 0,
    scrollTo: noop,
    open: noop,
    HTMLElement: class {},
    HTMLImageElement: class {},
    CustomEvent: class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
    dispatchEvent: noop,
    fetch(target, init = {}) {
      const targetUrl = String(target);
      fetchCalls.push({ url: targetUrl, method: init.method || 'GET' });
      if (typeof fetchApi === 'function') {
        const response = fetchApi(targetUrl, init);
        if (response !== undefined) return Promise.resolve(response);
      }
      const pathname = new URL(targetUrl, location.origin).pathname;
      if (pathname === '/me') {
        const status = meStatus;
        return Promise.resolve({
          ok: status >= 200 && status < 300,
          status,
          json: async () => options.me || { uid: '10001', role: 'user', whitelisted: true, member: { group: true, channel: true, bot: true } },
        });
      }
      if (externalDeferred && targetUrl.endsWith('/catalog/index')) {
        return new Promise((resolve) => { deferredCatalog.push(resolve); });
      }
      return Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });
    },
  };
  const deferredCatalog = [];
  if (options.indexedDB) global.indexedDB = options.indexedDB;
  if (options.remoteFallback !== undefined) global.__KOLAFLOW_REMOTE_FALLBACK__ = options.remoteFallback;
  global.window = global;
  document.getElementById('session-expired').hidden = true;
  const keys = Object.keys(global);
  new Function(...keys, src)(...keys.map((key) => global[key]));
  return {
    byId,
    global,
    document,
    host: global.__tideHost,
    fetchCalls,
    openCalls,
    stored: prefs,
    cloudStore,
    listeners: windowListeners,
    location,
    deferredCatalog,
    click: (target) => dispatchEvent(target, 'click'),
    change: (target) => dispatchEvent(target, 'change'),
    dispatchEvent,
  };
}
