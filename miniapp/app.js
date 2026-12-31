(() => {
  'use strict';

  // Telegram Web App 初始化（非 TG 环境优雅降级为普通网页）
  const tg = (typeof window !== 'undefined' && window.Telegram && window.Telegram.WebApp)
    ? window.Telegram.WebApp
    : null;

  // 官方 SDK 在普通浏览器也会挂载 WebApp 对象；initData 非空才是真实 Telegram 环境。
  const inTelegram = !!(tg && tg.initData);
  const pageOrigin = typeof location !== 'undefined' && typeof location.origin === 'string' ? location.origin : '';
  const configuredBase = typeof window.__KOLAFLOW_API_BASE__ === 'string'
    ? window.__KOLAFLOW_API_BASE__.trim().replace(/\/+$/, '') : '';

  // 仅 Pages QA 或回环演练可以使用短期 bearer。凭据只在内存中传递，不与 TG/正式 Cookie 混用。
  const qaSession = (() => {
    const local = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/;
    if (inTelegram || (pageOrigin !== 'https://kolaflow.github.io' && !local.test(pageOrigin))) return null;
    const session = window.frameElement?.id === 'qa-app'
      ? window.parent.__KOLAFLOW_QA_SESSION__?.(window)
      : { apiBase: configuredBase, token: window.__KOLAFLOW_QA_TOKEN__ };
    if (typeof session?.token !== 'string' || !/^[a-f0-9]{64}$/.test(session.token)) return null;
    const staging = /^https:\/\/kolaflow-miniapp-staging\.[a-z0-9-]+\.workers\.dev$/;
    if (!staging.test(session.apiBase) && !(local.test(pageOrigin) && local.test(session.apiBase))) return null;
    return session;
  })();
  const apiBase = qaSession?.apiBase || (!inTelegram && !window.__KOLAFLOW_QA_TOKEN__ && configuredBase) || pageOrigin;

  // Pages 公开预览（#288 边界内）：保留公开预览横幅与 TG 转交，但目录数据统一走 B1 公开适配器。
  const publicCatalogDemo = !inTelegram && !qaSession && !window.__KOLAFLOW_QA_TOKEN__ && (
    pageOrigin === 'https://kolaflow.github.io' || window.__KOLAFLOW_PUBLIC_CATALOG_DEMO__ === true
  );
  // 本地合成演练（demo/server.mjs、显式 __KOLAFLOW_LOCAL_DEMO__ 或回环且禁用远端回退）保留后端 /catalog/* 合成路径。
  const localSyntheticDemo = !qaSession && !window.__KOLAFLOW_QA_TOKEN__ && !publicCatalogDemo &&
    window.__KOLAFLOW_PUBLIC_CATALOG_DEMO__ !== true && (
      window.__KOLAFLOW_LOCAL_DEMO__ === true ||
      (/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(pageOrigin) && window.__KOLAFLOW_REMOTE_FALLBACK__ === false)
    );
  // 除本地合成演练与 QA 会话外，所有公开目录读取统一走 B1 Raw 适配器，绝不回退私有后端 /catalog/*。
  const usePublicCatalog = !qaSession && !localSyntheticDemo;
  const publicCatalogAdapter = usePublicCatalog && window.KolaPublicCatalog?.createPublicCatalogAdapter
    ? window.KolaPublicCatalog.createPublicCatalogAdapter()
    : null;
  window.KolaPublicCatalogMode = usePublicCatalog;

  function publicBotBase() {
    const raw = typeof links?.bot === 'string' && links.bot.startsWith('https://t.me/') ? links.bot : '';
    return raw ? raw.split('?')[0].replace(/\/+$/, '') : '';
  }

  function externalTelegramLink(item) {
    const botBase = publicBotBase();
    if (!botBase) return '';
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!id) return botBase + '?startapp=';
    try {
      const bytes = new TextEncoder().encode(id);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      const start = 'ext_' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return start.length <= 64 ? botBase + '?startapp=' + start : botBase + '?startapp=';
    } catch {
      return botBase + '?startapp=';
    }
  }

  function ownTelegramLink(slug) {
    const botBase = publicBotBase();
    if (!botBase) return '';
    const value = typeof slug === 'string' ? slug.trim() : '';
    return /^[A-Za-z0-9_-]{1,64}$/.test(value) ? botBase + '?startapp=' + value : botBase + '?startapp=';
  }

  function mountPublicDemoBanner() {
    if (!publicCatalogDemo || document.getElementById('public-demo-banner')) return;
    const anchor = document.querySelector('header.app-header') || document.querySelector('header') || document.body.firstElementChild;
    const banner = document.createElement('div');
    banner.id = 'public-demo-banner';
    banner.setAttribute('role', 'note');
    banner.style.cssText = 'margin:8px 16px 0;padding:8px 12px;border:1px solid var(--tblr-border-color,rgba(20,80,90,.16));border-radius:10px;font-size:12.5px;line-height:1.5;display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--tblr-card-bg,rgba(255,255,255,.85));';
    const text = document.createElement('span');
    text.textContent = '公开目录预览（数据来自公开 catalog 仓）· 自研模块与导入请在小程序内使用';
    banner.append(text);
    const botBase = publicBotBase();
    if (botBase) {
      const link = document.createElement('a');
      link.href = botBase + '?startapp=';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '去 Telegram 打开 ↗';
      link.style.cssText = 'flex-shrink:0;font-weight:600;text-decoration:none;';
      banner.append(link);
    }
    anchor?.insertAdjacentElement('afterend', banner);
  }

  function apiFetchOptions(base = {}) {
    if (!qaSession) return { credentials: 'same-origin', ...base };
    const headers = new Headers(base.headers || undefined);
    headers.set('Authorization', `Bearer ${qaSession.token}`);
    return { ...base, credentials: 'omit', redirect: 'error', headers };
  }

  // 能力门控：按客户端 Bot API 版本判断，替代满屏 try/catch 猜能力。
  const supports = (v) => inTelegram && typeof tg.isVersionAtLeast === 'function' && tg.isVersionAtLeast(v);

  const links = (typeof window.LINKS !== 'undefined') ? window.LINKS : {};
  // Pages 公开预览只展示真实外部目录，不混入构建用的 4 个合成自研示例模块。
  const data = publicCatalogDemo ? [] : ((typeof window.MODULES !== 'undefined') ? window.MODULES : []);
  // 一键安装的 Cloudflare Worker 基地址（由 modules-data.js 回填）；为空则按钮禁用。
  const installBase = (typeof window !== 'undefined' && window.INSTALL_BASE) || null;

  // ---- 主题：CSS 变量直接引用 SDK 注入的 --tg-theme-*，JS 只切换明暗标记 ----
  const mq = (typeof window.matchMedia === 'function')
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;
  const reduceMotion = (typeof window.matchMedia === 'function')
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  function applyTheme() {
    const dark = inTelegram ? tg.colorScheme === 'dark' : Boolean(mq?.matches);
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    // Tabler / Bootstrap 5 组件的主题开关；与 Luma 的 data-theme 保持同步。
    root.dataset.bsTheme = dark ? 'dark' : 'light';
    root.style.colorScheme = dark ? 'dark' : 'light';
  }

  function syncNativeColors() {
    if (!inTelegram) return;
    const p = tg.themeParams || {};
    try {
      // 兜底色与 tokens.css 的 Tide 三级画布色保持一致，消除原生顶底栏与页面色差断层。
      const fallback = tg.colorScheme === 'dark' ? '#091218' : '#f3f7f8';
      const canvasColor = p.bg_color || fallback;
      tg.setHeaderColor(canvasColor);
      tg.setBackgroundColor(canvasColor);
    } catch (_) { /* 旧版本不支持 */ }
    if (supports('7.10')) {
      try { tg.setBottomBarColor(p.bg_color || (tg.colorScheme === 'dark' ? '#091218' : '#f3f7f8')); } catch (_) { /* 忽略 */ }
    }
  }

  const haptic = (kind) => {
    if (!inTelegram) return;
    try {
      const fb = tg.HapticFeedback;
      if (kind === 'notify') fb.notificationOccurred('success');
      else if (kind === 'warning') fb.notificationOccurred('warning');
      else if (kind === 'error') fb.notificationOccurred('error');
      else if (kind === 'selection') fb.selectionChanged();
      else fb.impactOccurred(kind ?? 'light');
    } catch { /* 旧版客户端不支持时静默 */ }
  };

  // ---- 持久化：TG 云存储（偏好，跨设备）/ 设备存储（详情缓存），localStorage 兜底 ----
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* 隐私模式等 */ } };

  // 云存储回调可能永不返回：统一有界等待，超时按失败处理并回退本地缓存。
  const STORAGE_TIMEOUT = 1200;
  function tgStorageCall(obj, method, args, timeout = 0) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(val);
      };
      try {
        if (!obj || typeof obj[method] !== 'function') { finish(null); return; }
        obj[method](...args, (err, val) => finish(err ? null : val));
      } catch { finish(null); return; }
      if (!settled && timeout > 0) {
        Promise.resolve().then(() => {
          if (!settled) timer = setTimeout(() => finish(null), timeout);
        });
      }
    });
  }

  const useCloud = supports('6.9');
  const useDevice = supports('9.0');
  const prefNames = ['tab', 'favs', 'seen', 'view', 'seenVersion'];
  let verifiedUid = null;
  let ownerEpoch = 0;
  let identityReady = Promise.resolve();
  let prefsReady = Promise.resolve();
  let identityRequest = 0;
  const prefVersions = new Map();
  let prefVersionSeq = 0;
  const preparedShares = new Map();
  const COPY_TTL = 20_000;
  let copyJob = null;
  let manualCopyInput = null;
  let manualCopyTimer = 0;

  function setVerifiedUid(me) {
    const uid = String(me?.uid ?? '');
    const telegramUid = inTelegram ? String(tg.initDataUnsafe?.user?.id ?? '') : '';
    const valid = qaSession
      ? me?.qa === true && /^qa:[a-z0-9_-]{1,64}$/.test(uid)
      : /^\d{1,32}$/.test(uid) && (!telegramUid || uid === telegramUid);
    const next = valid ? uid : null;
    if (next === verifiedUid) return false;
    const hadOwner = verifiedUid !== null;
    verifiedUid = next;
    ownerEpoch++;
    invalidateLinkCopy();
    preparedShares.clear();
    shareUnavailable.clear();
    surgeShareUnavailable.clear();
    surgeSharePending.clear();
    surgeShareKeys.clear();
    if (hadOwner) {
      favs = new Set();
      seen = Object.create(null);
      current = hasURLCategory ? initialCategory : '全部';
      detailData = null;
      dismissConfigDialog();
      if (detailModule && modal.open) modal.close();
      // 切号时同时关闭外部详情并丢弃旧账号的配置文本，避免关闭后探索页仍渲染旧书架列表。
      if (extDetailEl && extDetailEl.open) { overlayFocusSkip.add('extDetail'); extDetailEl.close(); }
      extDetailModule = null;
      extDetailConfig = '';
      extDetailConfigSnapshot = null;
      extDetailRequest++;
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('kolaflow:identity-change', { detail: { uid: next, initial: !hadOwner } }));
    }
    return true;
  }

  function prefStorageKeyFor(uid, key) {
    return uid ? `luma_pref_v2_${uid}_${key}` : null;
  }
  function prefStorageKey(key) {
    return prefStorageKeyFor(verifiedUid, key);
  }
  function prefVersion(uid, key) {
    return prefVersions.get(uid + ':' + key) || 0;
  }
  function notePrefWrite(uid, key) {
    if (uid) prefVersions.set(uid + ':' + key, ++prefVersionSeq);
  }

  const prefs = {
    async get(key) {
      const uid = verifiedUid;
      const namespaced = prefStorageKeyFor(uid, key);
      if (!namespaced) return null;
      const epoch = ownerEpoch;
      let cloudValue = null;
      if (useCloud) {
        cloudValue = await tgStorageCall(tg.CloudStorage, 'getItem', [namespaced], STORAGE_TIMEOUT);
      }
      if (epoch !== ownerEpoch || verifiedUid !== uid) return null;
      return cloudValue || lsGet(namespaced);
    },
    set(key, val) {
      const uid = verifiedUid;
      const namespaced = prefStorageKeyFor(uid, key);
      if (!namespaced) return;
      notePrefWrite(uid, key);
      lsSet(namespaced, val);
      if (useCloud) void tgStorageCall(tg.CloudStorage, 'setItem', [namespaced, val], STORAGE_TIMEOUT);
    },
  };

  // 偏好批量读取：优先 getItems，缺失时并行回调 getItem；失败/超时逐项回退本地。
  async function readScopedPrefs(keys, uid, epoch) {
    const namespaced = keys.map((key) => prefStorageKeyFor(uid, key));
    const cloudValues = Object.create(null);
    let batchOk = false;
    if (useCloud && tg?.CloudStorage) {
      const cs = tg.CloudStorage;
      if (typeof cs.getItems === 'function') {
        const batch = await tgStorageCall(cs, 'getItems', [namespaced], STORAGE_TIMEOUT);
        if (batch && typeof batch === 'object') {
          batchOk = true;
          if (Array.isArray(batch)) {
            batch.forEach((value, index) => {
              if (typeof value === 'string' && namespaced[index]) cloudValues[namespaced[index]] = value;
            });
          } else {
            for (const name of namespaced) {
              if (typeof batch[name] === 'string') cloudValues[name] = batch[name];
            }
          }
        }
      }
      if (!batchOk && typeof cs.getItem === 'function') {
        const values = await Promise.all(namespaced.map((name) =>
          tgStorageCall(cs, 'getItem', [name], STORAGE_TIMEOUT)));
        namespaced.forEach((name, index) => {
          if (typeof values[index] === 'string') cloudValues[name] = values[index];
        });
      }
    }
    if (epoch !== ownerEpoch || verifiedUid !== uid) return null;
    return keys.map((key, index) => {
      const cloud = cloudValues[namespaced[index]];
      return cloud ? cloud : lsGet(namespaced[index]);
    });
  }

  function clearUnownedLocalData() {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i) || '';
        if (key.startsWith('detail:') || key.startsWith('share2:') || key.startsWith('share:surge:') ||
            prefNames.some((name) => key === 'pref:' + name)) localStorage.removeItem(key);
      }
    } catch { /* 存储不可用时也不读取旧键 */ }
  }

  function toDisplayDetail(d) {
    const str = (value) => typeof value === 'string' ? value : '';
    const desc = str(d?.desc);
    return {
      name: str(d?.name), category: str(d?.category), desc, overview: desc,
      history: (Array.isArray(d?.history) ? d.history : []).map((h) => ({
        version: str(h?.version), date: str(h?.date),
      })),
    };
  }

  const DETAIL_TTL = 24 * 3600 * 1000;
  const DETAIL_CACHE_PREFIX = 'luma-detail-summary:';
  function detailCacheKey(module) {
    const build = String(window.MODULES_BUILD || window.APP_VERSION || '');
    if (!verifiedUid || !build || !module) return null;
    const meta = resolveModule(module);
    if (!meta && isKnownModuleTarget(String(module))) return null;
    const ref = meta ? readKey(meta) : String(module);
    const revision = meta?.version || '';
    return DETAIL_CACHE_PREFIX + JSON.stringify([verifiedUid, build, ref, revision]);
  }
  // 旧详情缓存仍以模块名入键；只在当前账号 + 当前构建、名称唯一映射时改写到稳定 ID。
  function migrateDetailCacheKeys(modules = data, uid = verifiedUid, build = String(window.MODULES_BUILD || window.APP_VERSION || '')) {
    if (!uid || !build || typeof localStorage === 'undefined' || typeof localStorage.key !== 'function' || typeof localStorage.length !== 'number') return 0;
    const index = buildModuleIndex(modules);
    const moves = [];
    for (let i = 0; i < localStorage.length; i++) {
      const oldKey = localStorage.key(i) || '';
      if (!oldKey.startsWith(DETAIL_CACHE_PREFIX)) continue;
      let parts;
      try { parts = JSON.parse(oldKey.slice(DETAIL_CACHE_PREFIX.length)); } catch { continue; }
      if (!Array.isArray(parts) || parts.length < 3) continue;
      if (String(parts[0]) !== String(uid) || String(parts[1]) !== String(build)) continue;
      const ref = parts[2];
      if (typeof ref !== 'string' || !ref) continue;
      if ((index.byKey.get(ref) || []).length >= 1) continue;
      const nameHits = index.byName.get(ref) || [];
      if (nameHits.length !== 1) continue;
      const stableKey = readKey(nameHits[0]);
      if (!stableKey || stableKey === ref || (index.byKey.get(stableKey) || []).length !== 1) continue;
      const nextKey = DETAIL_CACHE_PREFIX + JSON.stringify([parts[0], parts[1], stableKey, ...parts.slice(3)]);
      if (nextKey === oldKey || lsGet(nextKey) !== null) continue;
      const stored = lsGet(oldKey);
      if (stored === null) continue;
      moves.push([oldKey, nextKey, stored]);
    }
    let migrated = 0;
    for (const [oldKey, nextKey, stored] of moves) {
      lsSet(nextKey, stored);
      if (lsGet(nextKey) !== stored) continue; // 写入失败（配额/隐私模式）时保留唯一旧缓存
      try {
        localStorage.removeItem(oldKey);
        migrated += 1;
      } catch { /* 删除失败时旧键仍可用，不算丢失 */ }
    }
    return migrated;
  }
  function cacheGet(key) {
    if (!key) return null;
    try {
      const o = JSON.parse(lsGet(key) || 'null');
      if (!o?.d || !Number.isFinite(o.t) || Date.now() - o.t >= DETAIL_TTL) return null;
      return toDisplayDetail(o.d);
    } catch { return null; }
  }
  function cacheSet(key, epoch, d) {
    if (!key || epoch !== ownerEpoch || sessionExpired) return;
    lsSet(key, JSON.stringify({ t: Date.now(), d: toDisplayDetail(d) }));
  }

  // ---- DOM 引用与状态 ----
  const MITM_LABEL = {
    '需要': { cls: 'mitm-need', text: 'MITM 需要' },
    '不需要': { cls: 'mitm-free', text: 'MITM 不需要' },
    '不涉及': { cls: 'mitm-na', text: 'MITM 不涉及' },
  };
  const CATEGORY_ICON = { '去广告': '广', '面板': '表', '代理': '代', '其它': '其' };

  const toastEl = document.getElementById('toast');
  const tabsEl = document.getElementById('tabs');
  const categorySelectEl = document.getElementById('category-select');
  const categoryChipsEl = document.getElementById('category-chips');
  const categoryScrollEl = document.getElementById('category-scroll');
  const statusFiltersEl = document.getElementById('status-filters');
  const quickFiltersEl = document.getElementById('quick-filters');
  const libSearchEl = document.getElementById('lib-search');
  const discoverEl = document.getElementById('discover');
  const exploreEl = document.getElementById('explore');
  const libFilterMoreEl = document.getElementById('lib-filter-more');
  const homeContentEl = document.getElementById('home-content');
  const favFilterEl = document.getElementById('fav-filter');
  const permissionFilterEl = document.getElementById('permission-filter');
  const pageTitleEl = document.getElementById('page-title');
  const skipLinkEl = document.getElementById('skip-link');
  const listSummaryEl = document.getElementById('list-summary');
  const listEl = document.getElementById('modules');
  const countEl = document.getElementById('count');
  const summaryMetaEl = document.getElementById('summary-meta');
  const listSortEl = document.getElementById('list-sort');
  const modal = document.getElementById('modal');
  const modalBody = document.getElementById('modal-body');
  const modalTitle = document.getElementById('modal-title');
  const modalSub = document.getElementById('modal-sub');
  const modalIconEl = document.getElementById('modal-icon');
  const configDialog = document.getElementById('config-dialog');
  const configDialogSub = document.getElementById('config-dialog-sub');
  const configDialogContent = document.getElementById('config-dialog-content');
  const configDialogBody = document.getElementById('config-dialog-body');
  const sessionExpiredEl = document.getElementById('session-expired');
  const sessionCopyEl = document.getElementById('session-copy');
  const sessionStatusEl = document.getElementById('session-status');
  const sessionRetryBtn = document.getElementById('session-retry');
  const sessionCloseBtn = document.getElementById('session-close');
  let sessionExpired = false;
  let sessionRetrying = false;

  // 向用户/管理控制台广播会话身份快照；检查中保留上一稳定账号，避免同 UID 重验误清空。
  function publishIdentity(checking = false) {
    if (typeof window === 'undefined') return;
    const prev = window.__kolaflowIdentity && typeof window.__kolaflowIdentity === 'object'
      ? window.__kolaflowIdentity : null;
    if (checking && !prev) return;
    const keep = checking && prev ? prev : null;
    const snapshot = {
      uid: keep ? String(keep.uid || '') : (verifiedUid || ''),
      role: keep ? String(keep.role || '') : (lastMe?.role || ''),
      admin: keep ? Boolean(keep.admin) : Boolean(verifiedUid && lastMe?.role === 'admin' && !sessionExpired),
      whitelisted: keep ? Boolean(keep.whitelisted) : Boolean(whitelisted),
      state: checking ? 'checking' : identityState,
      checking: Boolean(checking),
      expired: keep ? Boolean(keep.expired) : Boolean(sessionExpired || identityState === 'expired'),
      seq: (prev?.seq || 0) + 1,
    };
    window.__kolaflowIdentity = snapshot;
    window.__kolaflowSessionExpired = snapshot.expired;
    const listeners = Array.isArray(window.__kolaflowIdentityListeners)
      ? window.__kolaflowIdentityListeners.slice() : [];
    for (const listener of listeners) {
      try { listener(snapshot); } catch (_) { /* 控制台监听失败不影响主流程 */ }
    }
    try {
      if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('kolaflow-identity', { detail: snapshot }));
      }
    } catch (_) { /* 忽略 */ }
  }

  function showSessionExpired() {
    if (sessionExpired) return true;
    sessionExpired = true;
    identityState = 'expired';
    whitelisted = false;
    member = null;
    identityRequest++;
    invalidateLinkCopy();
    setVerifiedUid(null);
    detailData = null;
    detailModule = null;
    preparedShares.clear();
    shareUnavailable.clear();
    surgeShareUnavailable.clear();
    surgeSharePending.clear();
    surgeShareKeys.clear();
    dismissConfigDialog();
    lastMe = null;
    window.__kolaflowMe = null;
    publishIdentity(false);
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    if (modalBody) modalBody.innerHTML = '';
    document.body.classList.add('auth-expired');
    sessionExpiredEl.hidden = false;
    sessionStatusEl.textContent = '';
    if (inTelegram) {
      sessionCopyEl.textContent = '小程序在后台停留太久，登录信息已失效。可以先重新验证；如果仍失败，关闭后从机器人重新打开。';
      sessionRetryBtn.hidden = false;
      sessionCloseBtn.textContent = '关闭小程序';
      if (supports('6.1')) {
        try { tg.BackButton.hide(); } catch (_) { /* 忽略 */ }
      }
    } else {
      sessionCopyEl.textContent = '登录信息已失效。请返回 Telegram，从小程序菜单重新打开。';
      sessionRetryBtn.hidden = true;
      sessionCloseBtn.textContent = '返回 Telegram';
    }
    syncPermBanner();
    requestAnimationFrame(() => {
      (inTelegram ? sessionRetryBtn : sessionCloseBtn).focus({ preventScroll: true });
    });
    return true;
  }

  function isAuthExpiredStatus(status) {
    return status === 401 && showSessionExpired();
  }

  async function retrySessionAuth() {
    if (sessionRetrying || !inTelegram || !tg?.initData) return;
    sessionRetrying = true;
    sessionRetryBtn.disabled = true;
    sessionRetryBtn.textContent = '正在验证…';
    sessionStatusEl.textContent = '';
    try {
      const resp = await fetch(`${apiBase}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData: tg.initData }),
      });
      if (resp.ok) {
        sessionStatusEl.textContent = '验证成功，正在重新加载…';
        location.reload();
        return;
      }
      if (resp.status === 401) {
        sessionStatusEl.textContent = '当前登录凭据也已过期，请关闭后重新打开。';
        sessionRetryBtn.hidden = true;
        sessionCloseBtn.focus({ preventScroll: true });
      } else {
        sessionStatusEl.textContent = '服务暂时不可用，请稍后再试。';
      }
    } catch (_) {
      sessionStatusEl.textContent = '网络异常，请检查连接后重试。';
    } finally {
      sessionRetrying = false;
      sessionRetryBtn.disabled = false;
      sessionRetryBtn.textContent = '重新验证';
    }
  }

  function closeExpiredMiniApp() {
    if (inTelegram) {
      try { tg.close(); return; } catch (_) { /* 旧客户端兜底 */ }
    }
    if (links.bot) location.href = links.bot + '?startapp=';
  }

  sessionRetryBtn?.addEventListener('click', retrySessionAuth);
  sessionCloseBtn?.addEventListener('click', closeExpiredMiniApp);
  // 远程 App 图标可能被 CDN / 网络策略拦截；失败时回退到同一模块的内置 SVG，避免空白图标。
  listEl.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches('.icon img[data-fallback-icon]')) return;
    const wrap = img.parentElement;
    if (!wrap) return;
    const iconId = img.getAttribute('data-fallback-icon') || 'i-box';
    wrap.innerHTML = `<svg class="sprite-icon" aria-hidden="true"><use href="icons.svg#${esc(iconId)}"></use></svg>`;
  }, true);
  discoverEl?.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches('.icon img[data-fallback-icon]')) return;
    const wrap = img.parentElement;
    if (!wrap) return;
    const iconId = img.getAttribute('data-fallback-icon') || 'i-box';
    wrap.innerHTML = `<svg class="sprite-icon" aria-hidden="true"><use href="icons.svg#${esc(iconId)}"></use></svg>`;
  }, true);

  const isModuleActive = (m) => Boolean(m) && m.status !== 'removed';
  const activeModules = data.filter(isModuleActive);
  const categories = [...new Set(activeModules.map((m) => m.category))];
  const initialParams = new URLSearchParams(location.search);
  const initialCategoryRaw = initialParams.get('cat');
  // 「收藏」曾占用分类位；保留旧 URL / 偏好 / 入口可读，内部归到状态筛选。
  const legacyFavCategory = initialCategoryRaw === '收藏';
  const initialCategory = legacyFavCategory ? '全部' : initialCategoryRaw;
  const hasURLCategory = Boolean(initialCategory && ['全部', ...categories].includes(initialCategory));
  let current = hasURLCategory ? initialCategory : '全部';
  let listSort = initialParams.get('sort') === 'recent' ? 'recent' : 'category';
  const initialFilter = initialParams.get('filter');
  let quickFilter = ['mitm', 'script', 'params'].includes(initialFilter) ? initialFilter : 'all';
  const STATUS_FILTER_KEYS = ['new', 'updated', 'beta', 'favs'];
  const initialStatusRaw = initialParams.get('status');
  const hasURLStatus = initialParams.has('status') || legacyFavCategory;
  let statusFilter = STATUS_FILTER_KEYS.includes(initialStatusRaw) ? initialStatusRaw : (legacyFavCategory ? 'favs' : 'all');
  let favs = new Set();
  let seen = Object.create(null);
  let detailModule = null;
  let detailData = null;
  let detailRequest = 0;
  let permReturnModule = null;
  let suppressCardClickUntil = 0;
  let modalReturnFocus = null;
  let configReturnFocus = null;
  let view = 'home';
  let lastCatalogView = 'explore'; // 「我的」页返回时回到进入前的 catalog 视图
  let searchQuery = initialParams.get('q') || '';
  if (libSearchEl) libSearchEl.value = searchQuery;
  const viewScroll = new Map();
  const overlayFocusSkip = new Set(); // 打开探索页等主动跳转时，抑制弹层关闭事件的焦点回填
  let lastMe = null;
  // 开放浏览（#288）：任何 TG 登录用户可浏览；导入/复制限会员（#299 三加入自动获权）。
  // 默认 true 避免 /me 到达前按钮闪烁，服务端 /install 与 /detail 仍强制收口。
  let identityState = 'unknown';
  let whitelisted = false;

  function membershipState(uid, me) {
    if (!uid || !me || String(me.uid ?? '') !== uid) return 'failed';
    if (me.whitelisted === true) return 'member';
    if (me.whitelisted === false) return 'nonmember';
    return 'failed';
  }

  const hasVerifiedIdentity = () => Boolean(verifiedUid && lastMe && !sessionExpired);

  // 身份请求代数：任何新身份请求/会话失效都会使旧回包过期，同一 UID 重验也不复用旧授权。
  function takeIdentity() {
    return { epoch: ownerEpoch, request: identityRequest, uid: verifiedUid };
  }
  function identityStillValid(snapshot, requireMember = false) {
    if (!snapshot || sessionExpired) return false;
    if (snapshot.epoch !== ownerEpoch || snapshot.request !== identityRequest) return false;
    if (snapshot.uid !== verifiedUid) return false;
    if (requireMember && !(whitelisted && hasVerifiedIdentity())) return false;
    return true;
  }

  function permissionMessage() {
    switch (identityState) {
      case 'member': return '会员已解锁';
      case 'nonmember': return '导入权限待解锁';
      case 'failed': return '暂时无法确认会员状态，请重试。';
      case 'expired': return '会话已过期，请重新验证。';
      default: return '正在检查会员状态…';
    }
  }

  let member = null;
  const shareUnavailable = new Set(); // 密码会话等签发被拒的模块，禁用分享按钮

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  // Tabler Icons 本地 sprite 的薄封装：只产出带 aria-hidden 的 <svg><use>。
  function svgIcon(name, cls = '') {
    return `<svg class="tabler-icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="tabler-icons.svg#ti-${esc(name)}"></use></svg>`;
  }

  // ---- 个人空间：本地隔离数据层桥接、统一事件代理与局部刷新 ----
  // 只在身份与会员状态确认后返回可用状态；未登录/过期返回同形禁用对象。
  function shelfDisabledFallback() {
    const noop = () => false;
    return {
      enabled: false, uid: null,
      has: noop, follows: noop, followsAuthor: noop,
      ids: () => [],
      snapshot: () => ({ externalFavs: [], following: [], authors: [], history: [] }),
      addHistory: noop, confirmModuleVersion: noop,
      setExternalFav: noop, setModuleFollow: noop, setAuthorFollow: noop,
      clearHistory: noop, followingVersion: () => '',
      pendingUpdate: () => null, updatesDetail: () => [],
    };
  }

  function shelfOwnModule(id) {
    if (typeof id !== 'string' || !id) return null;
    let found = null;
    let count = 0;
    for (const m of activeModules) {
      if (m && readKey(m) === id) {
        found = m;
        count += 1;
        if (count > 1) return null;
      }
    }
    return found;
  }

  function shelfExternalModule(id) {
    if (typeof id !== 'string' || !id) return null;
    let found = null;
    let count = 0;
    for (const x of extAll) {
      if (x && (x.id === id || x.legacyIds?.includes(id) || x.moduleAliases?.includes(id))) {
        found = x;
        count += 1;
        if (count > 1) return null;
      }
    }
    return found;
  }

  // 版本只取模块自身的真实 version 字段，不使用同步/更新时间补位。
  function shelfCurrentVersion(id) {
    const own = shelfOwnModule(id);
    if (own) return typeof own.version === 'string' ? own.version : String(own.version ?? '');
    const ext = shelfExternalModule(id);
    if (ext) return typeof ext.version === 'string' ? ext.version : String(ext.version ?? '');
    return '';
  }

  let shelfStateOwner = null;
  let shelfStateInstance = null;
  let shelfAliases = new Map();
  function shelfState() {
    const KS = typeof window !== 'undefined' ? window.KolaShelf : null;
    if (!hasVerifiedIdentity() || !KS || typeof KS.forUser !== 'function') {
      shelfStateOwner = null;
      shelfStateInstance = null;
      return KS && typeof KS.forUser === 'function' ? KS.forUser(null) : shelfDisabledFallback();
    }
    if (!shelfStateInstance || shelfStateOwner !== verifiedUid) {
      shelfStateOwner = verifiedUid;
      shelfStateInstance = KS.forUser(verifiedUid, {
        versionOf: shelfCurrentVersion,
        resolveId: id => shelfAliases.get(id) || id,
      });
    }
    return shelfStateInstance;
  }

  if (typeof window !== 'undefined') {
    window.KolaFlowShelf = {
      uid: () => (hasVerifiedIdentity() ? verifiedUid : null),
      ids: (kind) => (hasVerifiedIdentity() ? shelfState().ids(kind) : []),
    };
  }

  function shelfAuthorKey(value) {
    const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    try { return text.normalize('NFKC').toLowerCase(); } catch (_) { return text.toLowerCase(); }
  }

  function shelfAuthorExists(name) {
    const want = shelfAuthorKey(name);
    if (!want) return false;
    for (const x of extAll) {
      if (x && shelfAuthorKey(x.author) === want) return true;
    }
    for (const m of activeModules) {
      if (m && m.author && shelfAuthorKey(m.author) === want) return true;
    }
    return false;
  }

  function shelfDisplayModule(id) {
    const own = shelfOwnModule(id);
    if (own) return { kind: 'own', label: 'KolaFlow', name: String(own.name || id), version: String(own.version || ''), author: String(own.author || 'KolaFlow'), id };
    const ext = shelfExternalModule(id);
    if (ext) return { kind: 'external', label: '外部', name: String(ext.name || id), version: String(ext.version || ''), author: String(ext.author || ''), id };
    return { kind: 'unknown', label: '模块', name: String(id), version: '', author: '', id };
  }

  function shelfDateText(at) {
    const n = Number(at);
    if (!Number.isFinite(n) || n <= 0) return '';
    const d = new Date(n);
    if (!Number.isFinite(d.getTime())) return '';
    const pad = (v) => String(v).padStart(2, '0');
    return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function shelfTextLabel(btn, on, offText, onText) {
    const label = btn.getAttribute('aria-label');
    if (!label) return;
    const off = offText.replace(/\s+$/, '');
    const onLabel = onText.replace(/\s+$/, '');
    if (label === off || label === onLabel) {
      btn.setAttribute('aria-label', on ? onLabel : off);
      return;
    }
    let rest = '';
    if (label.startsWith(onText)) rest = label.slice(onText.length);
    else if (label.startsWith(offText)) rest = label.slice(offText.length);
    if (rest) btn.setAttribute('aria-label', (on ? onText : offText) + rest);
  }

  function shelfSetPressed(btn, on, offText, onText) {
    const next = String(Boolean(on));
    if (btn.getAttribute('aria-pressed') !== next) btn.setAttribute('aria-pressed', next);
    btn.classList.toggle('is-on', Boolean(on));
    shelfTextLabel(btn, Boolean(on), offText, onText);
  }

  function shelfUpdatesMarkup() {
    const state = shelfState();
    const enabled = state.enabled !== false;
    const updates = enabled ? state.updatesDetail() : [];
    const followCount = enabled ? state.ids('following').length : 0;
    const feedEvents = window.KolaFlowHomeFeed?.getState?.()?.events;
    const feedDead = window.KolaFlowHomeFeed?.getState?.()?.deadUrls;
    const recentFeed = [];
    if (Array.isArray(feedEvents) && feedEvents.length) {
      const seen = new Set();
      for (const ev of feedEvents) {
        if (!ev || ev.kind === 'removed' || !ev.id || seen.has(ev.id)) continue;
        if (feedDead && ev.rawUrl && feedDead.has(ev.rawUrl)) continue;
        seen.add(ev.id);
        recentFeed.push(ev);
        if (recentFeed.length >= 5) break;
      }
    }
    const fmtRelShort = (ev) => {
      const iso = ev?.kind === 'added'
        ? (ev.detectedAt || ev.commitDate || ev.updatedAt || '')
        : (ev.commitDate || ev.updatedAt || ev.detectedAt || '');
      const ms = Date.now() - Date.parse(iso);
      if (!Number.isFinite(ms) || ms < 0) return '';
      const min = Math.floor(ms / 60000);
      if (min < 1) return '刚刚';
      if (min < 60) return `${min} 分钟前`;
      const hr = Math.floor(min / 60);
      if (hr < 24) return `${hr} 小时前`;
      return `${Math.floor(hr / 24)} 天前`;
    };
    const recentFallback = !recentFeed.length
      ? [...activeModules]
        .filter((m) => m && m.version)
        .sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))
        .slice(0, 3)
      : [];
    const recentMarkup = recentFeed.length ? `
        <div class="shelf-recent">
          <p class="shelf-recent-title">全库最新变动</p>
          <ul class="shelf-recent-list">
            ${recentFeed.map((ev) => {
              const badge = ev.kind === 'added' ? '新增' : '更新';
              const rel = fmtRelShort(ev);
              const meta = [badge, ev.sourceName || '', rel].filter(Boolean).join(' · ');
              return `<li><button class="shelf-recent-item" type="button" data-shelf-open-module="${esc(ev.id)}" aria-label="查看 ${esc(ev.name || ev.id)} 详情">
                <b>${esc(ev.name || ev.id)}</b>
                <span>${esc(meta)}</span>
              </button></li>`;
            }).join('')}
          </ul>
        </div>` : (recentFallback.length ? `
        <div class="shelf-recent">
          <p class="shelf-recent-title">全库最新变动</p>
          <ul class="shelf-recent-list">
            ${recentFallback.map((m) => `
              <li><button class="shelf-recent-item" type="button" data-shelf-open-module="${esc(readKey(m))}" aria-label="查看 ${esc(m.name)} 详情">
                <b>${esc(m.name)}</b>
                <span>${esc(m.version ? 'v' + String(m.version).replace(/^v/i, '') : '')}${m.updated ? ' · ' + esc(String(m.updated).slice(5)) : ''}</span>
              </button></li>`).join('')}
          </ul>
        </div>` : '<p class="shelf-hint">暂无变动记录。</p>');

    let body = '';
    if (!enabled) {
      body = `<div class="shelf-empty">
        <span>验证 Telegram 身份后，可在这里查看已关注模块的版本变化。</span>
        <button class="btn btn-sm btn-outline-primary" type="button" data-shelf-open-explore="all">去发现</button>
      </div>`;
    } else if (updates.length) {
      const visible = updates.slice(0, 4);
      body = `<ul class="shelf-updates-list">
        ${visible.map((u) => {
          const info = shelfDisplayModule(u.id);
          return `<li><button class="shelf-update-row" type="button" data-shelf-open-module="${esc(state.originalId?.('following', u.id) || u.id)}" aria-label="查看有版本更新的 ${esc(info.name)}">
            <span class="shelf-update-copy">
              <span class="shelf-update-name">${esc(info.name)}</span>
              <span class="shelf-update-meta">${esc(info.label)} · 上次查看 ${esc(u.from || '未记录')}，当前 ${esc(u.to)}</span>
            </span>
            <span class="shelf-versions">${esc(u.from || '新')} → ${esc(u.to)}</span>
            ${svgIcon('chevron-right', 'tabler-icon-sm')}
          </button></li>`;
        }).join('')}
      </ul>
      ${updates.length > visible.length ? `<p class="shelf-hint">另有 ${updates.length - visible.length} 个关注模块有版本更新。</p>` : ''}`;
    } else if (followCount) {
      body = `<div class="shelf-empty">
        <span>已关注 ${followCount} 个模块，目前没有新的版本变化。</span>
        <button class="shelf-link" type="button" data-shelf-open-explore="following">查看全部关注 ${svgIcon('chevron-right', 'tabler-icon-sm')}</button>
      </div>`;
    } else {
      body = `<div class="shelf-empty">
        <span>还没有关注模块。关注后，这里会显示已关注模块的版本更新。</span>
        <button class="btn btn-sm btn-outline-primary" type="button" data-shelf-open-explore="all">去发现模块</button>
      </div>`;
    }

    return `
      <div class="shelf-updates-head">
        <h3>${svgIcon('heart')}关注更新</h3>
        ${enabled && followCount
          ? `<button class="shelf-link" type="button" data-shelf-open-explore="${updates.length ? 'updates' : 'following'}">${updates.length ? `有更新 ${updates.length}` : '全部关注'} ${svgIcon('chevron-right', 'tabler-icon-sm')}</button>`
          : ''}
      </div>
      <p class="shelf-hint shelf-tracking-note">仅跟踪已关注模块的版本变化，不代表已安装或已升级。</p>
      ${body}
      ${recentMarkup}`;
  }

  function ensureShelfUpdatesContainer() {
    if (typeof surgeEl === 'undefined' || !surgeEl) return null;
    let panel = document.getElementById('shelf-updates');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'shelf-updates';
      panel.className = 'shelf-updates';
      panel.setAttribute('aria-label', '关注更新与最近版本');
      const activeTab = document.querySelector('[data-cu-tab][aria-selected="true"]')?.getAttribute('data-cu-tab');
      panel.hidden = activeTab !== 'following';
      const tabs = surgeEl.querySelector('.surge-tabs');
      if (tabs) surgeEl.insertBefore(panel, tabs);
      else surgeEl.insertBefore(panel, surgeEl.firstChild);
    }
    return panel;
  }

  function syncShelfUpdatesPanel() {
    const panel = document.getElementById('shelf-updates');
    if (!panel) return;
    panel.innerHTML = shelfUpdatesMarkup();
  }
  window.KolaFlowSyncShelfUpdates = syncShelfUpdatesPanel;

  function profileFollowingMarkup() {
    const state = shelfState();
    if (state.enabled === false) return '<p class="shelf-empty">验证身份后可关注模块并记录上次查看版本。</p>';
    const following = state.snapshot().following;
    if (!following.length) return '<p class="shelf-empty">还没有关注模块。</p>';
    const updates = new Map(state.updatesDetail().map((u) => [u.id, u]));
    return `<ul class="shelf-list">
      ${following.slice(0, 5).map((entry) => {
        const info = shelfDisplayModule(entry.id);
        const pending = updates.get(entry.id);
        return `<li class="shelf-item">
          <button class="shelf-item-main" type="button" data-shelf-open-module="${esc(state.originalId?.('following', entry.id) || entry.id)}" aria-label="查看 ${esc(info.name)} 详情">
            <span class="shelf-row-icon" aria-hidden="true">${svgIcon(info.kind === 'own' ? 'package' : 'world')}</span>
            <span class="shelf-item-copy">
              <span class="shelf-item-name" data-shelf-module-name="${esc(entry.id)}">${esc(info.name)}</span>
              <span class="shelf-item-meta">
                <span>${esc(info.label)}${info.version ? ` · v${esc(String(info.version).replace(/^v/i, ''))}` : ''}</span>
                <span class="shelf-versions" data-shelf-update-badge="${esc(entry.id)}"${pending ? '' : ' hidden'}>${pending ? `${esc(pending.from || '新')} → ${esc(pending.to)}` : ''}</span>
              </span>
            </span>
          </button>
          <button class="shelf-toggle" type="button" data-shelf-follow="${esc(entry.id)}" aria-pressed="true" aria-label="取消关注 ${esc(info.name)}">${svgIcon('heart')}</button>
        </li>`;
      }).join('')}
    </ul>`;
  }

  function profileAuthorsMarkup() {
    const state = shelfState();
    if (state.enabled === false) return '<p class="shelf-empty">验证身份后可关注作者署名。</p>';
    const authors = state.snapshot().authors;
    if (!authors.length) return '<p class="shelf-empty">还没有关注作者。</p>';
    return `<ul class="shelf-list">
      ${authors.slice(0, 5).map((entry) => `<li class="shelf-item">
        <button class="shelf-item-main" type="button" data-shelf-open-explore="authors" data-shelf-author-name="${esc(entry.name)}" aria-label="查看作者 ${esc(entry.name)} 的模块">
          <span class="shelf-row-icon" aria-hidden="true">${svgIcon('users')}</span>
          <span class="shelf-item-copy">
            <span class="shelf-item-name">${esc(entry.name)}</span>
            <span class="shelf-item-meta">按署名分组 · 不代表平台认证用户</span>
          </span>
        </button>
        <button class="shelf-toggle" type="button" data-shelf-author="${esc(entry.name)}" aria-pressed="true" aria-label="取消关注 ${esc(entry.name)}">${svgIcon('user')}</button>
      </li>`).join('')}
    </ul>`;
  }

  function profileHistoryMarkup() {
    const state = shelfState();
    if (state.enabled === false) return '<p class="shelf-empty">验证身份后才会记录最近浏览。</p>';
    const history = state.snapshot().history;
    if (!history.length) return '<p class="shelf-empty">还没有浏览记录。成功打开模块后会自动记录。</p>';
    return `<ul class="shelf-list">
      ${history.slice(0, 5).map((entry) => {
        const info = shelfDisplayModule(entry.id);
        const when = shelfDateText(entry.at);
        const version = entry.version || info.version;
        return `<li class="shelf-item">
          <button class="shelf-item-main" type="button" data-shelf-open-module="${esc(state.originalId?.('history', entry.id) || entry.id)}" aria-label="再次查看 ${esc(info.name)}">
            <span class="shelf-row-icon" aria-hidden="true">${svgIcon('clock')}</span>
            <span class="shelf-item-copy">
              <span class="shelf-item-name" data-shelf-module-name="${esc(entry.id)}">${esc(info.name)}</span>
              <span class="shelf-item-meta">${esc(info.label)}${version ? ` · v${esc(String(version).replace(/^v/i, ''))}` : ''}${when ? ` · ${esc(when)}` : ''}</span>
            </span>
          </button>
        </li>`;
      }).join('')}
    </ul>`;
  }

  function syncProfileShelfMarkup() {
    // 只刷新历史列表（清除按钮在列表外，替换不会丢失其焦点）；关注列表按钮原地更新状态。
    const history = document.getElementById('profile-history-list');
    if (history) history.innerHTML = profileHistoryMarkup();
  }

  function applyShelfLabels() {
    const state = shelfState();
    const enabled = state.enabled !== false;
    const updates = new Map(enabled ? state.updatesDetail().map((u) => [u.id, u]) : []);
    for (const badge of document.querySelectorAll('[data-shelf-update-badge]')) {
      const id = badge.getAttribute('data-shelf-update-badge') || '';
      const pending = updates.get(id);
      badge.hidden = !pending;
      badge.textContent = pending ? `${pending.from || '新'} → ${pending.to}` : '';
    }
    for (const node of document.querySelectorAll('[data-shelf-module-name]')) {
      const id = node.getAttribute('data-shelf-module-name') || '';
      if (id) node.textContent = shelfDisplayModule(id).name;
    }
  }

  function ensureShelfExternalNames() {
    const state = shelfState();
    if (state.enabled === false) return;
    const ids = [...state.ids('following'), ...state.ids('externalFavs'), ...state.ids('history')];
    const missing = ids.some((id) => id && !shelfOwnModule(id) && !shelfExternalModule(id));
    if (!missing) return;
    if (typeof extLoaded !== 'undefined' && (extLoaded || extLoadPromise)) return;
    if (typeof ensureExternalLoaded !== 'function') return;
    ensureExternalLoaded().then(() => {
      applyShelfLabels();
      syncShelfUpdatesPanel();
    }).catch(() => {});
  }

  function refreshShelfViews() {
    const state = shelfState();
    const enabled = state.enabled !== false;
    for (const btn of document.querySelectorAll('[data-shelf-fav]')) {
      const id = btn.getAttribute('data-shelf-fav') || '';
      shelfSetPressed(btn, enabled && state.has(id), '收藏 ', '取消收藏 ');
    }
    for (const btn of document.querySelectorAll('[data-shelf-follow]')) {
      const id = btn.getAttribute('data-shelf-follow') || '';
      shelfSetPressed(btn, enabled && state.follows(id), '关注 ', '取消关注 ');
    }
    for (const btn of document.querySelectorAll('[data-shelf-author]')) {
      const name = btn.getAttribute('data-shelf-author') || '';
      shelfSetPressed(btn, enabled && state.followsAuthor(name), '关注 ', '取消关注 ');
    }
    const favBadge = document.getElementById('tide-favs-badge');
    if (favBadge) {
      const totalFav = activeFavoriteCount() + (enabled ? state.ids('externalFavs').length : 0);
      favBadge.hidden = totalFav <= 0;
      favBadge.textContent = totalFav > 99 ? '99+' : String(totalFav);
    }
    const dockDot = document.getElementById('dock-update-dot');
    if (dockDot) {
      const updCount = enabled ? state.ids('updates').length : 0;
      dockDot.hidden = updCount <= 0;
    }
    if (typeof document !== 'undefined' && document.body?.classList?.contains('is-drawer-open')) {
      if (typeof renderQoderDrawer === 'function') renderQoderDrawer();
    }
    for (const btn of document.querySelectorAll('[data-self-fav], [data-fav]')) {
      const key = btn.getAttribute('data-self-fav') || btn.getAttribute('data-fav') || '';
      const own = shelfOwnModule(key);
      shelfSetPressed(btn, Boolean(own && favs.has(readKey(own))), '收藏 ', '取消收藏 ');
    }
    for (const el of document.querySelectorAll('[data-shelf-count]')) {
      const kind = el.getAttribute('data-shelf-count');
      let count = 0;
      if (kind === 'favs') count = activeFavoriteCount() + (enabled ? state.ids('externalFavs').length : 0);
      else if (kind === 'following') count = enabled ? state.ids('following').length : 0;
      else if (kind === 'authors') count = enabled ? state.ids('authors').length : 0;
      else if (kind === 'history') count = enabled ? state.ids('history').length : 0;
      else if (kind === 'updates') count = enabled ? state.ids('updates').length : 0;
      el.textContent = String(count);
    }
    for (const btn of document.querySelectorAll('[data-shelf-clear-history]')) {
      const count = enabled ? state.ids('history').length : 0;
      btn.disabled = count === 0;
    }
    applyShelfLabels();
    syncProfileShelfMarkup();
    syncShelfUpdatesPanel();
    if (view === 'explore' && !modal.open && !extDetailEl.open) renderExplore();
  }

  function shelfOpenExplore(params) {
    if (typeof openExplore === 'function') { openExplore(params); return true; }
    if (typeof window !== 'undefined' && typeof window.openExplore === 'function') { window.openExplore(params); return true; }
    return false;
  }

  function openShelfModule(id) {
    if (typeof id !== 'string' || !id) return false;
    const own = shelfOwnModule(id);
    if (own) { openDetail(readKey(own)); return true; }
    const ext = shelfExternalModule(id);
    if (ext) { haptic('light'); openExtDetail(ext, null, { requestedId: id }); return true; }
    if (typeof ensureExternalLoaded === 'function') {
      ensureExternalLoaded().then(() => {
        const found = shelfExternalModule(id);
        if (found) { haptic('light'); openExtDetail(found, null, { requestedId: id }); return; }
        if (!shelfOpenExplore({ kind: 'updates' })) toast('模块暂时不可用');
      }).catch(() => toast('模块暂时不可用'));
      return true;
    }
    if (!shelfOpenExplore({ kind: 'updates' })) return false;
    return true;
  }

  function onShelfDelegatedClick(event) {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;

    const clearBtn = target.closest('[data-shelf-clear-history]');
    if (clearBtn) {
      event.preventDefault();
      const state = shelfState();
      if (state.enabled === false) { toast('验证身份后可使用'); return; }
      const ok = state.clearHistory();
      if (!ok) { haptic('error'); toast('清除失败，请稍后重试'); return; }
      haptic('selection');
      toast('已清除浏览记录');
      refreshShelfViews();
      return;
    }

    const openModule = target.closest('[data-shelf-open-module]');
    if (openModule) {
      event.preventDefault();
      openShelfModule(openModule.getAttribute('data-shelf-open-module') || '');
      return;
    }

    const openExploreBtn = target.closest('[data-shelf-open-explore]');
    if (openExploreBtn) {
      event.preventDefault();
      const kind = openExploreBtn.getAttribute('data-shelf-open-explore') || 'all';
      const params = { kind };
      const author = openExploreBtn.getAttribute('data-shelf-author-name');
      if (author) params.author = author;
      if (!shelfOpenExplore(params)) toast('浏览页暂不可用');
      return;
    }

    const favBtn = target.closest('[data-shelf-fav]');
    if (favBtn) {
      event.preventDefault();
      event.stopPropagation();
      const state = shelfState();
      if (state.enabled === false) { haptic('error'); toast('验证身份后可使用收藏'); return; }
      const id = favBtn.getAttribute('data-shelf-fav') || '';
      const KS = window.KolaShelf;
      if (!KS || typeof KS.isValidId !== 'function' || !KS.isValidId(id)) { toast('无效的模块 ID'); return; }
      const isOn = state.has(id);
      if (!isOn && !shelfExternalModule(id)) { toast('该模块暂不可收藏'); return; }
      const next = !isOn;
      if (!state.setExternalFav(id, next)) { haptic('error'); toast('保存失败，请稍后重试'); return; }
      haptic('selection');
      refreshShelfViews();
      toast(next ? '已收藏' : '已取消收藏');
      return;
    }

    const followBtn = target.closest('[data-shelf-follow]');
    if (followBtn) {
      event.preventDefault();
      event.stopPropagation();
      const state = shelfState();
      if (state.enabled === false) { haptic('error'); toast('验证身份后可使用关注'); return; }
      const id = followBtn.getAttribute('data-shelf-follow') || '';
      const KS = window.KolaShelf;
      if (!KS || typeof KS.isValidId !== 'function' || !KS.isValidId(id)) { toast('无效的模块 ID'); return; }
      const own = shelfOwnModule(id);
      const ext = own ? null : shelfExternalModule(id);
      const isOn = state.follows(id);
      if (!isOn && !own && !ext) { toast('该模块暂不可关注'); return; }
      let ok;
      if (!isOn) {
        const version = own ? String(own.version || '') : String(ext.version || '');
        const author = own ? String(own.author || 'KolaFlow') : String(ext.author || '');
        ok = state.setModuleFollow(id, true, version, author);
      } else {
        ok = state.setModuleFollow(id, false);
      }
      if (!ok) { haptic('error'); toast('保存失败，请稍后重试'); return; }
      haptic('selection');
      refreshShelfViews();
      toast(!isOn ? '已关注，版本变化会显示在这里' : '已取消关注');
      return;
    }

    const authorBtn = target.closest('[data-shelf-author]');
    if (authorBtn) {
      event.preventDefault();
      event.stopPropagation();
      const state = shelfState();
      if (state.enabled === false) { haptic('error'); toast('验证身份后可使用关注'); return; }
      const rawName = authorBtn.getAttribute('data-shelf-author') || '';
      const KS = window.KolaShelf;
      const clean = KS && typeof KS.normalizeAuthor === 'function' ? KS.normalizeAuthor(rawName) : rawName.trim();
      if (!clean) { toast('无效的作者署名'); return; }
      const isOn = state.followsAuthor(clean);
      if (!isOn && !shelfAuthorExists(clean)) { toast('该署名暂不可关注'); return; }
      if (!state.setAuthorFollow(clean, !isOn)) { haptic('error'); toast('保存失败，请稍后重试'); return; }
      haptic('selection');
      refreshShelfViews();
      toast(!isOn ? '已关注作者署名' : '已取消关注作者');
      return;
    }

    const selfFav = target.closest('[data-self-fav]');
    if (selfFav) {
      event.preventDefault();
      event.stopPropagation();
      if (!hasVerifiedIdentity()) { haptic('error'); toast('验证身份后可使用收藏'); return; }
      const key = selfFav.getAttribute('data-self-fav') || '';
      const own = shelfOwnModule(key) || resolveModule(key);
      if (!own) return;
      const stable = readKey(own);
      const next = !favs.has(stable);
      if (next) favs.add(stable); else favs.delete(stable);
      haptic('selection');
      prefs.set('favs', JSON.stringify([...favs]));
      refreshShelfViews();
      if (typeof renderStatusFilters === 'function' && listEl) {
        renderStatusFilters(libraryBaseItems());
      }
      toast(next ? '已收藏' : '已取消收藏');
      return;
    }
  }

  document.addEventListener('click', onShelfDelegatedClick);
  if (typeof window !== 'undefined') {
    window.shelfState = shelfState;
  }

  // 搜索词先按 HTML 转义，再转义独立捕获组中的正则元字符。
  function highlight(text, q) {
    const safe = esc(String(text ?? ''));
    if (!q) return safe;
    const literal = esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(${literal})`, 'gi');
    return safe.replace(re, '<mark>$1</mark>');
  }

  let toastTimer = 0;
  function toast(msg, opts = {}) {
    toastEl.textContent = msg;
    toastEl.classList.toggle('toast-strong', Boolean(opts.strong));
    if (!toastEl.matches(':popover-open')) toastEl.showPopover();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('toast-strong');
      if (toastEl.matches(':popover-open')) toastEl.hidePopover();
    }, opts.duration || 1800);
  }

  function moduleIconMarkup(m) {
    // 先输出本地回退图标，远程 App 图标成功加载后再覆盖其上；图标只承担识别，不嵌套额外链接。
    const fallback = m.iconId
      ? `<svg class="sprite-icon" aria-hidden="true"><use href="icons.svg#${esc(m.iconId)}"></use></svg>`
      : `<span class="icon-glyph" aria-hidden="true">${esc(CATEGORY_ICON[m.category] || '其')}</span>`;
    const image = m.icon
      ? `<img src="${esc(m.icon)}" width="38" height="38" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback-icon="${esc(m.iconId || 'i-box')}">`
      : '';
    return `<span class="icon" aria-hidden="true">${fallback}${image}</span>`;
  }

  const UTC_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const STABLE_KEY_RE = /^[a-z][a-z0-9._-]*:[^\s]+$/i;

  // 可信日期只接受真实存在的 UTC 日历日；不接受构建/同步/更新时间补位。
  function parseUtcDate(value) {
    if (typeof value !== 'string' || !UTC_DATE_RE.test(value)) return NaN;
    const time = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(time)) return NaN;
    return new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
  }

  function validUtcDate(value) {
    return Number.isFinite(parseUtcDate(value)) ? value : '';
  }

  const readKey = (m) => {
    if (!m || typeof m !== 'object') return '';
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    return id || String(m.name ?? '');
  };

  const isStableModuleKey = (value) => typeof value === 'string' && STABLE_KEY_RE.test(value);

  // 唯一身份索引：同名/同 ID 不猜测，缺 ID 条目回退到名称。
  function buildModuleIndex(modules) {
    const list = [];
    const byKey = new Map();
    const byName = new Map();
    for (const m of Array.isArray(modules) ? modules : []) {
      if (!m || typeof m !== 'object') continue;
      list.push(m);
      const key = readKey(m);
      if (key) {
        if (!byKey.has(key)) byKey.set(key, []);
        byKey.get(key).push(m);
      }
      if (typeof m.name === 'string' && m.name) {
        if (!byName.has(m.name)) byName.set(m.name, []);
        byName.get(m.name).push(m);
      }
    }
    return { list, byKey, byName };
  }

  // 接受稳定 ID、唯一旧名称或唯一新名称；歧义时返回 null。
  function resolveModule(target, modules = data) {
    if (typeof target !== 'string' || !target) return null;
    const index = buildModuleIndex(modules);
    const keyHits = index.byKey.get(target) || [];
    const nameHits = index.byName.get(target) || [];
    if (keyHits.length === 1 && nameHits.length === 0) return keyHits[0];
    if (keyHits.length === 0 && nameHits.length === 1) {
      const key = readKey(nameHits[0]);
      return (index.byKey.get(key) || []).length === 1 ? nameHits[0] : null;
    }
    if (keyHits.length === 1 && nameHits.length === 1 && keyHits[0] === nameHits[0]) return keyHits[0];
    return null;
  }

  function isKnownModuleTarget(target, modules = data) {
    if (typeof target !== 'string' || !target) return false;
    return modules.some((m) => m && typeof m === 'object' && (readKey(m) === target || m.name === target));
  }

  function moduleIconTone(m) {
    const cat = String(m?.category || '');
    if (cat === '去广告' || cat === '广告拦截') return 'teal';
    if (cat === '面板') return 'blue';
    if (cat === '代理' || cat === '网络工具') return 'plum';
    if (m?.mitm === '需要') return 'amber';
    if (m?.mitm === '不需要') return 'green';
    return 'teal';
  }

  function setModalIcon(module) {
    const m = resolveModule(module);
    modalIconEl.hidden = !m;
    if (m) modalIconEl.dataset.tone = moduleIconTone(m);
    else delete modalIconEl.dataset.tone;
    modalIconEl.innerHTML = m ? moduleIconMarkup(m) : '';
  }

  function clearModalIcon() {
    modalIconEl.hidden = true;
    delete modalIconEl.dataset.tone;
    modalIconEl.innerHTML = '';
  }

  function hasNewLifecycle(m, today = Date.now()) {
    if (!m || typeof m !== 'object' || m.status === 'removed') return false;
    const first = parseUtcDate(m.firstSeenAt);
    return Number.isFinite(first) && first <= today && today - first < 14 * 86400000;
  }

  function hasUpdatedLifecycle(m, viewed) {
    return Boolean(m && typeof m === 'object' && m.status !== 'removed' &&
      typeof viewed === 'string' && viewed &&
      typeof m.version === 'string' && m.version && viewed !== m.version);
  }

  // 收录日按 UTC 日历日，采用 [收录日, 收录日 + 14 天)。目录没有可信日期时不推断。
  function moduleLifecycle(m, viewed, today = Date.now()) {
    if (!m || typeof m !== 'object' || m.status === 'removed') return [];
    const labels = [];
    if (hasNewLifecycle(m, today)) labels.push('NEW');
    if (hasUpdatedLifecycle(m, viewed)) labels.push('UPDATED');
    if (m.releaseChannel === 'beta') labels.push('BETA');
    if (m.experimental === true) labels.push('EXPERIMENTAL');
    return labels.slice(0, 2);
  }

  // 旧名称只在当前目录唯一映射时迁移；稳定 ID 历史（含下架保留项）原样保留。
  function migrateModuleReads(modules, saved) {
    const source = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    const hasOwn = (key) => Object.prototype.hasOwnProperty.call(source, key);
    const index = buildModuleIndex(modules);
    const result = Object.create(null);
    for (const m of index.list) {
      const key = readKey(m);
      if (!key || (index.byKey.get(key) || []).length !== 1) continue;
      let value;
      if (hasOwn(key) && typeof source[key] === 'string' && source[key]) value = source[key];
      else if (typeof m.name === 'string' && m.name && (index.byName.get(m.name) || []).length === 1 &&
               !index.byKey.has(m.name) && hasOwn(m.name) && typeof source[m.name] === 'string' && source[m.name]) {
        value = source[m.name];
      }
      if (value) result[key] = value;
    }
    for (const savedKey of Object.keys(source)) {
      if (hasOwnResult(result, savedKey)) continue;
      if ((index.byKey.get(savedKey) || []).length === 0 && (index.byName.get(savedKey) || []).length === 0 &&
          isStableModuleKey(savedKey) && typeof source[savedKey] === 'string' && source[savedKey]) {
        result[savedKey] = source[savedKey];
      }
    }
    return result;
  }

  function hasOwnResult(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function migrateModuleFavorites(modules, saved) {
    const index = buildModuleIndex(modules);
    const result = [];
    const added = new Set();
    const push = (value) => {
      if (!added.has(value)) {
        added.add(value);
        result.push(value);
      }
    };
    for (const value of Array.isArray(saved) ? saved : []) {
      if (typeof value !== 'string' || !value) continue;
      const keyHits = index.byKey.get(value) || [];
      if (keyHits.length === 1) { push(value); continue; }
      if (keyHits.length > 1) continue;
      const nameHits = index.byName.get(value) || [];
      if (nameHits.length === 1) {
        const key = readKey(nameHits[0]);
        if (key && (index.byKey.get(key) || []).length === 1) push(key);
        continue;
      }
      if (nameHits.length > 1) continue;
      if (isStableModuleKey(value)) push(value);
    }
    return result;
  }

  function moduleLifecycleMarkup(labels) {
    return labels.map((label) => `<span class="pill lifecycle-${label.toLowerCase()}">${label}</span>`).join('');
  }


  // 自研与外部版本只按契约中的人工核定映射整合，不按名称模糊归组。
  const EXT_ID_RE = /^(?!kolaflow:)[a-z0-9][a-z0-9-]*:[A-Za-z0-9._~-]+$/;
  // same = 同 App、同主要功能；related = 签到/解锁/桌面/综合包等相邻功能。
  function externalVersionRefs(m) {
    const refs = Array.isArray(m?.externalVersions) ? m.externalVersions : [];
    const byId = extLoaded ? getCatalogIndex()?.externalById : null;
    const links = new Map();
    for (const ref of refs) {
      if (!ref || typeof ref !== 'object') continue;
      const id = typeof ref.id === 'string' ? ref.id.trim() : '';
      if (!EXT_ID_RE.test(id) || (ref.relation !== 'same' && ref.relation !== 'related')) continue;
      const target = byId?.get(id)?.id || id;
      if (!links.has(target) || ref.relation === 'same') links.set(target, ref.relation);
    }
    return Array.from(links, ([id, relation]) => ({ id, relation }));
  }

  function externalVersionOwners(externalId) {
    if (typeof externalId !== 'string' || !externalId) return [];
    const index = getCatalogIndex();
    if (!index || typeof index.owners !== 'function') return [];
    const owners = index.owners(externalId);
    if (!Array.isArray(owners)) return [];
    return [...owners].sort((a, b) => (a.relation === b.relation ? 0 : a.relation === 'same' ? -1 : 1));
  }

  function availableExternalVersions(m) {
    if (!extLoaded) return extLoadFailed ? [] : null;
    const index = getCatalogIndex();
    const byId = index && index.externalById;
    if (!byId || typeof byId.get !== 'function') return [];
    return externalVersionRefs(m)
      .map((ref) => ({ ...ref, item: byId.get(ref.id) }))
      .filter((entry) => entry.item && entry.item.status !== 'removed' && !isConvertedHold(entry.item));
  }

  function externalVersionCount(m) {
    const available = availableExternalVersions(m);
    return available ? available.length : 0;
  }

  function externalRelationLabel(relation) {
    return relation === 'same' ? '外部同类版本' : '相关版本';
  }

  function moduleCardLabel(m, labels) {
    const count = externalVersionCount(m);
    return ['查看 ' + m.name + ' 详情', 'KolaFlow', '版本 ' + (m.version || ''),
      (MITM_LABEL[m.mitm]?.text || m.mitm || '不涉及'),
      count ? `另有 ${count} 个外部版本` : '', ...labels].filter(Boolean).join('，');
  }

  function card(m) {
    const mitm = MITM_LABEL[m.mitm] || { cls: 'mitm-na', text: m.mitm || '不涉及' };
    const iconWrap = moduleIconMarkup(m);
    const key = readKey(m);
    const isFav = favs.has(key);
    const statusLabels = moduleLifecycle(m, seen[key]);
    const versionCount = externalVersionCount(m);
    return `
      <article class="module-cell list-group-item" data-card="${esc(key)}">
        <button class="module-hit" data-detail="${esc(key)}" type="button" aria-label="${esc(moduleCardLabel(m, statusLabels))}">
          ${iconWrap}
          <span class="module-copy">
            <span class="module-title-row">
              <span class="name">${esc(m.name)}</span>
              <span class="module-lifecycle">${moduleLifecycleMarkup(statusLabels)}</span>
              <span class="ver">${esc(m.version)}${m.updated ? ` · ${esc(String(m.updated).slice(5))}` : ''}</span>
            </span>
            <span class="module-meta">
              <span class="status-dot ${mitm.cls}"></span>
              <span><span class="source-pill">KolaFlow</span> · ${esc(mitm.text)}${(Array.isArray(m.abilities) ? m.abilities : []).filter((a) => a === 'Script' || a === 'Panel' || a === '可配参数').map((a) => ' · ' + esc(a === 'Script' ? '含脚本' : a === 'Panel' ? '含面板' : a)).join('')}${versionCount ? ` · 另有 ${versionCount} 个版本` : ''}</span>
            </span>
          </span>
        </button>
        <button class="fav btn btn-icon btn-ghost-secondary${isFav ? ' on' : ''}" data-fav="${esc(key)}" type="button" aria-label="${isFav ? '取消收藏' : '收藏'} ${esc(m.name)}" aria-pressed="${isFav}">${svgIcon('star')}</button>
      </article>`;
  }

  const STATUS_FILTERS = [
    { key: 'all', label: '全部' },
    { key: 'new', label: '新加入' },
    { key: 'updated', label: '有更新' },
    { key: 'beta', label: 'Beta' },
    { key: 'favs', label: '收藏' },
  ];
  const STATUS_EMPTY = {
    new: '没有新加入的模块',
    updated: '没有待查看更新的模块',
    beta: '没有 Beta 模块',
    favs: '还没有收藏的模块',
  };

  function activeFavoriteCount() {
    const keys = new Set(activeModules.map(readKey).filter(Boolean));
    let count = 0;
    for (const key of keys) if (favs.has(key)) count += 1;
    return count;
  }

  // 个人空间提供的书架状态；未接入时保持只读空态，不伪造收藏/关注。
  function shelfHasExternal(id) { return Boolean(id && shelfState().has(id)); }
  function shelfFollows(id) { return Boolean(id && shelfState().follows(id)); }
  function shelfFollowsAuthor(name) { return Boolean(name && shelfState().followsAuthor(name)); }
  function shelfIds(kind) { return shelfState().ids(kind); }

  function catalogFactsText(m) {
    try {
      if (window.KolaCatalog && typeof window.KolaCatalog.facts === 'function') {
        const facts = window.KolaCatalog.facts(m);
        if (facts && typeof facts === 'object') {
          return [facts.mitm, facts.script, facts.params].filter(Boolean).join(' · ');
        }
      }
    } catch { /* 忽略 */ }
    const mitm = MITM_LABEL[m?.mitm]?.text || (m?.mitm ? `MITM ${m.mitm}` : 'MITM 未知');
    const script = (m?.script || (Array.isArray(m?.abilities) && m.abilities.includes('Script'))) ? '含脚本' : '无脚本';
    const params = (Array.isArray(m?.abilities) && m.abilities.includes('可配参数')) ? '可配参数' : '未声明参数';
    return [mitm, script, params].join(' · ');
  }

  function moduleMatchesStatus(m, filter, today = Date.now()) {
    if (!isModuleActive(m)) return false;
    if (filter === 'all') return true;
    if (filter === 'new') return hasNewLifecycle(m, today);
    if (filter === 'updated') return hasUpdatedLifecycle(m, seen[readKey(m)]);
    if (filter === 'beta') return m.releaseChannel === 'beta';
    if (filter === 'favs') return favs.has(readKey(m));
    return true;
  }

  function statusCounts(base, today = Date.now()) {
    const counts = { all: 0, new: 0, updated: 0, beta: 0, favs: 0 };
    for (const m of Array.isArray(base) ? base : []) {
      if (!isModuleActive(m)) continue;
      counts.all += 1;
      if (hasNewLifecycle(m, today)) counts.new += 1;
      if (hasUpdatedLifecycle(m, seen[readKey(m)])) counts.updated += 1;
      if (m.releaseChannel === 'beta') counts.beta += 1;
      if (favs.has(readKey(m))) counts.favs += 1;
    }
    return counts;
  }

  function tideFactsPills(m) {
    const pills = [];
    const abilities = Array.isArray(m?.abilities) ? m.abilities : [];
    if (m?.mitm === '不需要') pills.push('<span class="tide-pill is-ok">免 MITM</span>');
    else if (m?.mitm === '需要') pills.push('<span class="tide-pill is-warn">需 MITM</span>');
    else if (abilities.includes('Panel')) pills.push('<span class="tide-pill">面板</span>');
    else if (m?.mitm === '不涉及') pills.push('<span class="tide-pill">纯规则</span>');
    if (m?.script || abilities.includes('Script')) pills.push('<span class="tide-pill">含脚本</span>');
    if (abilities.includes('可配参数')) pills.push('<span class="tide-pill">可配参数</span>');
    if (m?.updated) pills.push(`<span class="tide-meta-note">${esc(String(m.updated).slice(5))}</span>`);
    return pills.join('');
  }

  function tideHomeRow(m) {
    const key = readKey(m);
    const isFav = favs.has(key);
    const tone = moduleIconTone(m);
    return `<article class="tide-row">
      <button class="hit tide-hit" data-detail="${esc(key)}" type="button" aria-label="查看 ${esc(m.name)} 详情">
        <span class="pic tide-pic" data-tone="${tone}">${moduleIconMarkup(m)}</span>
        <span class="content tide-copy">
          <span class="title tide-title"><span class="name">${esc(m.name)}</span>${m.version ? `<span class="ver">${esc(m.version)}</span>` : ''}</span>
          <span class="meta tide-pills">${tideFactsPills(m)}</span>
        </span>
      </button>
      <button class="mark tide-mark" type="button" data-self-fav="${esc(key)}" aria-label="${isFav ? '取消收藏' : '收藏'} ${esc(m.name)}" aria-pressed="${isFav}">${svgIcon('bookmark')}</button>
    </article>`;
  }

  window.KolaFlowOpenModule = openShelfModule;

  function homeRecentFallbackMarkup() {
    const byUpdated = (a, b) => {
      const av = String(a.updated || '');
      const bv = String(b.updated || '');
      if (av === bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      return bv.localeCompare(av);
    };
    const recent = [...activeModules].sort(byUpdated).slice(0, 6);
    return recent.length ? recent.map(tideHomeRow).join('') : '<p class="intro">目录中暂时没有可展示的模块。</p>';
  }

  function homeRecentSkeletonMarkup() {
    const row = '<div class="tide-skeleton-row"><span class="tide-skeleton-bar tide-skeleton-icon" aria-hidden="true"></span><span class="tide-skeleton-lines" aria-hidden="true"><span class="tide-skeleton-bar is-title"></span><span class="tide-skeleton-bar is-sub"></span></span></div>';
    return `<div class="tide-skeleton tide-loading" role="status" aria-label="正在加载全库最近更新">${row.repeat(4)}<div class="tide-skeleton-status"><span>正在读取全库最近更新…</span></div></div>`;
  }

  window.KolaFlowRenderHomeRecentFallback = () => {
    const list = document.getElementById('home-recent-list');
    if (!list) return;
    list.innerHTML = homeRecentFallbackMarkup();
    list.removeAttribute('aria-busy');
  };

  function renderHome() {
    if (!homeContentEl) return;
    const simple = activeModules.filter((m) => m && m.mitm === '不需要' &&
      Array.isArray(m.abilities) && m.abilities.includes('Rule') &&
      !m.abilities.includes('Script') && !m.script);
    const artEl = document.getElementById('tide-art');
    const art = artEl ? artEl.innerHTML : '';
    const quick = [
      { label: '去广告', sub: '清爽去干扰', icon: 'shield-lock', topic: '去广告' },
      { label: '面板', sub: '流量速览', icon: 'chart-bar', topic: '实用面板' },
      { label: '网络工具', sub: '连通诊断', icon: 'wifi', topic: '网络工具' },
      { label: '全部模块', sub: '更多模块', icon: 'world', view: 'explore' },
    ];
    const topicMeta = (topicId, fallbackOwn) => {
      const api = window.__tideExplore;
      const summary = api && typeof api.topicSummary === 'function' ? api.topicSummary(topicId) : null;
      if (summary) {
        return `${summary.total} 个模块`;
      }
      return `${fallbackOwn} 个模块`;
    };
    const panelFallback = activeModules.filter((m) => m && (m.category === '面板' || (Array.isArray(m.abilities) && m.abilities.includes('Panel')))).length;
    const netFallback = activeModules.filter((m) => m && ['代理', '其它'].includes(m.category)).length;
    const collections = [
      { title: '极简无证书套装', desc: '免 MITM 纯规则，开箱即稳', badge: '新手必装', tone: 'is-ok', meta: topicMeta('轻量去广告', simple.length), topic: '轻量去广告' },
      { title: '面板与状态监控', desc: '流量余量、延迟与状态速览', badge: '进阶效率', tone: 'is-blue', meta: topicMeta('实用面板', panelFallback), topic: '实用面板' },
      { title: '网络与分流工具', desc: '代理、分流与连通性优化', badge: '常用推荐', tone: 'is-plum', meta: topicMeta('网络工具', netFallback), topic: '网络工具' },
      { title: '去广告与净化', desc: '开屏、信息流与弹窗干扰清理', badge: '热门专题', tone: 'is-ok', meta: topicMeta('去广告', simple.length), topic: '去广告' },
    ];
    homeContentEl.innerHTML = `
      <button class="lookup tide-lookup tide-home-search" data-home-search type="button">
        ${svgIcon('search')}<span>搜索模块、作者或功能</span>
      </button>
      <button class="topic tide-topic" data-home-view="surge" type="button" aria-label="查看 Tide 潮汐动态">
        ${art}
        <span class="tide-topic-copy">
          <span class="tagline">${svgIcon('sparkles')} TIDE · 潮汐</span>
          <strong id="home-hero-title">潮起潮落，<br>好模块自会靠岸</strong>
          <span class="dek" id="home-hero-sub">精选 Surge 模块与持续同步目录</span>
          <span class="button">查看动态 ${svgIcon('arrow-right')}</span>
        </span>
      </button>
      <div class="quick tide-quick">
        ${quick.map((item) => `<button type="button" ${item.topic ? `data-home-topic="${esc(item.topic)}"` : item.view ? `data-home-view="${esc(item.view)}"` : `data-home-scene="${esc(item.scene)}"`}>
          <span class="tile">${svgIcon(item.icon)}</span><span class="tide-quick-copy"><span>${esc(item.label)}</span><small>${esc(item.sub)}</small></span>
        </button>`).join('')}
      </div>
      <div class="line tide-line">
        <h2>最近更新</h2>
        <div class="tide-line-actions">
          <button class="link tide-link" id="home-stack-toggle" type="button" data-home-stack-toggle aria-pressed="false">展开</button>
          <button class="link tide-link" data-home-view="explore" type="button">全部模块${svgIcon('chevron-right')}</button>
        </div>
      </div>
      <div class="tide-home-list" id="home-recent-list" aria-busy="true">
        ${homeRecentSkeletonMarkup()}
      </div>
      <span class="sr-only" data-home-fav-count>收藏 ${activeFavoriteCount()} 个模块</span>`;
    const stackToggle = document.getElementById('home-stack-toggle');
    if (stackToggle) {
      stackToggle.addEventListener('click', () => {
        const list = document.getElementById('home-recent-list');
        if (!list) return;
        const flat = list.classList.toggle('is-flat');
        list.classList.toggle('xstack', !flat);
        stackToggle.textContent = flat ? '叠卡' : '展开';
        stackToggle.setAttribute('aria-pressed', String(flat));
      });
    }
    if (window.KolaFlowHomeFeed && typeof window.KolaFlowHomeFeed.mount === 'function') {
      window.KolaFlowHomeFeed.mount();
    }
  }

  function renderTabs() {
    const all = ['全部', ...categories];
    categorySelectEl.innerHTML = all.map((c) => `
      <option value="${esc(c)}"${c === current ? ' selected' : ''}>${c === '全部' ? '全部模块' : esc(c)}</option>`
    ).join('');
    categorySelectEl.value = current;
    if (categoryChipsEl) {
      categoryChipsEl.innerHTML = all.map((c) => `
        <button class="nav-link category-chip" data-category="${esc(c)}" type="button" aria-pressed="${c === current}">${esc(c === '全部' ? '全部' : c)}</button>`
      ).join('');
    }
    favFilterEl.setAttribute('aria-pressed', String(statusFilter === 'favs'));
    permissionFilterEl.classList.toggle('is-ready', whitelisted);
    permissionFilterEl.setAttribute('aria-label', permissionMessage());
    permissionFilterEl.innerHTML = svgIcon(whitelisted ? 'circle-check' : 'shield-lock');
  }

  function syncCategoryURL(next) {
    const url = new URL(location.href);
    if (next === '全部') url.searchParams.delete('cat');
    else url.searchParams.set('cat', next);
    history.replaceState(history.state, '', url);
  }

  function syncStatusURL(next) {
    const url = new URL(location.href);
    if (next === 'all') url.searchParams.delete('status');
    else url.searchParams.set('status', next);
    if (url.searchParams.get('cat') === '收藏') url.searchParams.delete('cat');
    history.replaceState(history.state, '', url);
  }

  function libraryBaseItems() {
    const q = searchQuery.trim().toLowerCase();
    let items = activeModules;
    if (current !== '全部') items = items.filter((m) => m.category === current);
    if (quickFilter === 'mitm') items = items.filter((m) => m.mitm === '需要');
    else if (quickFilter === 'script') items = items.filter((m) => Boolean(m.script));
    else if (quickFilter === 'params') items = items.filter((m) => (m.abilities || []).includes('可配参数'));
    if (q) {
      items = items.filter((m) => {
        const externalText = (availableExternalVersions(m) || [])
          .flatMap(({ item }) => [item.name, item.author, item.category])
          .join(' ');
        return [m.name, m.desc, m.category, m.tag, m.mitm, 'KolaFlow', externalText]
          .join(' ').toLowerCase().includes(q);
      });
    }
    return items;
  }

  function renderStatusFilters(base = libraryBaseItems(), today = Date.now()) {
    if (!statusFiltersEl) return;
    const counts = statusCounts(base, today);
    statusFiltersEl.innerHTML = STATUS_FILTERS.map(({ key, label }) => `
      <button class="status-filter" data-status-filter="${key}" type="button" aria-pressed="${key === statusFilter}">
        <span>${esc(label)}</span><span class="status-filter-count">${counts[key]}</span>
      </button>`).join('');
    if (favFilterEl) favFilterEl.setAttribute('aria-pressed', String(statusFilter === 'favs'));
  }

  function selectStatus(next) {
    if (!STATUS_FILTERS.some((filter) => filter.key === next)) return;
    if (next === statusFilter) return;
    statusFilter = next;
    syncStatusURL(next);
    haptic('selection');
    renderList();
  }

  function resetLibraryFilters() {
    searchQuery = '';
    if (libSearchEl) libSearchEl.value = '';
    quickFilter = 'all';
    statusFilter = 'all';
    current = '全部';
    prefs.set('tab', '全部');
    const url = new URL(location.href);
    for (const key of ['q', 'cat', 'filter', 'status']) url.searchParams.delete(key);
    history.replaceState(history.state, '', url);
    renderTabs();
    renderList();
  }

  function renderList() {
    const q = searchQuery.trim().toLowerCase();
    const base = libraryBaseItems();
    const today = Date.now();
    renderStatusFilters(base, today);
    let items = statusFilter === 'all' ? base : base.filter((m) => moduleMatchesStatus(m, statusFilter, today));
    if (listSort === 'recent') {
      items = [...items].sort((a, b) => {
        const aUpdated = String(a.updated || '');
        const bUpdated = String(b.updated || '');
        if (aUpdated === bUpdated) return 0;
        if (!aUpdated) return 1;
        if (!bUpdated) return -1;
        return bUpdated.localeCompare(aUpdated);
      });
    }
    if (countEl) countEl.textContent = `共 ${items.length} 个模块`;
    if (summaryMetaEl) {
      const groupCount = new Set(items.map((m) => m.category)).size;
      const mitmCount = items.filter((m) => m.mitm === '需要').length;
      summaryMetaEl.textContent = `${groupCount} 个分类 · ${mitmCount} 个需 MITM`;
    }
    if (!items.length) {
      let message;
      if (q) message = `没有匹配「${searchQuery.trim()}」的模块`;
      else if (quickFilter !== 'all') message = '当前筛选没有模块';
      else if (statusFilter !== 'all') message = current !== '全部' ? '当前筛选没有模块' : STATUS_EMPTY[statusFilter];
      else if (current !== '全部') message = '当前分类没有模块';
      else message = '还没有模块';
      listEl.innerHTML = `
        <div class="empty">
          <span>${esc(message)}</span>
          <button class="btn btn-outline-primary empty-action" data-empty-all type="button">浏览全部</button>
        </div>`;
    } else if (listSort === 'recent') {
      const title = q ? '搜索结果' : '最近更新';
      listEl.innerHTML = `
        <section class="module-group" aria-labelledby="module-group-recent">
          <div class="module-group-head">
            <h2 id="module-group-recent">${title}</h2>
            <span class="module-group-count badge">${items.length}</span>
          </div>
          <div class="module-cells list-group">${items.map(card).join('')}</div>
        </section>`;
    } else {
      const groups = new Map();
      for (const m of items) {
        if (!groups.has(m.category)) groups.set(m.category, []);
        groups.get(m.category).push(m);
      }
      listEl.innerHTML = [...groups].map(([category, list]) => `
        <section class="module-group" aria-labelledby="module-group-${esc(categories.indexOf(category))}">
          <div class="module-group-head">
            <h2 id="module-group-${esc(categories.indexOf(category))}">${esc(category)}</h2>
            <span class="module-group-count badge">${list.length}</span>
          </div>
          <div class="module-cells list-group">${list.map(card).join('')}</div>
        </section>`).join('');
    }
    if (listSortEl) {
      const recent = listSort === 'recent';
      listSortEl.textContent = recent ? '按分类' : '按更新';
      listSortEl.setAttribute('aria-pressed', String(recent));
    }
    if (quickFiltersEl) {
      for (const btn of quickFiltersEl.querySelectorAll('[data-quick-filter]')) {
        btn.setAttribute('aria-pressed', String(btn.getAttribute('data-quick-filter') === quickFilter));
      }
    }
  }

  // ---- 外部模块库：会话内读取同源分片目录 ----
  const EXT_CACHE_KEY = 'ext:catalog:v4';
  const EXT_TTL = 24 * 3600 * 1000;
  const EXT_DATE_FORMATTER = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const EXT_RELATIVE_FORMATTER = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' });
  const EXT_CATEGORY_HUE = {
    '广告拦截': 305, '应用净化': 150, '应用解锁': 330, '流媒体': 350,
    '脚本增强': 195, 'Apple 服务': 305, '字幕翻译': 220, '规则分流': 85, '网络工具': 255,
  };
  const extEl = document.getElementById('external');
  const extListEl = document.getElementById('ext-list');
  const extMoreEl = document.getElementById('ext-load-more');
  const extMetaEl = document.getElementById('ext-meta');
  const extSearchEl = document.getElementById('ext-search');
  const extActiveEl = document.getElementById('ext-active');
  const extSortEl = document.getElementById('ext-sort');
  const extFilterEl = document.getElementById('ext-filter');
  const extFilterToggleEl = document.getElementById('ext-filter-toggle');
  const extFilterBadgeEl = document.getElementById('ext-filter-badge');
  const extFilterCategoriesEl = document.getElementById('ext-filter-categories');
  const extFilterTagsEl = document.getElementById('ext-filter-tags');
  const extFilterApplyEl = document.getElementById('ext-filter-apply');
  const extDetailEl = document.getElementById('ext-detail');
  const extDetailTitleEl = document.getElementById('ext-detail-title');
  const extDetailSubEl = document.getElementById('ext-detail-sub');
  const extDetailAvatarEl = document.getElementById('ext-detail-avatar');
  const extDetailBodyEl = document.getElementById('ext-detail-body');
  const extDetailFooterEl = document.getElementById('ext-detail-footer');
  const extInitial = new URLSearchParams(location.search);
  const EXT_PAGE_SIZE = 40;
  let extAll = [];
  let catalogIndexCache = null;
  // 目录索引按 activeModules / extAll 引用缓存；外部快照替换后自然失效。
  function getCatalogIndex() {
    const api = (typeof window !== 'undefined' && window.KolaCatalog) || null;
    if (!api || typeof api.createIndex !== 'function') return null;
    if (!catalogIndexCache || catalogIndexCache.own !== activeModules || catalogIndexCache.external !== extAll) {
      catalogIndexCache = { own: activeModules, external: extAll, index: api.createIndex(activeModules, extAll) };
    }
    return catalogIndexCache.index;
  }
  const extItemIds = new WeakMap();
  const extVisibleItems = new Map();
  let extItemCounter = 0;
  let extPageSnapshot = null;
  let extPageKey = '';
  let extPageRows = [];
  let extPageCount = 0;
  let extRestorePage = 0;
  let extPageQuery = '';
  let extSnapshotStale = false;
  let extLoadRequest = 0;
  let extLoadPromise = null;
  let extCatalogVersion = null;
  let extCatalogETag = '';
  let extProbeRunning = false;
  let extProbePromise = null;
  let extProbeDelay = 60000;
  let extProbeTimer;
  function scheduleCatalogProbe() {
    clearTimeout(extProbeTimer);
    if(!document.hidden && (usePublicCatalog || !sessionExpired)) extProbeTimer=setTimeout(probeCatalogVersion,extProbeDelay);
  }
  function normalizeCatalogVersion(v) {
    if (!v || typeof v !== 'object') return null;
    return {
      manifestDigest: v.manifestDigest || null,
      generation: Number.isSafeInteger(v.generation) ? v.generation : 0,
      snapshotVersion: v.snapshotVersion || null,
    };
  }
  function sameCatalogVersion(a, b) {
    const x = normalizeCatalogVersion(a);
    const y = normalizeCatalogVersion(b);
    return Boolean(x && y &&
      x.manifestDigest === y.manifestDigest &&
      x.generation === y.generation &&
      x.snapshotVersion === y.snapshotVersion);
  }
  function probeCatalogVersion() {
    if (extProbePromise) return extProbePromise;
    const p = runCatalogProbe().finally(() => { if (extProbePromise === p) extProbePromise = null; });
    extProbePromise = p;
    return p;
  }
  async function runCatalogProbe() {
    if(extProbeRunning||document.hidden||(!usePublicCatalog&&sessionExpired))return;
    if (!usePublicCatalog) await identityReady;
    if(extProbeRunning||document.hidden||(!usePublicCatalog&&sessionExpired))return;
    if(!usePublicCatalog && identityState!=='member'&&identityState!=='nonmember'){scheduleCatalogProbe();return;}
    extProbeRunning=true;
    const identity=takeIdentity();
    const identityValid=()=>usePublicCatalog ? true : identityStillValid(identity);
    try{
      const headers=extCatalogETag?{'If-None-Match':extCatalogETag}:{};
      const r=await fetchCatalogVersion({cache:'no-cache',headers});
      if(!r){extProbeDelay=Math.min(300000,extProbeDelay*2);return;}
      if(!identityValid())return;
      if(r.status===304){extProbeDelay=60000;window.dispatchEvent(new Event("kolaflow:catalog-health-check"));return;}
      if(!r.ok)throw Error('version check '+r.status);
      const v=normalizeCatalogVersion(await r.json());
      if(!identityValid())return;
      if(!v)throw Error('invalid catalog version');
      if(!sameCatalogVersion(v,extCatalogVersion)){
        await (extLoadPromise||loadExternal(true));
      }
      if(sameCatalogVersion(v,extCatalogVersion)){
        if(v.manifestDigest&&window.KolaCatalogFeed?.version?.manifestDigest!==v.manifestDigest) {
          await (extLoadPromise||loadExternal(true));
          if(window.KolaCatalogFeed?.version?.manifestDigest!==v.manifestDigest)throw Error('catalog feed unavailable');
        }
        extCatalogETag=r.headers.get('ETag')||'';
        extProbeDelay=60000;
      }else throw Error('catalog refresh did not converge');
    }catch{extCatalogETag='';extProbeDelay=Math.min(300000,extProbeDelay*2);}
    finally{extProbeRunning=false;scheduleCatalogProbe();}
  }
  // /catalog/version 只存在于有后端会话的 Worker API；公开模式只请求 Raw public-release.json。
  async function fetchCatalogStatus(path, baseOptions) {
    await identityReady;
    if (sessionExpired || (identityState !== 'member' && identityState !== 'nonmember')) return null;
    return fetch(apiBase + path, apiFetchOptions(baseOptions));
  }
  const fetchCatalogVersion = options => usePublicCatalog
    ? (publicCatalogAdapter ? publicCatalogAdapter.fetchVersion(options) : Promise.resolve(null))
    : fetchCatalogStatus('/catalog/version', options);
  window.KolaFetchCatalogVersion = fetchCatalogVersion;
  window.KolaFetchCatalogHealth = () => {
    if (usePublicCatalog) {
      // 公开模式直连固定 Raw 独立健康通道（不请求后端 /catalog/health），由适配器严格校验来源/大小/结构/版本/单调性；
      // 失败回退已验证缓存或业务 status.json，绝不阻断或改变业务目录、策略与授权。
      if (publicCatalogAdapter && typeof publicCatalogAdapter.fetchHealth === 'function') {
        return publicCatalogAdapter.fetchHealth();
      }
      const statusDoc = window.KolaCatalogFeed?.files?.['status.json'];
      if (!statusDoc || typeof statusDoc !== 'object') return Promise.resolve(null);
      return Promise.resolve(new Response(JSON.stringify({ status: statusDoc }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      }));
    }
    return fetchCatalogStatus('/catalog/health', { cache: 'no-cache' });
  };
  window.KolaCatalogProbe = {
    run: () => probeCatalogVersion(),
    state: () => ({ version: extCatalogVersion, delay: extProbeDelay, etag: extCatalogETag, public: usePublicCatalog }),
  };
  document.addEventListener('visibilitychange',()=>{
    clearTimeout(extProbeTimer);
    if(!document.hidden)void probeCatalogVersion();
  });
  window.addEventListener('pageshow',(ev)=>{if(ev?.persisted)void probeCatalogVersion();});
  window.addEventListener('kolaflow:identity-change',(ev)=>{
    if(ev?.detail?.initial)return;
    if (usePublicCatalog) {
      // 公开快照不随身份改变，仅使旧 epoch 的在途回调失效并继续做版本探测。
      extLoadRequest++;
      return;
    }
    extCatalogETag='';extCatalogVersion=null;window.KolaCatalogFeed=null;
    syncModuleIconsFromFeed(null);
    void probeCatalogVersion();
  });
  let extSearchTimer = 0;
  let extScrollTimer = 0;
  let extSearchComposing = false;
  let extLoaded = false;
  let extLoadFailed = false;
  let pendingGroupingRender = false;
  let extSelectedCategory = extInitial.get('category') || '';
  let extSelectedTag = extInitial.get('tag') || '';
  let extSort = extInitial.get('sort') === 'name' ? 'name' : 'recommended';
  let extDraftCategory = '';
  let extDraftTag = '';
  let extFilterReturnFocus = null;
  let extDetailModule = null;
  let extDetailReturnFocus = null;
  let extDetailConfig = '';
  let extDetailRequest = 0;
  // 第三方转交前的配置核对状态：loading 检查中；ready 已静态核对；unverified 获取/校验失败；blocked 无地址或无身份。
  let extDetailConfigState = 'loading';
  let extDetailConfigSnapshot = null;
  let extInstallHandedOff = false;
  let extInstallHandoffAt = 0;
  extSearchEl.value = extInitial.get('q') || '';

  function extCategory(x) {
    if (typeof x?.category === 'string') return x.category || '其它';
    return x?.category?.name ?? '其它';
  }

  function extSourceLabel(x) {
    const name = String(x?.sourceName || '').trim();
    if (name) return name;
    const source = String(x?.source || '').trim();
    if (!source || /zhiaon/i.test(source) || source === 'community') return '社区';
    return source;
  }

  function extSourceText(x) {
    const label = extSourceLabel(x);
    return label.endsWith('索引') || label.endsWith('库') || label.endsWith('来源') ? label : `${label}索引`;
  }

  // 规范化与稳定身份由 catalog-core 统一处理，避免 app.js 与搜索索引各维护一份规则。
  function normalizeExternalModules(list) {
    const api = (typeof window !== 'undefined' && window.KolaCatalog) || null;
    if (!api || typeof api.normalizeExternalModules !== 'function') return [];
    return api.normalizeExternalModules(list, { fromCache: true });
  }

  // 外部配置地址必须是无凭据的 https 地址；缺失或不可信时禁用安装、复制与读取。
  function safeExternalRawUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const parsed = new URL(value.trim());
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) return '';
      return parsed.href;
    } catch {
      return '';
    }
  }

  function extCacheGet() {
    try {
      const o = JSON.parse(lsGet(EXT_CACHE_KEY) || 'null');
      if (o?.t && Date.now() - o.t < EXT_TTL && Array.isArray(o.d)) return o.d;
    } catch (_) {}
    return null;
  }
  function extCacheSet(list) {
    lsSet(EXT_CACHE_KEY, JSON.stringify({ t: Date.now(), d: list }));
  }

  const EXT_IDB_NAME = 'kolaflow-catalog-cache';
  const EXT_IDB_VERSION = 1;
  const EXT_IDB_STORE = 'kv';
  const EXT_IDB_KEY = 'ext:catalog:v5';
  const EXT_IDB_TIMEOUT_MS = 1500;
  function hasIndexedDB() {
    return typeof indexedDB !== 'undefined' && indexedDB && typeof indexedDB.open === 'function';
  }
  function openExtIdb() {
    return new Promise((resolve) => {
      if (!hasIndexedDB()) { resolve(null); return; }
      let settled = false;
      const done = (db) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(db);
      };
      const timer = setTimeout(() => done(null), EXT_IDB_TIMEOUT_MS);
      try {
        const req = indexedDB.open(EXT_IDB_NAME, EXT_IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(EXT_IDB_STORE)) {
            db.createObjectStore(EXT_IDB_STORE);
          }
        };
        req.onsuccess = () => {
          if (settled) {
            try { req.result?.close?.(); } catch (_) {}
            return;
          }
          done(req.result);
        };
        req.onerror = () => done(null);
        req.onblocked = () => done(null);
      } catch (_) {
        done(null);
      }
    });
  }
  async function extIdbGet() {
    if (!hasIndexedDB()) return null;
    const db = await openExtIdb();
    if (!db) return null;
    return new Promise((resolve) => {
      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { db.close(); } catch (_) {}
        resolve(val);
      };
      const timer = setTimeout(() => done(null), EXT_IDB_TIMEOUT_MS);
      try {
        const tx = db.transaction(EXT_IDB_STORE, 'readonly');
        const req = tx.objectStore(EXT_IDB_STORE).get(EXT_IDB_KEY);
        req.onsuccess = () => done(req.result || null);
        req.onerror = () => done(null);
      } catch (_) {
        done(null);
      }
    });
  }
  async function extIdbSet(payload) {
    if (!hasIndexedDB()) return false;
    const db = await openExtIdb();
    if (!db) return false;
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { db.close(); } catch (_) {}
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), EXT_IDB_TIMEOUT_MS);
      try {
        const tx = db.transaction(EXT_IDB_STORE, 'readwrite');
        const req = tx.objectStore(EXT_IDB_STORE).put(payload, EXT_IDB_KEY);
        tx.oncomplete = () => done(true);
        tx.onerror = () => done(false);
        tx.onabort = () => done(false);
        req.onerror = () => done(false);
      } catch (_) {
        done(false);
      }
    });
  }

  const EXT_TONES = ['teal', 'blue', 'green', 'amber', 'plum'];
  function extTone(x) {
    const seed = `${String(x?.author || '').trim() || '社区作者'}|${extCategory(x)}`;
    let h = 0;
    for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    return EXT_TONES[h % EXT_TONES.length];
  }

  function extAvatar(x) {
    const author = String(x.author || '').trim() || '社区作者';
    const initial = Array.from(author)[0]?.toUpperCase() || '·';
    const owner = String(x.avatarOwner || '').trim();
    const tone = extTone(x);
    const allowRemote = typeof window === 'undefined' || window.__KOLAFLOW_REMOTE_FALLBACK__ !== false;
    const image = (owner && allowRemote)
      ? `<img src="https://github.com/${encodeURIComponent(owner)}.png?size=80" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ext-avatar-image>`
      : '';
    return `<span class="ext-avatar avatar" data-tone="${tone}" aria-hidden="true"><span class="ext-avatar-fallback">${esc(initial)}</span>${image}</span>`;
  }

  // 模块图标：优先远程图标（module-icons.json 或 #!icon=），加载失败/缺失时露出底层语义 SVG。
  function extModuleIconMarkup(x) {
    const api = (typeof window !== 'undefined' && window.KolaCatalog) || null;
    let resolved = { icon: '', iconId: 'package', iconTone: 'teal' };
    if (api && typeof api.resolveModuleIcon === 'function') {
      try {
        resolved = api.resolveModuleIcon(x, typeof window !== 'undefined' ? window.__KolaFlowModuleIcons : null);
      } catch { /* 忽略，走默认图标 */ }
    }
    const allowRemote = typeof window === 'undefined' || window.__KOLAFLOW_REMOTE_FALLBACK__ !== false;
    const iconId = resolved.iconId || 'package';
    const tone = resolved.iconTone || 'teal';
    const image = (resolved.icon && allowRemote)
      ? `<img src="${esc(resolved.icon)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-ext-icon-image>`
      : '';
    return `<span class="ext-avatar avatar is-module-icon tide-extpic" data-tone="${esc(tone)}" aria-hidden="true"><svg class="tabler-icon tide-extpic-svg" aria-hidden="true" focusable="false"><use href="tabler-icons.svg#ti-${esc(iconId)}"></use></svg>${image}</span>`;
  }

  function syncModuleIconsFromFeed(feed) {
    const doc = feed && feed.files ? feed.files['module-icons.json'] : null;
    const icons = doc && typeof doc === 'object' && doc.icons && typeof doc.icons === 'object' && !Array.isArray(doc.icons)
      ? doc.icons : null;
    try { window.__KolaFlowModuleIcons = icons; } catch { /* 忽略 */ }
  }

  function syncExtIconImages(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    for (const img of root.querySelectorAll('img[data-ext-icon-image]')) {
      if (img.complete && img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
    }
  }

  function extConfigFilename(x) {
    const raw = String(x?.rawUrl || '').trim();
    if (raw) {
      try {
        const last = new URL(raw).pathname.split('/').pop() || '';
        if (last.endsWith('.sgmodule') && last.length < 80) return last;
      } catch { /* ignore */ }
    }
    const name = String(x?.name || 'module').trim().replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 48);
    return `${name || 'module'}.sgmodule`;
  }

  function extUpdated(x) {
    const iso = String(x.updatedAt || '').trim();
    const date = new Date(iso);
    if (!iso || !Number.isFinite(date.getTime())) return '';
    const parts = Object.fromEntries(EXT_DATE_FORMATTER.formatToParts(date).map((part) => [part.type, part.value]));
    const label = `${parts.year}.${parts.month}.${parts.day}`;
    const seconds = (date.getTime() - Date.now()) / 1000;
    const distance = Math.abs(seconds);
    const units = [['year', 365 * 86400], ['month', 30 * 86400], ['day', 86400], ['hour', 3600], ['minute', 60]];
    const unit = units.find(([, size]) => distance >= size);
    const relative = distance < 90 ? '刚刚' : EXT_RELATIVE_FORMATTER.format(Math.round(seconds / unit[1]), unit[0]);
    return `<div class="ext-updated"><time datetime="${esc(date.toISOString())}">更新于 ${label}</time><span>${esc(relative)}</span></div>`;
  }

  function extItemId(item) {
    let key = extItemIds.get(item);
    if (!key) {
      key = String(++extItemCounter);
      extItemIds.set(item, key);
    }
    extVisibleItems.set(key, item);
    return key;
  }

  function extInstallButton(item) {
    const raw = safeExternalRawUrl(item?.rawUrl);
    const enabled = Boolean(raw && installBase && inTelegram && tg.initData);
    const icon = svgIcon('download', 'tabler-icon-sm');
    return enabled
      ? `<button class="btn btn-primary ext-install" data-ext-install-id="${esc(extItemId(item))}" type="button"${hasVerifiedIdentity() ? '' : ' disabled'}>${icon}交给 Surge 确认</button>`
      : `<button class="btn btn-primary ext-install" disabled title="需在 Telegram 内打开" type="button">${icon}交给 Surge 确认</button>`;
  }

  function extInstallContext(item = extDetailModule) {
    const raw = safeExternalRawUrl(item?.rawUrl);
    const sourceOk = Boolean(item && extSourceVerified(item));
    const insideTelegram = Boolean(inTelegram && tg && tg.initData && installBase);
    const identityOk = Boolean(hasVerifiedIdentity() && !sessionExpired);
    return { raw, sourceOk, insideTelegram, identityOk, canOrigin: Boolean(sourceOk && raw && insideTelegram) };
  }

  // 仅详情内的确认按钮调用；列表/搜索/收藏等入口只打开核对详情。
  function syncExtInstallAction() {
    const btn = document.getElementById('ext-install-confirm');
    if (!btn) return;
    const label = document.getElementById('ext-install-label');
    const note = document.getElementById('ext-install-gate');
    const ackWrap = document.getElementById('ext-unverified-confirm');
    const ack = document.getElementById('ext-unverified-ack');
    const ctx = extInstallContext();
    const showAck = Boolean(ctx.canOrigin && ctx.identityOk && extDetailConfigState === 'unverified');
    const ackOn = Boolean(ack && ack.checked);
    let text = '交给 Surge 确认';
    let disabled = true;
    let noteText = '';
    if (!ctx.sourceOk || !ctx.raw) {
      text = '无可用安装地址';
      noteText = '来源未核实或缺少可信安装地址，已禁止转交。';
    } else if (!ctx.insideTelegram) {
      text = '请在 Telegram 内转交';
      noteText = '需要在 Telegram 小程序内完成转交。';
    } else if (!ctx.identityOk) {
      text = sessionExpired ? '会话已过期，请重新验证' : '需先完成 Telegram 身份验证';
      noteText = '身份未确认或已过期，暂不可转交；转交前请先重新验证。';
    } else if (extInstallHandedOff) {
      text = '已转交，请在 Surge 确认';
      noteText = '本次仅转交一次；Surge 会再次确认，本页不记录安装结果。';
    } else if (extDetailConfigState === 'loading') {
      text = '正在核对配置…';
      noteText = '正在读取并静态检查原始配置，完成前不能转交。';
    } else if (extDetailConfigState === 'ready') {
      text = '交给 Surge 确认';
      disabled = false;
      noteText = '静态声明已读取；声明检测不代表安全背书，Surge 仍会二次确认。';
    } else if (extDetailConfigState === 'unverified') {
      text = ackOn ? '已确认未核实，交给 Surge 确认' : '尚未核实，暂不可转交';
      disabled = !ackOn;
      noteText = '原始配置未核实，MITM、脚本与参数声明未知；请重新读取，或勾选确认后仍要交给 Surge。';
    } else {
      text = '无可用安装地址';
      noteText = '当前状态不允许转交。';
    }
    if (publicCatalogDemo && !ctx.insideTelegram && ctx.sourceOk && ctx.raw && publicBotBase()) {
      text = '在 Telegram 小程序中打开';
      disabled = false;
      noteText = '公开预览不直接转交 Surge；点击下方按钮前往 Telegram 小程序查看与导入。';
    }
    btn.disabled = disabled;
    if (label) label.textContent = text;
    if (note) note.textContent = noteText;
    if (ackWrap) ackWrap.hidden = !showAck;
    if (ack && !showAck) ack.checked = false;
  }

  function openExternalInstall(item, button) {
    if (publicCatalogDemo && !inTelegram) {
      const href = externalTelegramLink(item);
      if (href && !button?.disabled) window.open(href, '_blank', 'noopener');
      return;
    }
    // 只允许从已打开的核对详情内转交，且必须已完成静态核对或主动确认“未核实”。
    if (!item || item !== extDetailModule || !extDetailEl || !extDetailEl.open) return;
    const ctx = extInstallContext(item);
    if (!ctx.canOrigin || !ctx.identityOk || extInstallHandedOff) return;
    if (extDetailConfigState === 'ready') {
      // 已核对：允许继续。
    } else if (extDetailConfigState === 'unverified') {
      const ack = document.getElementById('ext-unverified-ack');
      if (!ack || !ack.checked) return;
    } else {
      return;
    }
    if (!button || button.disabled) return;
    const now = Date.now();
    if (extInstallHandoffAt && now - extInstallHandoffAt < 1500) return;
    const url = new URL('/ext-install', installBase);
    url.searchParams.set('id', item.id);
    url.searchParams.set('initData', tg.initData);
    const label = document.getElementById('ext-install-label');
    const note = document.getElementById('ext-install-gate');
    const opened = openExternal(url.toString());
    if (!opened) {
      if (note) note.textContent = '未能自动打开 Surge 中转页，请重试或点击下方「复制链接」后在 Surge 手动导入。';
      haptic('error');
      toast('未能打开 Surge 中转页，可复制链接手动导入');
      const copyBtn = extDetailEl.querySelector('[data-ext-detail-copy]');
      if (copyBtn && !copyBtn.disabled && typeof copyBtn.focus === 'function') copyBtn.focus({ preventScroll: true });
      return;
    }
    extInstallHandoffAt = now;
    extInstallHandedOff = true;
    button.disabled = true;
    if (label) label.textContent = '已转交，请在 Surge 确认';
    if (note) note.textContent = '本次仅转交一次；Surge 会再次确认，本页不记录安装结果。';
    haptic('medium');
  }

  function extCard(x, q = '') {
    const cat = extCategory(x);
    const desc = String(x.description ?? '').replace(/\s+/g, ' ').trim();
    const rawAuthor = String(x.author || '').trim();
    const author = rawAuthor || '社区作者';
    const key = extItemId(x);
    const stableKey = typeof x.id === 'string' ? x.id.trim() : '';
    const shelfKey = EXT_ID_RE.test(stableKey) ? stableKey : '';
    const lifeKey = shelfKey || stableKey;
    const previous = x.legacyIds?.find(id => seen[id]) || x.moduleAliases?.find(id => seen[id]);
    const lifecycle = moduleLifecycle(x, lifeKey ? seen[lifeKey] || (previous && seen[previous]) : '');
    const originText = extSourceText(x);
    const tags = Array.isArray(x.tags) ? x.tags.filter((tag) => typeof tag === 'string') : [];
    const visibleTags = tags.slice(0, 3);
    const hiddenTagCount = tags.length - visibleTags.length;
    const rawUrl = safeExternalRawUrl(x.rawUrl);
    // 列表主操作只进入核对详情；转交动作只能在详情完成静态核对或显式确认未核实后触发。
    const verify = `<button class="btn btn-primary ext-install ext-verify" type="button" data-ext-detail-id="${esc(key)}">${svgIcon('shield-lock', 'tabler-icon-sm')}核对并导入</button>`;
    const shelfFav = shelfKey
      ? `<button class="mark ext-mark" type="button" data-shelf-fav="${esc(shelfKey)}" aria-label="${shelfHasExternal(shelfKey) ? '取消收藏' : '收藏'} ${esc(String(x.name || '模块'))}" aria-pressed="${shelfHasExternal(shelfKey)}">${svgIcon('bookmark')}</button>`
      : '';
    const shelfFollow = shelfKey
      ? `<button class="mark ext-mark ext-follow" type="button" data-shelf-follow="${esc(shelfKey)}" aria-label="${shelfFollows(shelfKey) ? '取消关注' : '关注'} ${esc(String(x.name || '模块'))}" aria-pressed="${shelfFollows(shelfKey)}">${svgIcon('heart')}</button>`
      : '';
    const authorMarkup = rawAuthor
      ? `<button class="ext-author text-secondary" type="button" data-explore-author="${esc(rawAuthor)}">${esc(rawAuthor)}</button>`
      : `<span class="ext-author text-secondary">${esc(author)}</span>`;
    const tagMarkup = visibleTags.length
      ? `<ul class="ext-tags" aria-label="模块标签">${visibleTags.map((tag) => `<li class="ext-tag badge">${svgIcon('tag', 'tabler-icon-sm')}${esc(tag)}</li>`).join('')}${hiddenTagCount > 0 ? `<li class="ext-tag badge">+${hiddenTagCount}</li>` : ''}</ul>`
      : '';
    const owners = externalVersionOwners(stableKey);
    const ownerMarkup = owners.length ? `
        <div class="ext-self-links" aria-label="KolaFlow 版本">
          ${owners.map(({ module, relation }) => `<button class="ext-self-link" data-self-detail-id="${esc(readKey(module))}" type="button"><span>KolaFlow 版本</span><b>${esc(module.name)}</b><small>${esc(externalRelationLabel(relation))}</small></button>`).join('')}
        </div>` : '';
    const riskMarkup = riskBadgesMarkup(x);
    const variantOthers = sameAppOtherVariants(x);
    const variantChipMarkup = variantOthers.length
      ? `<span class="variant-count-chip">同类 ${variantOthers.length + 1} 版</span>`
      : '';
    return `
      <article class="ext-card card" data-ext-card-id="${esc(key)}" style="--ext-hue:${EXT_CATEGORY_HUE[cat] ?? 275}">
        <header class="ext-card-head">
          ${extModuleIconMarkup(x)}
          <div class="ext-card-copy">
            <div class="ext-card-kicker">
              <span class="ext-cat badge">${esc(cat)}</span>
              ${extVersionBadgeMarkup(x)}
              ${variantChipMarkup}
              <span class="module-lifecycle">${moduleLifecycleMarkup(lifecycle)}</span>
            </div>
            <h3 class="ext-name">${highlight(x.name ?? '', q) || '（未命名）'}</h3>
          </div>
          <div class="ext-marks">${shelfFollow}${shelfFav}</div>
        </header>
        <p class="ext-desc">${highlight(desc, q) || '（无简介）'}</p>
        ${riskMarkup}
        ${tagMarkup}
        ${ownerMarkup}
        <footer class="ext-card-foot">
          <div class="ext-byline">${authorMarkup}<span class="ext-origin text-secondary">${esc(originText)}</span></div>
          ${extUpdated(x)}
          <div class="ext-actions">
            ${verify}
            <button class="btn btn-sm btn-outline-secondary ext-action" type="button" data-ext-copy-id="${esc(key)}"${hasVerifiedIdentity() && rawUrl ? '' : ' disabled'} title="复制第三方公开链接">${svgIcon('link', 'tabler-icon-sm')}<span class="ext-action-label">复制第三方链接</span></button>
          </div>
        </footer>
      </article>`;
  }


  function riskBadgesMarkup(item, { includeExternal = false } = {}) {
    try {
      const fn = window.KolaCatalog?.riskBadgesOf;
      if (typeof fn !== 'function') return '';
      const badges = fn(item).filter((b) => includeExternal || b.flag !== 'external_source');
      if (!badges.length) return '';
      return `<ul class="risk-badges" aria-label="安全与权限提示">${badges.map((b) => `<li class="risk-badge is-${esc(b.level)}">${esc(b.label)}</li>`).join('')}</ul>`;
    } catch {
      return '';
    }
  }

  function sameAppOtherVariants(item) {
    try {
      const groupFn = window.KolaCatalog?.groupCatalogVariants;
      const keyFn = window.KolaCatalog?.canonicalAppId;
      if (typeof groupFn !== 'function' || typeof keyFn !== 'function' || !item) return [];
      const selfId = String(item.id || '');
      const selfKey = keyFn(item.name, item.sourceModuleId || selfId);
      if (!selfKey) return [];
      const pool = [];
      for (const m of Array.isArray(MODULES) ? MODULES : []) {
        if (m && isModuleActive(m)) pool.push({ ...m, id: `kolaflow:${readKey(m)}`, sourceType: 'official', _selfRef: m });
      }
      for (const ext of Array.isArray(extAll) ? extAll : []) {
        if (ext && !isConvertedHold(ext)) pool.push(ext);
      }
      const match = groupFn(pool).find((g) => g.canonicalAppId === selfKey);
      if (!match || !Array.isArray(match.variants) || match.variants.length <= 1) return [];
      return match.variants.filter((v) => String(v.id || '') !== selfId);
    } catch {
      return [];
    }
  }

  function variantFoldMarkup(item) {
    const others = sameAppOtherVariants(item);
    if (!others.length) return '';
    const rows = others.slice(0, 12).map((v) => {
      const isOfficial = v.sourceType === 'official' || String(v.id || '').startsWith('kolaflow:');
      const vb = extVersionBadge(v);
      const verLabel = vb.kind === 'version' || vb.kind === 'fingerprint' ? vb.text : '';
      const meta = [isOfficial ? 'KolaFlow' : (v.author || '社区'), verLabel, v.updatedAt || ''].filter(Boolean).join(' · ');
      const attr = isOfficial && v._selfRef
        ? `data-self-detail-id="${esc(readKey(v._selfRef))}"`
        : `data-variant-ext-id="${esc(extItemId(v))}"`;
      return `<button class="variant-fold-row" type="button" ${attr}><span><b>${esc(v.name || '未命名模块')}</b><small>${esc(meta)}</small></span></button>`;
    }).join('');
    return `<details class="variant-fold"><summary><span>同 App 其他版本</span><span class="variant-fold-count">${others.length}</span></summary><div class="variant-fold-list">${rows}</div></details>`;
  }

  function parseModuleArguments(text) {
    if (typeof text !== 'string' || !text) return [];
    const lines = text.split(/\r?\n/);
    let rawArgs = '';
    for (const line of lines) {
      const m = line.match(/^\s*#!arguments\s*=\s*(.+)$/i);
      if (m) { rawArgs = m[1].trim(); break; }
    }
    if (!rawArgs) return [];
    const entries = [];
    for (const part of rawArgs.split(',')) {
      const item = part.trim();
      if (!item) continue;
      const eq = item.indexOf(':');
      const pairEq = eq >= 0 ? eq : item.indexOf('=');
      if (pairEq <= 0) continue;
      const key = item.slice(0, pairEq).trim();
      const val = item.slice(pairEq + 1).trim().replace(/^["']|["']$/g, '');
      if (!key || !/^[A-Za-z0-9_.\-\u4e00-\u9fff]{1,40}$/.test(key)) continue;
      const lower = val.toLowerCase();
      entries.push({ key, value: val, kind: (lower === 'true' || lower === 'false') ? 'bool' : 'text' });
      if (entries.length >= 16) break;
    }
    return entries;
  }

  function renderExtArgPresets(config) {
    const panel = document.getElementById('ext-arg-presets');
    if (!panel) return;
    const args = parseModuleArguments(config);
    if (!args.length) {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    const buildLine = () => {
      const parts = [];
      panel.querySelectorAll('[data-arg-key]').forEach((el) => {
        const k = el.getAttribute('data-arg-key');
        const v = el.type === 'checkbox' ? (el.checked ? 'true' : 'false') : String(el.value || '').trim();
        if (k) parts.push(`${k}:${v}`);
      });
      return `#!arguments=${parts.join(', ')}`;
    };
    const controls = args.map((arg) => {
      if (arg.kind === 'bool') {
        const checked = arg.value.toLowerCase() === 'true' ? ' checked' : '';
        return `<label class="arg-preset-row"><span>${esc(arg.key)}</span><input type="checkbox" data-arg-key="${esc(arg.key)}"${checked}></label>`;
      }
      return `<label class="arg-preset-row is-text"><span>${esc(arg.key)}</span><input type="text" data-arg-key="${esc(arg.key)}" value="${esc(arg.value)}" maxlength="120"></label>`;
    }).join('');
    panel.innerHTML = `<summary><span>参数预设生成器</span><small>预设 · 待导入</small></summary><div class="arg-preset-body"><p class="arg-preset-note">仅在本地生成兼容 Surge 的参数片段，不代表设备已生效；修改后请自行复制并导入。</p><div class="arg-preset-list">${controls}</div><div class="arg-preset-out"><code id="ext-arg-preview">${esc(`#!arguments=${args.map((a) => `${a.key}:${a.value}`).join(', ')}`)}</code><button class="btn btn-sm btn-outline-primary" type="button" data-arg-copy>复制参数行</button></div></div>`;
    panel.hidden = false;
    const preview = panel.querySelector('#ext-arg-preview');
    const syncPreview = () => { if (preview) preview.textContent = buildLine(); };
    panel.querySelectorAll('[data-arg-key]').forEach((el) => el.addEventListener('input', syncPreview));
    panel.querySelector('[data-arg-copy]')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const line = buildLine();
      try {
        await navigator.clipboard.writeText(line);
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = '复制参数行'; }, 1500);
      } catch {
        btn.textContent = '请手动复制';
        setTimeout(() => { btn.textContent = '复制参数行'; }, 1800);
      }
    });
  }

  function externalPriorityModules(matched, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const byKey = new Map();
    for (const item of Array.isArray(matched) ? matched : []) {
      const itemHit = [item?.name, item?.author].join(' ').toLowerCase().includes(q);
      for (const owner of externalVersionOwners(item?.id)) {
        const module = owner.module;
        const selfHit = [module.name,
          ...(Array.isArray(module.feedbackKeywords) ? module.feedbackKeywords : [])]
          .join(' ').toLowerCase().includes(q);
        if (!itemHit && !selfHit) continue;
        const key = readKey(module);
        if (!key) continue;
        const previous = byKey.get(key);
        if (!previous || (previous.relation !== 'same' && owner.relation === 'same')) {
          byKey.set(key, { module, relation: owner.relation });
        }
      }
    }
    // 宽泛词会同时命中许多同类版本时不插入优先区，避免外部结果被自研卡批量挤占。
    if (byKey.size > 2) return [];
    const order = new Map(activeModules.map((module, index) => [readKey(module), index]));
    return [...byKey.values()].sort((a, b) =>
      (a.relation === b.relation ? 0 : a.relation === 'same' ? -1 : 1) ||
      (order.get(readKey(a.module)) ?? 0) - (order.get(readKey(b.module)) ?? 0));
  }

  function externalPriorityMarkup(matched, query) {
    const priority = externalPriorityModules(matched, query);
    if (!priority.length) return '';
    return `
      <section class="ext-priority" aria-labelledby="ext-priority-title">
        <div class="ext-priority-head">
          <h3 id="ext-priority-title">KolaFlow 维护版本</h3>
          <span>${priority.length} 个</span>
        </div>
        ${priority.map(({ module, relation }) => {
          const count = externalVersionCount(module);
          return `<button class="ext-priority-card" data-self-detail-id="${esc(readKey(module))}" type="button">
            ${moduleIconMarkup(module)}
            <span class="ext-priority-copy">
              <span class="ext-priority-name">${esc(module.name)}</span>
              <span class="ext-priority-meta">KolaFlow${count ? ` · 另有 ${count} 个版本` : ''}</span>
            </span>
            <span class="ext-priority-relation">${esc(externalRelationLabel(relation))}</span>
            <span class="ver">${esc(module.version || '')}</span>
          </button>`;
        }).join('')}
      </section>`;
  }

  function extVersionBadge(x) {
    const fn = window.KolaCatalog && window.KolaCatalog.moduleVersionBadge;
    if (typeof fn === 'function') return fn(x);
    const v = String(x && x.version != null ? x.version : '').trim();
    return v
      ? { kind: 'version', text: 'v' + v.replace(/^v+/i, ''), title: '上游版本号' }
      : { kind: 'none', text: '', title: '' };
  }

  function extVersionBadgeMarkup(x) {
    const b = extVersionBadge(x);
    if (!b.text) return '';
    const cls = b.kind === 'version' ? 'ext-version' : 'ext-version ext-version-fallback';
    return `<span class="${cls}" title="${esc(b.title)}">${esc(b.text)}</span>`;
  }

  // ---- 详情页共用的安全读取：只调用协议约定接口，缺失时降级为「未知」 ----
  function detailVersionText(value) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    return /^v/i.test(text) ? 'v' + text.slice(1) : 'v' + text;
  }

  function catalogFactsFor(meta) {
    try {
      const catalog = window.KolaCatalog;
      if (catalog && typeof catalog.facts === 'function') {
        const facts = catalog.facts(meta);
        if (facts && typeof facts === 'object') return facts;
      }
    } catch (_) { /* 目录接口异常时按未知展示 */ }
    return {};
  }

  function catalogInspectConfig(text) {
    try {
      const catalog = window.KolaCatalog;
      if (catalog && typeof catalog.inspectConfig === 'function') {
        const info = catalog.inspectConfig(text);
        if (info && typeof info === 'object') return info;
      }
    } catch (_) { /* 静态分析失败不抛出 */ }
    return null;
  }

  function isConvertedHold(x) {
    return Boolean(x && x.provenanceStatus === 'converted-hold');
  }

  function extSourceVerified(x) {
    if (!x || typeof x !== 'object' || x.status === 'removed' || isConvertedHold(x)) return false;
    const source = String(x.source || '').trim();
    if (source === 'kolaflow') return false;
    const id = typeof x.id === 'string' ? x.id.trim() : '';
    if (!EXT_ID_RE.test(id)) return false;
    return Boolean(safeExternalRawUrl(x.rawUrl));
  }

  function extUpdatedLabel(x) {
    const raw = String(x?.updatedAt || '').trim();
    const date = new Date(raw);
    if (!raw || !Number.isFinite(date.getTime())) return '未知';
    const parts = Object.fromEntries(EXT_DATE_FORMATTER.formatToParts(date).map((part) => [part.type, part.value]));
    return `${parts.year}.${parts.month}.${parts.day}`;
  }

  function extConfigSummaryMarkup(info, mode = 'unknown', note = '', retryable = mode === 'error') {
    const title = mode === 'loading'
      ? '配置读取中，声明未知'
      : mode === 'error'
        ? '配置未核实，声明未知'
        : !info
          ? '无法静态分析，声明未知'
          : info.valid
            ? '静态声明摘要（未执行、未核实）'
            : '静态校验未通过（未执行、未核实）';
    const known = (value) => typeof value === 'string' && value.trim() ? value.trim() : '未知';
    const row = (label, value) => `<div><span>${esc(label)}</span><b>${esc(known(value))}</b></div>`;
    const noteText = mode === 'loading'
      ? '正在读取原始配置，MITM、脚本与参数声明尚未知。'
      : mode === 'error'
        ? (note || '配置未读取，MITM、脚本与参数声明未知，请稍后重试。')
        : info && typeof info.note === 'string' && info.note.trim()
          ? info.note.trim()
          : (note || '未得到静态分析结论，请自行核对原始配置。');
    return `
      <div class="ext-config-summary-head">${svgIcon('info-circle', 'tabler-icon-sm')}<b>${esc(title)}</b></div>
      <div class="ext-config-summary-grid">
        ${row('MITM', info?.mitm)}
        ${row('脚本', info?.script)}
        ${row('参数', info?.params)}
      </div>
      <p class="ext-config-summary-note">${esc(noteText)}</p>
      ${retryable ? `<button class="btn btn-sm btn-outline-secondary ext-config-summary-retry" type="button" data-ext-config-retry>${svgIcon('refresh', 'tabler-icon-sm')}重新读取配置</button>` : ''}`;
  }

  function setExtConfigSummary(info, mode, note, retryable) {
    const el = document.getElementById('ext-config-summary');
    if (el) el.innerHTML = extConfigSummaryMarkup(info, mode, note, retryable);
  }

  function otherVersionRow(entry) {
    const item = entry.item;
    const author = String(item.author || '').trim();
    const updated = extUpdatedLabel(item);
    const vb = extVersionBadge(item);
    const version = detailVersionText(item.version) || vb.text;
    const name = String(item.name || '模块');
    const relation = externalRelationLabel(entry.relation);
    const itemId = extItemId(item);
    return `<button class="other-version-row" data-ext-version-id="${esc(itemId)}" data-ext-detail-id="${esc(itemId)}" type="button" aria-label="${esc(`${name}，作者 ${author || '未署名'}，版本 ${version || '未知'}，更新时间 ${updated}，实际能力未知，${relation}`)}">
      ${extModuleIconMarkup(item)}
      <span class="other-version-copy">
        <span class="other-version-name">${esc(name)}</span>
        <span class="other-version-meta"><span class="other-version-author">${esc(author || '未署名')}</span> · 实际能力未知 · ${updated === '未知' ? '更新时间未知' : '更新 ' + esc(updated)}</span>
      </span>
      <span class="other-version-relation${entry.relation === 'related' ? ' is-related' : ''}">${esc(relation)}</span>
      <span class="ver" title="${esc(version)}">${esc(version)}</span>
    </button>`;
  }

  function otherVersionsSection(module, options = {}) {
    const refs = externalVersionRefs(module);
    if (!refs.length) return '';
    const selfAvailable = options.selfAvailable !== false;
    const available = availableExternalVersions(module);
    const unavailable = extLoaded && !extLoadFailed
      ? refs.filter(ref => !available?.some(entry => entry.id === ref.id)) : [];
    const same = available?.filter((entry) => entry.relation === 'same') || [];
    const related = available?.filter((entry) => entry.relation === 'related') || [];
    const group = (title, entries, hint) => entries.length ? `
        <div class="other-version-group" role="group" aria-label="${esc(title)}">
          <h4>${esc(title)} <span>${entries.length}</span></h4>
          ${hint ? `<p class="other-version-hint">${esc(hint)}</p>` : ''}
          ${entries.slice(0, 2).map(otherVersionRow).join('')}
          ${entries.length > 2 ? `<div class="other-version-more" hidden>${entries.slice(2).map(otherVersionRow).join('')}</div>
          <button class="other-version-toggle" type="button" data-other-version-more aria-expanded="false">展开其余 ${entries.length - 2} 个</button>` : ''}
        </div>` : '';
    let externalMarkup;
    if (!available) {
      externalMarkup = '<div class="other-version-empty" role="status">正在读取外部版本，完成后会自动更新…</div>';
    } else if (available.length) {
      externalMarkup = group('外部同类版本', same, '同 App、同主要功能；仅作对照。')
        + group('相关功能（非替代）', related, '仅关联参考，不替代当前版本。');
    } else if (extLoadFailed) {
      const failText = selfAvailable
        ? '其他版本暂时不可用；当前仍可查看已加载的详情，可稍后重试。'
        : '详情与其他版本均暂不可用；请分别重试，已有内容不会丢失。';
      externalMarkup = `<div class="other-version-empty is-error" role="status">${esc(failText)}</div>
        <button class="btn btn-sm btn-outline-secondary other-version-retry" type="button" data-ext-retry>${svgIcon('refresh', 'tabler-icon-sm')}<span>重新读取外部版本</span></button>`;
    } else {
      externalMarkup = '<div class="other-version-empty">外部目录中暂未找到已核定的对应版本。</div>';
    }
    const summary = available && available.length
      ? `同类 ${same.length} · 相关 ${related.length}`
      : '';
    if (unavailable.length) {
      externalMarkup += `<div class="other-version-empty">另有 ${unavailable.length} 个关联版本暂未核实来源，无法安装</div>`;
    }
    return `
      <section class="modal-section card other-versions" data-other-versions-for="${esc(readKey(module))}" aria-labelledby="other-versions-title">
        <div class="other-versions-head">
          <h3 id="other-versions-title">其他版本对照</h3>
          ${summary ? `<span>${esc(summary)}</span>` : ''}
        </div>
        <p class="other-versions-note">外部版本来自第三方索引，作者、版本与更新时间如实列出；实际能力未核实，需进入详情核对原始配置。</p>
        <div class="other-version-row is-self" aria-label="当前版本">
          ${moduleIconMarkup(module)}
          <span class="other-version-copy">
            <span class="other-version-name">${esc(module.name)}</span>
            <span class="other-version-meta">KolaFlow${module.category ? ' · ' + esc(module.category) : ''}</span>
          </span>
          <span class="other-version-relation is-self">当前</span>
          <span class="ver" title="${esc(detailVersionText(module.version))}">${esc(detailVersionText(module.version))}</span>
        </div>
        ${externalMarkup}
      </section>`;
  }

  function syncExternalGrouping() {
    shelfAliases = new Map();
    for (const item of extAll) {
      if (!item.id) continue;
      for (const alias of item.legacyIds || []) shelfAliases.set(alias, item.id);
      for (const alias of item.moduleAliases || []) shelfAliases.set(alias, item.id);
    }
    shelfStateInstance = null; // 目录变化后重新解析旧收藏、关注与历史。
    refreshShelfViews();
    if (modal.open) pendingGroupingRender = true;
    else if (view === 'lib') renderList();
    if (!modal.open || !detailModule) return;
    const module = resolveModule(detailModule);
    if (!module || !externalVersionRefs(module).length) return;
    const section = modalBody.querySelector('[data-other-versions-for]');
    if (!section) return;
    const focusId = document.activeElement?.getAttribute?.('data-ext-detail-id');
    section.outerHTML = otherVersionsSection(module);
    if (focusId) {
      const next = [...modalBody.querySelectorAll('[data-ext-detail-id]')]
        .find((el) => el.getAttribute('data-ext-detail-id') === focusId);
      if (next) next.focus({ preventScroll: true });
    }
  }

  function ensureExternalLoaded() {
    if (extLoaded) return Promise.resolve(extAll);
    if (extLoadPromise) return extLoadPromise;
    if (extLoadFailed) return Promise.resolve(extAll);
    return loadExternal(false);
  }

  // 外部详情成功渲染后同样按稳定 ID 写入已读版本，让外部卡片上的 UPDATED 可被清除。
  function markExternalSeen(x) {
    const key = typeof x.id === 'string' ? x.id.trim() : '';
    const version = typeof x.version === 'string' ? x.version : '';
    if (!verifiedUid || !key || x.status === 'removed') return false;
    const index = buildModuleIndex(extAll);
    if ((index.byKey.get(key) || []).length !== 1) return false;
    // 已成功打开外部详情：记录最近浏览，并把已关注模块的确认版本更新为当前版本。
    const shelf = shelfState();
    if (shelf.enabled) {
      shelf.addHistory(key, { version, author: x.author || '' });
      if (version) shelf.confirmModuleVersion(key, version);
      refreshShelfViews();
    }
    if (!version || seen[key] === version) return false;
    seen[key] = version;
    prefs.set('seen', JSON.stringify(seen));
    const itemId = extItemId(x);
    const card = extListEl.querySelector(`[data-ext-card-id="${itemId}"]`);
    const badges = card?.querySelector('.module-lifecycle');
    if (badges) badges.innerHTML = moduleLifecycleMarkup(moduleLifecycle(x, seen[key]));
    return true;
  }

  function openExtDetail(x, trigger = null, opts = null) {
    if (!x || extDetailEl.open) return;
    const cat = extCategory(x);
    const desc = String(x.description ?? '').replace(/\s+/g, ' ').trim();
    const tags = Array.isArray(x.tags) ? x.tags.filter((tag) => typeof tag === 'string') : [];
    const author = String(x.author || '').trim();
    const originText = extSourceText(x);
    const stableId = typeof x.id === 'string' ? x.id.trim() : '';
    const verifiedSource = extSourceVerified(x);
    const convertedHold = isConvertedHold(x);
    const requestedId = opts && typeof opts.requestedId === 'string' ? opts.requestedId.trim() : '';
    const migratedFrom = requestedId && requestedId !== x.id && Array.isArray(x.moduleAliases) && x.moduleAliases.includes(requestedId)
      ? requestedId
      : '';
    const migratedMarkup = migratedFrom
      ? `<div class="ext-risk-note ext-migrated-note" role="status">${svgIcon('info-circle', 'tabler-icon-sm')}<p>该模块已从旧标识 <code>${esc(migratedFrom)}</code> 迁移至当前规范条目 <code>${esc(x.id)}</code>，建议重新导入以保持更新。</p></div>`
      : '';
    const version = detailVersionText(x.version);
    const vb = extVersionBadge(x);
    const versionFact = version || (vb.text ? `未标注（${vb.text}）` : '未知');
    const updated = extUpdatedLabel(x);
    const owners = stableId ? externalVersionOwners(stableId) : [];
    const isFav = shelfHasExternal(stableId);
    const isFollow = shelfFollows(stableId);
    const followsAuthor = shelfFollowsAuthor(author);
    const ownName = String(x.name || '模块');
    const descLong = [...desc].length > 80;
    extDetailModule = x;
    extDetailConfig = '';
    extDetailConfigState = 'loading';
    extInstallHandedOff = false;
    extDetailTitleEl.textContent = ownName;
    extDetailSubEl.textContent = [`第三方 · ${originText}`, cat, version, updated !== '未知' ? '更新 ' + updated : '']
      .filter(Boolean).join(' · ');
    extDetailAvatarEl.innerHTML = extModuleIconMarkup(x);
    syncExtIconImages(extDetailAvatarEl);
    const authorMarkup = author
      ? `<button class="ext-author-link" type="button" data-explore-author="${esc(author)}" aria-label="查看作者 ${esc(author)} 的主页">${svgIcon('user', 'tabler-icon-sm')}<span>${esc(author)}</span></button>`
      : '<span class="ext-author-unknown">未署名</span>';
    const shelfMarkup = (stableId || author) ? `
      <div class="ext-shelf-actions detail-shelf-actions" aria-label="收藏与关注">
        ${stableId ? `<button class="detail-shelf-btn" type="button" data-shelf-fav="${esc(stableId)}" aria-pressed="${isFav}" aria-label="收藏 ${esc(ownName)}">${svgIcon('bookmark')}<span>收藏</span></button>
        <button class="detail-shelf-btn" type="button" data-shelf-follow="${esc(stableId)}" aria-pressed="${isFollow}" aria-label="关注 ${esc(ownName)}">${svgIcon('heart')}<span>关注</span></button>` : ''}
        ${author ? `<button class="detail-shelf-btn" type="button" data-shelf-author="${esc(author)}" aria-pressed="${followsAuthor}" aria-label="关注作者 ${esc(author)}">${svgIcon('user')}<span>关注作者</span></button>` : ''}
      </div>` : '';
    const ownersMarkup = owners.length ? `
      <div class="ext-self-links" aria-label="KolaFlow 版本">${owners.map(({ module, relation }) => `<button class="ext-self-link" data-self-detail-id="${esc(readKey(module))}" type="button"><span>KolaFlow 版本</span><b>${esc(module.name)}</b><small>${esc(externalRelationLabel(relation))}</small></button>`).join('')}</div>` : '';
    const actionMarkup = verifiedSource
      ? `<section class="ext-confirm-card" id="ext-confirm-card" aria-labelledby="ext-confirm-title">
          <h3 id="ext-confirm-title">交给 Surge 前确认</h3>
          <p class="ext-confirm-intro">先核对上方来源、作者、版本与静态声明；只有你主动确认后才会转交，本页不会自动安装，Surge 仍会二次确认。</p>
          <label class="ext-unverified-confirm" id="ext-unverified-confirm" hidden>
            <input type="checkbox" id="ext-unverified-ack">
            <span>我已知晓：原始配置尚未核实，MITM、脚本与参数声明未知，仍要交给 Surge 确认</span>
          </label>
          <p class="ext-confirm-note" id="ext-install-gate" role="status"></p>
        </section>`
      : `<div class="ext-source-blocked" role="note">${svgIcon('alert-circle', 'tabler-icon-sm')}<span>${convertedHold ? '该模块因格式转换核验暂缓导入，已暂停转交 Surge' : '来源未核实：已禁用安装与复制，请勿导入未核实的配置。'}</span></div>`;
    const extCopyFooterBtn = verifiedSource
      ? `<button class="sheet-cta-icon" type="button" data-ext-detail-copy aria-label="复制 Surge 安装链接" title="复制第三方 Surge 安装链接（粘贴到 Surge 导入）"${hasVerifiedIdentity() ? '' : ' disabled'}>${svgIcon('link')}<span class="sheet-cta-copy-text" aria-hidden="true"></span></button>`
      : `<button class="sheet-cta-icon" type="button" aria-label="复制 Surge 安装链接不可用" title="${convertedHold ? '暂缓导入' : '来源未核实'}" disabled>${svgIcon('link')}</button>`;
    const extShareMiniappBtn = externalTelegramLink(x)
      ? `<button class="btn btn-sm btn-outline-secondary tide-ext-action" type="button" data-ext-share-miniapp aria-label="复制模块小程序链接" title="复制小程序链接发给好友，打开直达本模块核对页（非 Surge 安装直链）">复制小程序链接</button>`
      : '';
    const extFavFooterBtn = stableId
      ? `<button class="sheet-cta-icon" type="button" data-shelf-fav="${esc(stableId)}" aria-pressed="${isFav}" aria-label="${isFav ? '取消收藏' : '收藏'} ${esc(ownName)}" title="${isFav ? '取消收藏' : '收藏'}">${svgIcon('bookmark')}</button>`
      : '';
    const extInstallFooterBtn = verifiedSource
      ? `<button class="btn btn-primary detail-import ext-install" id="ext-install-confirm" data-ext-install-id="${esc(extItemId(x))}" type="button" disabled>${svgIcon('download', 'tabler-icon-sm')}<span id="ext-install-label">正在核对配置…</span></button>`
      : `<button class="btn btn-primary detail-import ext-install" type="button" disabled>${svgIcon('download', 'tabler-icon-sm')}${convertedHold ? '已暂停转交' : '无可用安装地址'}</button>`;
    const stickyFooterRowMarkup = `<div class="sheet-cta-row">${extCopyFooterBtn}${extFavFooterBtn}${extInstallFooterBtn}</div>`;
    const extDetailFollowBtn = stableId
      ? `<button class="btn btn-sm btn-outline-secondary tide-ext-action" type="button" data-shelf-follow="${esc(stableId)}" aria-pressed="${isFollow}">${isFollow ? '已关注' : '关注模块'}</button>`
      : '';
    extDetailBodyEl.innerHTML = `
      ${migratedMarkup}
      <section class="ext-detail-compact-meta" aria-label="作者与关注">
        <div class="ext-byline-row">
          <span class="ext-byline-label">作者</span>
          ${authorMarkup}
        </div>
        <div class="ext-compact-actions">${extShareMiniappBtn}${extDetailFollowBtn}${author ? `<button class="btn btn-sm btn-outline-secondary tide-ext-action" type="button" data-shelf-author="${esc(author)}" aria-pressed="${followsAuthor}">${followsAuthor ? '已关注作者' : '关注作者'}</button>` : ''}</div>
      </section>
      <p class="detail-lede ext-detail-desc${descLong ? ' is-clamped' : ''}" id="ext-detail-lede">${esc(desc || '暂无简介，请以原始配置为准。')}</p>
      ${descLong ? '<button class="detail-lede-toggle" type="button" data-desc-toggle aria-expanded="false" aria-controls="ext-detail-lede">展开完整说明</button>' : ''}
      ${tags.length ? `<ul class="ext-tags" aria-label="模块标签">${tags.map((tag) => `<li class="ext-tag badge">${svgIcon('tag', 'tabler-icon-sm')}${esc(tag)}</li>`).join('')}</ul>` : ''}
      ${riskBadgesMarkup(x, { includeExternal: true })}
      ${variantFoldMarkup(x)}
      <details class="arg-preset-panel" id="ext-arg-presets" hidden></details>
      <section class="ext-config-summary" id="ext-config-summary" aria-live="polite" aria-label="配置静态声明摘要">${extConfigSummaryMarkup(null, 'loading')}</section>
      <section class="ext-facts ext-facts-card" aria-labelledby="ext-facts-title">
        <h3 id="ext-facts-title">来源与授权核对</h3>
        <div class="detail-facts">
          <div class="detail-fact-row"><span class="detail-fact-key">来源</span><div class="detail-fact-value"><b>第三方 · ${esc(originText)}</b></div></div>
          <div class="detail-fact-row"><span class="detail-fact-key">作者</span><div class="detail-fact-value"><b>${esc(author || '未署名')}</b></div></div>
          <div class="detail-fact-row"><span class="detail-fact-key">分类</span><div class="detail-fact-value"><b>${esc(cat)}</b></div></div>
          <div class="detail-fact-row"><span class="detail-fact-key">版本</span><div class="detail-fact-value"><b title="${esc(vb.kind !== 'version' ? vb.title : '')}">${esc(versionFact)}</b></div></div>
          <div class="detail-fact-row"><span class="detail-fact-key">更新时间</span><div class="detail-fact-value"><b>${esc(updated)}</b></div></div>
          <div class="detail-fact-row"><span class="detail-fact-key">适配与授权</span><div class="detail-fact-value"><b>未核实，需自行核对原始内容</b></div></div>
        </div>
        <div class="ext-risk-note" role="note">${svgIcon('alert-circle', 'tabler-icon-sm')}<p>来自第三方${esc(originText)}，<b>未核实适配与授权状态</b>。静态声明检测不执行脚本，也不代表安全背书；请自行核对原始内容与授权范围。</p></div>
      </section>
      ${ownersMarkup}
      ${actionMarkup}
      <section class="ext-config card" aria-labelledby="ext-config-title">
        <button class="ext-config-toggle" id="ext-config-toggle" type="button" aria-expanded="false" aria-controls="ext-config-panel">
          ${svgIcon('code', 'tabler-icon-sm')}
          <span id="ext-config-title">原始配置</span><small>.sgmodule</small><span class="ext-config-toggle-label">展开</span>
        </button>
        <div class="ext-config-panel" id="ext-config-panel" hidden>
          <div class="ext-config-toolbar">
            <div class="ext-config-meta">
              <span class="ext-config-file">${esc(extConfigFilename(x))}</span>
              <span id="ext-config-status" role="status">加载中…</span>
            </div>
            <div>
              <button class="btn btn-sm btn-outline-secondary ext-config-retry" id="ext-config-retry" type="button" hidden>重试</button>
              <button class="btn btn-sm btn-outline-secondary ext-config-expand" id="ext-config-expand" type="button" disabled aria-pressed="false">全屏阅读</button>
              <button class="btn btn-sm btn-outline-primary ext-config-copy" id="ext-config-copy" type="button" disabled><span class="ext-config-copy-label">复制配置</span></button>
            </div>
          </div>
          <pre id="ext-config-text" tabindex="0">加载中…</pre>
        </div>
      </section>
      <p class="ext-detail-note">配置来自${esc(originText)}，著作权归原作者所有。页面只读取文本做静态摘要，不执行外部脚本；转交行为与步骤均以 Surge 内二次确认为准。</p>`;
    if (extDetailFooterEl) {
      extDetailFooterEl.innerHTML = stickyFooterRowMarkup;
      extDetailFooterEl.hidden = false;
    }
    extDetailReturnFocus = trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setBackdropInert(true);
    extDetailEl.showModal();
    extDetailEl.focus({ preventScroll: true });
    if (supports('6.1')) tg.BackButton.show();
    if (supports('7.7')) { try { tg.disableVerticalSwipes(); } catch { /* 忽略 */ } }
    syncExtInstallAction();
    syncButtons();
    loadExtConfig(x);
    void markExternalSeenAfterIdentity(x, verifiedUid);
  }

  async function markExternalSeenAfterIdentity(x, startedUid) {
    await identityReady;
    await prefsReady;
    if (sessionExpired || !extDetailEl.open || extDetailModule !== x) return;
    if (startedUid && verifiedUid !== startedUid) return; // 等待期间切换账号不写入旧/新账号
    markExternalSeen(x);
  }

  function closeExtDetail() {
    if (extDetailEl.open) extDetailEl.close();
  }

  async function loadExtConfig(x) {
    const snapshot = takeIdentity();
    extDetailConfigSnapshot = snapshot;
    const request = ++extDetailRequest;
    const status = document.getElementById('ext-config-status');
    const text = document.getElementById('ext-config-text');
    const copy = document.getElementById('ext-config-copy');
    const retry = document.getElementById('ext-config-retry');
    if (!status || !text || !copy || !retry) return;
    extDetailConfigState = 'loading';
    extDetailConfig = '';
    const ack = document.getElementById('ext-unverified-ack');
    if (ack) ack.checked = false;
    syncExtInstallAction();
    const raw = safeExternalRawUrl(x?.rawUrl);
    if (!raw) {
      status.textContent = '配置不可用';
      text.textContent = '缺少可信的配置地址，无法读取。';
      copy.disabled = true;
      retry.hidden = true;
      extDetailConfigState = 'blocked';
      setExtConfigSummary(null, 'error', '缺少可信的配置地址，无法读取原始配置，已禁止转交。', false);
      syncExtInstallAction();
      return;
    }
    status.textContent = '加载中…';
    text.textContent = '加载中…';
    copy.disabled = true;
    retry.hidden = true;
    setExtConfigSummary(null, 'loading');
    if (!extSourceVerified(x)) {
      const hold = isConvertedHold(x);
      status.textContent = hold ? '暂缓导入' : '来源未核实';
      text.textContent = hold
        ? '该模块因格式转换核验暂缓导入，未读取原始配置。'
        : '来源未核实，未读取原始配置。';
      retry.hidden = true;
      extDetailConfigState = 'blocked';
      setExtConfigSummary(
        null,
        'error',
        hold
          ? '该模块因格式转换核验暂缓导入，已暂停转交 Surge，未获取原始配置。'
          : '来源未核实，未获取原始配置，MITM、脚本与参数声明未知，已禁止转交。',
        false
      );
      syncExtInstallAction();
      return;
    }
    try {
      const resp = publicCatalogDemo
        ? await fetch(raw, { cache: 'force-cache', mode: 'cors', credentials: 'omit' })
        : await fetch(`${apiBase}/ext-config?id=${encodeURIComponent(x.id)}`, apiFetchOptions({
            cache: 'no-store',
          }));
      if (!identityStillValid(snapshot)) return;
      if (isAuthExpiredStatus(resp.status)) {
        extDetailConfigState = 'blocked';
        syncExtInstallAction();
        return;
      }
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const config = await resp.text();
      if (!identityStillValid(snapshot) || request !== extDetailRequest || !extDetailEl.open || extDetailModule !== x) return;
      extDetailConfig = config;
      status.textContent = `${config.split('\n').length} 行`;
      renderConfigCodeInto(text, config, '暂无内容');
      copy.disabled = !config;
      const expandBtn = document.getElementById('ext-config-expand');
      if (expandBtn) expandBtn.disabled = !config;
      // 只做静态文本分析，不执行配置中的任何脚本，也不把原文插入 HTML。
      const info = config ? catalogInspectConfig(config) : null;
      const usable = Boolean(config && info && info.valid);
      extDetailConfigState = usable ? 'ready' : 'unverified';
      if (usable) {
        setExtConfigSummary(info, 'done', '', false);
        renderExtArgPresets(config);
      } else if (config) {
        setExtConfigSummary(info, 'done', '静态校验未通过，声明不能作为可靠性依据；可重新读取或核对原始配置。', true);
        renderExtArgPresets('');
      } else {
        setExtConfigSummary(null, 'error', '配置内容为空，无法得到声明摘要，请核对原始来源。', true);
      }
      syncExtInstallAction();
    } catch (_) {
      if (!identityStillValid(snapshot) || request !== extDetailRequest || !extDetailEl.open || extDetailModule !== x) return;
      extDetailConfig = '';
      extDetailConfigState = 'unverified';
      status.textContent = publicCatalogDemo ? '读取受限' : '加载失败';
      text.textContent = publicCatalogDemo
        ? '浏览器直连原始配置失败（源站可能限制跨域），可在 Telegram 小程序内查看完整配置。'
        : '配置加载失败，请重试。';
      retry.hidden = false;
      setExtConfigSummary(null, 'error', '原始配置读取失败，MITM、脚本与参数声明未知；可重新读取或主动确认未核实后继续。', true);
      syncExtInstallAction();
    }
  }

  // 身份确认/重验会推进 epoch 或 request，使核对中的旧回包按隔离规则被丢弃；
  // 详情仍打开时以新身份快照重新核对，避免永久停在“正在核对配置…”。切号已关闭详情，不重启。
  function restartExtConfigAfterIdentity() {
    if (sessionExpired || !extDetailEl?.open || !extDetailModule) return;
    if (extDetailConfigState !== 'loading' || identityStillValid(extDetailConfigSnapshot)) {
      syncExtInstallAction();
      return;
    }
    void loadExtConfig(extDetailModule);
  }

  async function copyExtConfig() {
    if (!extDetailConfig || !extDetailModule || !extSourceVerified(extDetailModule)) return;
    const button = document.getElementById('ext-config-copy');
    const label = button?.querySelector('.ext-config-copy-label');
    if (await execCopy(extDetailConfig)) {
      if (label) label.textContent = '已复制';
      toast('已复制完整配置');
      setTimeout(() => { if (label) label.textContent = '复制配置'; }, 1800);
      return;
    }
    const pre = document.getElementById('ext-config-text');
    if (!pre) return;
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(pre);
    selection.removeAllRanges();
    selection.addRange(range);
    toast('请长按选中的配置文本复制');
  }

  function extDirectoryItems() {
    return extAll.filter((x) => x && x.status !== 'removed' && !isConvertedHold(x));
  }

  function extFiltered(category = extSelectedCategory, tag = extSelectedTag, query = (extSearchEl.value || '').trim().toLowerCase()) {
    const index = getCatalogIndex();
    const source = query && index && typeof index.search === 'function'
      ? index.search(query).external
      : extDirectoryItems();
    return (Array.isArray(source) ? source : []).filter((x) => {
      if (!x || x.status === 'removed' || isConvertedHold(x)) return false;
      if (category && extCategory(x) !== category) return false;
      if (tag && !(Array.isArray(x.tags) && x.tags.includes(tag))) return false;
      return true;
    });
  }

  function syncExtPageStatus() {
    const total = extPageRows.length;
    const remaining = total - extPageCount;
    const prefix = extSnapshotStale ? '索引刷新失败，当前显示离线缓存 · ' : '';
    extMetaEl.textContent = prefix + (total ? `显示 1–${extPageCount} / 共 ${total} 个模块` : '共 0 个模块');
    extMoreEl.hidden = remaining <= 0;
    if (remaining > 0) extMoreEl.textContent = `加载更多（剩余 ${remaining} 个）`;
  }

  function appendExtPage(moveFocus = false) {
    if (!extLoaded || extPageSnapshot !== extAll) return;
    const start = extPageCount;
    const batch = extPageRows.slice(start, start + EXT_PAGE_SIZE);
    if (!batch.length) return;
    const wasFocused = document.activeElement === extMoreEl;
    extListEl.insertAdjacentHTML('beforeend', batch.map((x) => extCard(x, extPageQuery)).join(''));
    extPageCount += batch.length;
    syncExtPageStatus();
    if (wasFocused && (moveFocus || extMoreEl.hidden)) {
      extListEl.querySelectorAll('.ext-card')[start]?.querySelector('button, a[href]')?.focus({ preventScroll: true });
    }
  }

  function restoreExternalPage() {
    if (!extLoaded || !extRestorePage) return;
    const target = Math.min(extPageRows.length, extRestorePage);
    while (extPageCount < target) {
      const before = extPageCount;
      appendExtPage();
      if (extPageCount === before) break;
    }
    extRestorePage = 0;
  }

  function renderExternal() {
    if (!extLoaded) return;
    const query = (extSearchEl.value || '').trim();
    const key = JSON.stringify([extSelectedCategory, extSelectedTag, extSort, query]);
    if (extPageSnapshot === extAll && extPageKey === key) {
      syncExtPageStatus();
      syncExtControls();
      restoreExternalPage();
      return;
    }
    const matched = extFiltered(extSelectedCategory, extSelectedTag, query.toLowerCase());
    if (extSort === 'name') {
      const index = getCatalogIndex();
      if (index && typeof index.compareName === 'function') matched.sort((a, b) => index.compareName(a, b));
      else matched.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'zh-Hans-CN', { numeric: true }));
    }
    invalidateLinkCopy();
    extVisibleItems.clear();
    extPageSnapshot = extAll;
    extPageKey = key;
    extPageRows = matched;
    extPageCount = 0;
    extPageQuery = query;
    const priorityMarkup = externalPriorityMarkup(matched, query);
    extListEl.innerHTML = priorityMarkup + (matched.length ? ''
      : `<div class="empty ext-empty"><span>${priorityMarkup ? '没有匹配的外部版本' : '没有匹配的模块'}</span><button class="btn btn-outline-primary ext-reset" data-ext-reset type="button">清除筛选</button></div>`);
    if (matched.length) appendExtPage();
    else syncExtPageStatus();
    restoreExternalPage();
    syncExtIconImages(extListEl);
    syncExtControls();
  }

  function fillExtFilters() {
    const active = extDirectoryItems();
    const grouped = new Map();
    for (const x of active) {
      const category = extCategory(x);
      if (!grouped.has(category)) grouped.set(category, []);
      grouped.get(category).push(x);
    }
    const categories = [...grouped].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh-Hans-CN'));
    const tagCounts = new Map();
    for (const x of active) {
      for (const tag of Array.isArray(x.tags) ? x.tags : []) {
        if (typeof tag === 'string') tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }
    }
    const tags = [...tagCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'));
    const option = (value, label, count, attr) => `<button class="btn btn-sm btn-outline-secondary ext-filter-option" type="button" ${attr}="${esc(value)}" aria-pressed="false"><span>${esc(label)}</span><span class="ext-option-count">${count}</span></button>`;
    extFilterCategoriesEl.innerHTML = option('', '全部分类', active.length, 'data-ext-filter-category') +
      categories.map(([name, list]) => option(name, name, list.length, 'data-ext-filter-category')).join('');
    extFilterTagsEl.innerHTML = option('', '全部标签', active.length, 'data-ext-filter-tag') +
      tags.map(([name, count]) => option(name, name, count, 'data-ext-filter-tag')).join('');
    syncExtFilterOptions();
  }

  function syncExtFilterOptions() {
    for (const btn of extFilterCategoriesEl.querySelectorAll('[data-ext-filter-category]')) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-ext-filter-category') === extDraftCategory));
    }
    for (const btn of extFilterTagsEl.querySelectorAll('[data-ext-filter-tag]')) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-ext-filter-tag') === extDraftTag));
    }
    const count = extFiltered(extDraftCategory, extDraftTag).length;
    extFilterApplyEl.textContent = count ? `查看 ${count} 个模块` : '查看结果';
  }

  function syncExtControls() {
    const hasQuery = Boolean((extSearchEl.value || '').trim());
    for (const btn of extSortEl.querySelectorAll('[data-ext-sort]')) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-ext-sort') === extSort));
      if (btn.getAttribute('data-ext-sort') === 'recommended') {
        // 按当前真实实现命名：无查询保持索引默认顺序；有查询按名称精确/前缀/包含与字段匹配排序。
        btn.textContent = hasQuery ? '匹配相关度' : '默认顺序';
        btn.setAttribute('title', hasQuery ? '按名称精确、前缀、包含匹配与字段命中排序' : '保持索引的默认顺序，未计算推荐分数');
      }
    }
    const selected = Number(Boolean(extSelectedCategory)) + Number(Boolean(extSelectedTag));
    extFilterBadgeEl.hidden = selected === 0;
    extFilterBadgeEl.textContent = String(selected);
    extFilterToggleEl.setAttribute('aria-label', selected ? `筛选，已选 ${selected} 项` : '筛选');
    const chips = [];
    if (extSelectedCategory) chips.push(`<button class="btn btn-sm btn-outline-secondary ext-clear-chip" type="button" data-ext-clear="category"><span>分类</span><b>${esc(extSelectedCategory)}</b><span aria-hidden="true">×</span></button>`);
    if (extSelectedTag) chips.push(`<button class="btn btn-sm btn-outline-secondary ext-clear-chip" type="button" data-ext-clear="tag"><span>标签</span><b>${esc(extSelectedTag)}</b><span aria-hidden="true">×</span></button>`);
    extActiveEl.hidden = chips.length === 0;
    extActiveEl.innerHTML = chips.join('');
  }

  function syncExternalURL(replace = false) {
    if (extScrollTimer) { clearTimeout(extScrollTimer); extScrollTimer = 0; }
    const url = new URL(location.href);
    url.searchParams.set('view', 'external');
    for (const key of ['cat', 'filter', 'status', 'kind', 'topic', 'app', 'author']) url.searchParams.delete(key);
    const query = extSearchEl.value.trim();
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    if (extSelectedCategory) url.searchParams.set('category', extSelectedCategory);
    else url.searchParams.delete('category');
    if (extSelectedTag) url.searchParams.set('tag', extSelectedTag);
    else url.searchParams.delete('tag');
    if (extSort === 'name') url.searchParams.set('sort', 'name');
    else url.searchParams.delete('sort');
    history[replace ? 'replaceState' : 'pushState']({
      view: 'external',
      page: Math.max(0, Math.floor(extPageCount)),
      scroll: Math.max(0, Math.floor(window.scrollY || 0)),
    }, '', url);
  }

  window.addEventListener('scroll', () => {
    if (view !== 'external' || extScrollTimer) return;
    extScrollTimer = setTimeout(() => {
      extScrollTimer = 0;
      if (view === 'external' && history.state?.view === 'external') syncExternalURL(true);
    }, 200);
  }, { passive: true });
  window.addEventListener('pagehide', () => {
    if (view === 'external' && history.state?.view === 'external') syncExternalURL(true);
  });

  function applyExternalURL(saved = null) {
    clearTimeout(extSearchTimer);
    extSearchTimer = 0;
    const params = new URLSearchParams(location.search);
    extSearchEl.value = params.get('q') || '';
    extSelectedCategory = params.get('category') || '';
    extSelectedTag = params.get('tag') || '';
    extSort = params.get('sort') === 'name' ? 'name' : 'recommended';
    syncExtControls();
    const state = saved && typeof saved === 'object' && saved.view === 'external' ? saved : null;
    const requestedPage = state ? Math.floor(Number(state.page)) : 0;
    extRestorePage = state && Number.isFinite(requestedPage)
      ? Math.min(100000, Math.max(EXT_PAGE_SIZE, requestedPage)) : 0;
    renderExternal();
    if (!state) return null;
    const scroll = Math.floor(Number(state.scroll));
    return Number.isFinite(scroll) && scroll >= 0 ? Math.min(scroll, 10000000) : 0;
  }

  function validateExtSelection() {
    const active = extDirectoryItems();
    const categories = new Set(active.map(extCategory));
    const tags = new Set(active.flatMap((x) => Array.isArray(x.tags) ? x.tags : []));
    const validCategory = !extSelectedCategory || categories.has(extSelectedCategory);
    const validTag = !extSelectedTag || tags.has(extSelectedTag);
    if (!validCategory) extSelectedCategory = '';
    if (!validTag) extSelectedTag = '';
    if ((!validCategory || !validTag) && view === 'external') syncExternalURL(true);
  }

  function openExtFilter() {
    if (!extLoaded) { toast('模块索引加载中，请稍候'); return; }
    if (extFilterEl.open) return;
    extDraftCategory = extSelectedCategory;
    extDraftTag = extSelectedTag;
    extFilterReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    syncExtFilterOptions();
    setBackdropInert(true);
    extFilterEl.showModal();
    extFilterEl.focus({ preventScroll: true });
    extFilterToggleEl.setAttribute('aria-expanded', 'true');
    if (supports('6.1')) tg.BackButton.show();
    if (supports('7.7')) { try { tg.disableVerticalSwipes(); } catch { /* 忽略 */ } }
    syncButtons();
  }

  function closeExtFilter() {
    if (extFilterEl.open) extFilterEl.close();
  }

  // 失败态与空态必须分开：没有结果是正常状态，加载失败是故障，不能混为一谈。
  function errorState(message, retryAttr, retryLabel = '重试') {
    return `<div class="empty error-state" role="alert">
      <span>${esc(message)}</span>
      <button class="btn btn-outline-primary empty-action" ${retryAttr} type="button">${esc(retryLabel)}</button>
    </div>`;
  }

  window.KolaEnsureExternal = () => extLoadPromise || loadExternal(true);
  function loadExternal(force) {
    if(extLoadPromise)return extLoadPromise;
    const wasLoaded = extLoaded;
    const snapshot = takeIdentity();
    const initialIdentity = !snapshot.uid && snapshot.request <= 1;
    const externalIdentityValid = () => usePublicCatalog
      ? (!sessionExpired && (identityStillValid(snapshot) || Boolean(
          initialIdentity && identityRequest <= 1 &&
          (ownerEpoch === snapshot.epoch || ownerEpoch === snapshot.epoch + 1)
        )))
      : (identityStillValid(snapshot) || Boolean(
          initialIdentity && !sessionExpired && identityRequest <= 1 &&
          (ownerEpoch === snapshot.epoch || ownerEpoch === snapshot.epoch + 1)
        ));
    const request = ++extLoadRequest;
    const promise = (async () => {
      const fetchList = async (url, expectedDigest) => {
        if (request !== extLoadRequest || !externalIdentityValid()) throw Error('stale request');
        const resp = await fetch(apiBase + url, apiFetchOptions({ cache: expectedDigest ? 'default' : 'no-store' }));
        if (request !== extLoadRequest || !externalIdentityValid()) {
          const err = new Error('stale-identity');
          err.staleIdentity = true;
          throw err;
        }
        if (isAuthExpiredStatus(resp.status)) {
          const err = new Error('session-expired');
          err.sessionExpired = true;
          throw err;
        }
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        let parsed;
        if(expectedDigest){
          const bytes=await resp.arrayBuffer();
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
          if(hash!==String(expectedDigest).toLowerCase())throw Error('catalog shard digest mismatch');
          parsed=JSON.parse(new TextDecoder().decode(bytes));
        }else parsed=await resp.json();
        if (!externalIdentityValid()) {
          const err = new Error('stale-identity');
          err.staleIdentity = true;
          throw err;
        }
        return parsed;
      };
      if (!usePublicCatalog && !extLoaded) {
        const cached = extCacheGet();
        if (cached) {
          extAll = normalizeExternalModules(cached);
          extLoaded = true;
          extLoadFailed = false;
          fillExtFilters();
          validateExtSelection();
          renderExternal();
          syncExternalGrouping();
          renderExplore();
          renderSyncStatusBar();
        }
        const idbCached = hasIndexedDB() ? await extIdbGet() : null;
        if (request !== extLoadRequest || !externalIdentityValid()) return extAll;
        if (idbCached && Array.isArray(idbCached.d) && idbCached.d.length && idbCached.t && Date.now() - idbCached.t < EXT_TTL) {
          extAll = normalizeExternalModules(idbCached.d);
          extLoaded = true;
          extLoadFailed = false;
          fillExtFilters();
          validateExtSelection();
          renderExternal();
          syncExternalGrouping();
          renderExplore();
          renderSyncStatusBar();
          if (idbCached.version?.manifestDigest && idbCached.meta) {
            window.KolaCatalogFeed = { version: idbCached.version, files: idbCached.meta, stale: true };
            syncModuleIconsFromFeed(window.KolaCatalogFeed);
            window.dispatchEvent(new Event('kolaflow:catalog-update'));
          }
          if (!wasLoaded &&
              /^[a-f0-9]{64}$/.test(idbCached.version?.manifestDigest || '') &&
              Number.isSafeInteger(idbCached.version?.generation) &&
              idbCached.meta) {
            try {
              const latest = await fetchList('/catalog/version');
              if (request !== extLoadRequest || !externalIdentityValid()) return extAll;
              if (sameCatalogVersion(latest, idbCached.version)) {
                extSnapshotStale = false;
                extCatalogVersion = normalizeCatalogVersion(latest);
                window.KolaCatalogFeed = { version: extCatalogVersion, files: idbCached.meta };
                syncModuleIconsFromFeed(window.KolaCatalogFeed);
                window.dispatchEvent(new Event('kolaflow:catalog-update'));
                scheduleCatalogProbe();
                renderSyncStatusBar();
                return extAll;
              }
            } catch (err) {
              if (request !== extLoadRequest || !externalIdentityValid() || err?.staleIdentity) return extAll;
              if (err?.sessionExpired || sessionExpired) return extAll;
            }
          }
        }
      }
      try {
        if (usePublicCatalog) {
          if (!publicCatalogAdapter) throw new Error('public catalog adapter unavailable');
          const result = await publicCatalogAdapter.load();
          if (request !== extLoadRequest || !externalIdentityValid()) return extAll;
          extSnapshotStale = Boolean(result.stale);
          extAll = result.items;
          extCatalogVersion = result.version || null;
          if (result.meta) {
            window.KolaCatalogFeed = { version: extCatalogVersion, files: result.meta, ...(result.stale ? { stale: true } : {}) };
            syncModuleIconsFromFeed(window.KolaCatalogFeed);
            window.dispatchEvent(new Event('kolaflow:catalog-update'));
          } else if (window.KolaCatalogFeed) {
            window.KolaCatalogFeed = { ...window.KolaCatalogFeed, stale: true };
            syncModuleIconsFromFeed(window.KolaCatalogFeed);
            window.dispatchEvent(new Event('kolaflow:catalog-update'));
          }
          if(extDetailEl.open && extDetailModule){
            const updated=extAll.find(item=>item.id===extDetailModule.id);
            if(!updated||JSON.stringify(updated)!==JSON.stringify(extDetailModule))closeExtDetail();
          }
          scheduleCatalogProbe();
          extLoaded = true;
          extLoadFailed = false;
          fillExtFilters();
          validateExtSelection();
          renderExternal();
          syncExternalGrouping();
          renderExplore();
          renderSyncStatusBar();
          return extAll;
        }
        let list;
        for(let attempt=0;attempt<2;attempt++){
          try{list=await window.KolaCatalog.loadCatalog(fetchList);break;}
          catch(err){if(attempt||!(/HTTP 409|generation changed/.test(err.message)))throw err;}
        }
        if (request !== extLoadRequest || !externalIdentityValid()) return extAll;
        extSnapshotStale = false;
        extAll = list;
        extCatalogVersion=list.catalogVersion||null;
        if(list.catalogMeta) {
          window.KolaCatalogFeed={version:extCatalogVersion,files:list.catalogMeta};
          syncModuleIconsFromFeed(window.KolaCatalogFeed);
          window.dispatchEvent(new Event('kolaflow:catalog-update'));
        }else if(list.catalogVersion?.manifestDigest){
          // Preserve prior complete feed, explicitly mark that it is stale.
          if(window.KolaCatalogFeed)window.KolaCatalogFeed={...window.KolaCatalogFeed,stale:true};
          syncModuleIconsFromFeed(window.KolaCatalogFeed);
          window.dispatchEvent(new Event('kolaflow:catalog-update'));
        }else if(window.KolaCatalogFeed){
          window.KolaCatalogFeed=null;
          syncModuleIconsFromFeed(null);
          window.dispatchEvent(new Event('kolaflow:catalog-update'));
        }
        // A previously displayed detail must not retain revoked or changed raw actions.
        if(extDetailEl.open && extDetailModule){
          const updated=list.find(item=>item.id===extDetailModule.id);
          if(!updated||JSON.stringify(updated)!==JSON.stringify(extDetailModule))closeExtDetail();
        }
        scheduleCatalogProbe();
        extLoaded = true;
        extLoadFailed = false;
        void extIdbSet({ v: 5, t: Date.now(), d: Array.from(extAll), version: extCatalogVersion, meta: list.catalogMeta || null });
        if (!hasIndexedDB()) extCacheSet(extAll);
        fillExtFilters();
        validateExtSelection();
        renderExternal();
        syncExternalGrouping();
        renderExplore();
        renderSyncStatusBar();
      } catch (err) {
        if (request !== extLoadRequest || !externalIdentityValid() || err?.staleIdentity) return extAll;
        if (!usePublicCatalog && (err?.sessionExpired || sessionExpired)) return extAll;
        if (extLoaded && extAll.length) {
          // 有快照兜底：列表继续可用，并保留已加载数量与离线提示。
          extSnapshotStale = true;
          if (usePublicCatalog && window.KolaCatalogFeed) {
            window.KolaCatalogFeed = { ...window.KolaCatalogFeed, stale: true };
            window.dispatchEvent(new Event('kolaflow:catalog-update'));
          }
          syncExtPageStatus();
          syncExternalGrouping();
          renderExplore();
          renderSyncStatusBar();
        } else {
          // 目录失败且无缓存：明确错误态 + 重试，绝不回退私有后端 /catalog/*。
          extLoaded = false;
          extLoadFailed = true;
          extAll = [];
          extMoreEl.hidden = true;
          extMetaEl.textContent = usePublicCatalog ? '公开目录加载失败' : '模块索引加载失败';
          extListEl.innerHTML = usePublicCatalog
            ? errorState('公开目录加载失败，请检查网络后重试', 'data-ext-retry', '重新加载')
            : errorState('模块索引加载失败，请检查网络后重试', 'data-ext-retry', '重新加载');
          syncExternalGrouping();
          renderExplore();
          renderSyncStatusBar();
        }
      }
      return extAll;
    })();
    extLoadPromise = promise;
    scheduleCatalogProbe();
    promise.finally(() => {
      if (extLoadPromise === promise) extLoadPromise = null;
    });
    return promise;
  }

  function queueExtSearch() {
    clearTimeout(extSearchTimer);
    extSearchTimer = 0;
    if (view !== 'external') return;
    extSearchTimer = setTimeout(() => {
      extSearchTimer = 0;
      if (view !== 'external') return;
      renderExternal();
      syncExternalURL(true);
    }, 140);
  }
  extSearchEl.addEventListener('compositionstart', () => {
    extSearchComposing = true;
    clearTimeout(extSearchTimer);
    extSearchTimer = 0;
  });
  extSearchEl.addEventListener('compositionend', () => {
    extSearchComposing = false;
    if (view === 'external') queueExtSearch();
    else {
      clearTimeout(extSearchTimer);
      extSearchTimer = 0;
    }
  });
  extSearchEl.addEventListener('input', (e) => {
    if (view !== 'external') return;
    if (!extSearchComposing && !e.isComposing) queueExtSearch();
  });
  extMoreEl.addEventListener('click', (e) => {
    appendExtPage(e.detail === 0);
    syncExternalURL(true);
  });
  extSortEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ext-sort]');
    if (!btn || btn.getAttribute('data-ext-sort') === extSort) return;
    extSort = btn.getAttribute('data-ext-sort');
    renderExternal();
    syncExternalURL(true);
    haptic('selection');
  });
  extFilterToggleEl.addEventListener('click', openExtFilter);
  document.getElementById('ext-filter-close').addEventListener('click', closeExtFilter);
  document.getElementById('ext-filter-reset').addEventListener('click', () => {
    extDraftCategory = '';
    extDraftTag = '';
    syncExtFilterOptions();
  });
  extFilterCategoriesEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ext-filter-category]');
    if (!btn) return;
    extDraftCategory = btn.getAttribute('data-ext-filter-category');
    syncExtFilterOptions();
  });
  extFilterTagsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ext-filter-tag]');
    if (!btn) return;
    extDraftTag = btn.getAttribute('data-ext-filter-tag');
    syncExtFilterOptions();
  });
  extFilterApplyEl.addEventListener('click', () => {
    extSelectedCategory = extDraftCategory;
    extSelectedTag = extDraftTag;
    renderExternal();
    syncExternalURL();
    closeExtFilter();
  });
  extFilterEl.addEventListener('click', (e) => { if (e.target === extFilterEl) closeExtFilter(); });
  extFilterEl.addEventListener('close', () => {
    const skipFocus = overlayFocusSkip.delete('extFilter');
    extFilterToggleEl.setAttribute('aria-expanded', 'false');
    setBackdropInert(false);
    syncTgBack();
    if (supports('7.7')) { try { tg.enableVerticalSwipes(); } catch { /* 忽略 */ } }
    syncButtons();
    const target = extFilterReturnFocus;
    extFilterReturnFocus = null;
    if (!skipFocus && target?.isConnected) target.focus({ preventScroll: true });
  });
  extActiveEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ext-clear]');
    if (!btn) return;
    if (btn.getAttribute('data-ext-clear') === 'category') extSelectedCategory = '';
    else extSelectedTag = '';
    renderExternal();
    syncExternalURL();
  });
  extListEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-ext-retry]')) {
      loadExternal(true);
      return;
    }
    if (e.target.closest('[data-ext-reset]')) {
      extSelectedCategory = '';
      extSelectedTag = '';
      extSearchEl.value = '';
      renderExternal();
      syncExternalURL();
      return;
    }
    const selfBtn = e.target.closest('[data-self-detail-id]');
    if (selfBtn) {
      haptic('light');
      openDetail(selfBtn.getAttribute('data-self-detail-id'));
      return;
    }
    const copyBtn = e.target.closest('[data-ext-copy-id]');
    if (copyBtn) {
      const item = extVisibleItems.get(copyBtn.getAttribute('data-ext-copy-id'));
      if (item) copyModuleLink('external', item.id, copyBtn);
      return;
    }
    const detailBtn = e.target.closest('[data-ext-detail-id]');
    if (detailBtn) {
      const item = extVisibleItems.get(detailBtn.getAttribute('data-ext-detail-id'));
      if (item) {
        haptic('light');
        openExtDetail(item, detailBtn);
      }
      return;
    }
    const btn = e.target.closest('[data-ext-install-id]');
    if (btn) openExternalInstall(extVisibleItems.get(btn.getAttribute('data-ext-install-id')), btn);
  });
  extListEl.addEventListener('load', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches('[data-ext-icon-image]')) return;
    if (img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
  }, true);
  extListEl.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.matches('[data-ext-icon-image]')) {
      img.parentElement?.classList?.remove('has-icon-img');
      img.remove();
      return;
    }
    if (!img.matches('[data-ext-avatar-image]')) return;
    img.remove();
  }, true);
  extDetailEl.addEventListener('load', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches('[data-ext-icon-image]')) return;
    if (img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
  }, true);
  extDetailEl.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.matches('[data-ext-icon-image]')) {
      img.parentElement?.classList?.remove('has-icon-img');
      img.remove();
      return;
    }
    if (!img.matches('[data-ext-avatar-image]')) return;
    img.remove();
  }, true);
  document.getElementById('ext-detail-close').addEventListener('click', closeExtDetail);
  extDetailEl.addEventListener('click', (e) => { if (e.target === extDetailEl) closeExtDetail(); });
  extDetailEl.addEventListener('close', () => {
    const skipFocus = overlayFocusSkip.delete('extDetail');
    invalidateLinkCopy();
    extDetailRequest++;
    extDetailModule = null;
    extDetailConfig = '';
    extDetailConfigSnapshot = null;
    extDetailConfigState = 'loading';
    extInstallHandedOff = false;
    const selfModalOpen = modal.open;
    setBackdropInert(selfModalOpen);
    syncTgBack();
    if (!selfModalOpen && supports('7.7')) { try { tg.enableVerticalSwipes(); } catch { /* 忽略 */ } }
    syncButtons();
    if (extDetailFooterEl) {
      extDetailFooterEl.innerHTML = '';
      extDetailFooterEl.hidden = true;
    }
    const target = extDetailReturnFocus;
    extDetailReturnFocus = null;
    if (!skipFocus && target?.isConnected && !extDetailEl.contains(target)) target.focus({ preventScroll: true });
  });
  extDetailEl.addEventListener('click', (e) => {
    const selfBtn = e.target.closest('[data-self-detail-id]');
    if (selfBtn) {
      const selfId = selfBtn.getAttribute('data-self-detail-id');
      const returnFocus = extDetailReturnFocus;
      extDetailReturnFocus = null;
      closeExtDetail();
      if (detailModule === selfId && modal.open) {
        if (returnFocus?.isConnected && !extDetailEl.contains(returnFocus) && !modal.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
      } else {
        openDetail(selfId);
        if (returnFocus?.isConnected && !extDetailEl.contains(returnFocus) && !modal.contains(returnFocus)) modalReturnFocus = returnFocus;
      }
      return;
    }
    const install = e.target.closest('[data-ext-install-id]');
    if (install) {
      openExternalInstall(extDetailModule, install);
      return;
    }
    const extShareMiniapp = e.target.closest('[data-ext-share-miniapp]');
    if (extShareMiniapp) {
      if (extDetailModule) void shareMiniappLink(externalTelegramLink(extDetailModule));
      return;
    }
    const copyLink = e.target.closest('[data-ext-detail-copy]');
    if (copyLink) {
      if (extDetailModule && extSourceVerified(extDetailModule)) {
        copyModuleLink('external', extDetailModule.id, copyLink);
      }
      return;
    }
    const descToggle = e.target.closest('[data-desc-toggle]');
    if (descToggle) {
      toggleDetailDescButton(descToggle);
      return;
    }
    const toggle = e.target.closest('#ext-config-toggle');
    if (toggle) {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.querySelector('.ext-config-toggle-label').textContent = open ? '收起' : '展开';
      document.getElementById('ext-config-panel').hidden = !open;
      return;
    }
    if (e.target.closest('#ext-config-retry') || e.target.closest('[data-ext-config-retry]')) {
      if (extDetailModule) loadExtConfig(extDetailModule);
      return;
    }
    if (e.target.closest('#ext-config-copy')) copyExtConfig();
    const extExpandBtn = e.target.closest('#ext-config-expand');
    if (extExpandBtn) {
      const card = extExpandBtn.closest('.ext-config');
      if (card) {
        const expanded = card.classList.toggle('is-fullscreen');
        extExpandBtn.setAttribute('aria-pressed', String(expanded));
        extExpandBtn.textContent = expanded ? '退出全屏' : '全屏阅读';
        haptic('light');
      }
    }
  });
  extDetailBodyEl.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-variant-ext-id]');
    if (!btn) return;
    const vid = btn.getAttribute('data-variant-ext-id');
    const target = (Array.isArray(extAll) ? extAll : []).find((item) => extItemId(item) === vid);
    if (!target || target === extDetailModule) return;
    overlayFocusSkip.add('extDetail');
    extDetailEl.close();
    requestAnimationFrame(() => openExtDetail(target));
  });
  extDetailBodyEl.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'ext-unverified-ack') syncExtInstallAction();
  });
  syncExtControls();

  // v2.7 起导入动作固定在详情 Sheet 内，原生底栏不再承担该入口。
  function syncButtons() {
    if (typeof syncExtInstallAction === 'function') syncExtInstallAction();
    if (!supports('6.1')) return;
    const mb = tg.MainButton;
    const sb = supports('7.10') ? tg.SecondaryButton : null;
    mb.hide();
    if (sb) sb.hide();
  }

  // t.me 邀请链接必须在 Telegram 内打开（openTelegramLink）；其余走外部浏览器。
  function openExternal(url) {
    if (/^https:\/\/t\.me\//.test(url) && typeof tg.openTelegramLink === 'function') {
      try { tg.openTelegramLink(url); return true; } catch (_) { /* 降级尝试 window.open */ }
    } else if (typeof tg.openLink === 'function') {
      try { tg.openLink(url); return true; } catch (_) { /* 降级尝试 window.open */ }
    }
    try {
      if (typeof window.open === 'function') {
        const win = window.open(url, '_blank');
        return win !== null && win !== false;
      }
    } catch (_) { /* 忽略 */ }
    return false;
  }

  function installUrl(name) {
    return `${installBase}/install/${encodeURIComponent(name)}?initData=${encodeURIComponent(tg.initData)}`;
  }

  // ---- 弹层生命周期：原生 dialog 的 top layer / Esc / 焦点管理；TG BackButton 接管返回 ----
  function openModal(trigger = null) {
    if (modal.open) return;
    modalReturnFocus = trigger instanceof HTMLElement
      ? trigger
      : (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setBackdropInert(true);
    modal.showModal();
    // showModal 会自动聚焦第一个可聚焦后代（关闭按钮），触发 :focus-visible 画出一圈焦点框。
    // 把焦点收回 dialog 自身：Esc 与 Tab 仍正常，只有用户真正 Tab 时元素才显示焦点环。
    modal.focus({ preventScroll: true });
    if (supports('6.1')) tg.BackButton.show();
    if (supports('7.7')) { try { tg.disableVerticalSwipes(); } catch { /* 忽略 */ } }
    syncButtons();
  }

  function closeModal() {
    if (extDetailEl.open) {
      closeExtDetail();
      return;
    }
    if (configDialog.open) {
      configDialog.close();
      clearConfigDialogDom();
      return;
    }
    if (modal.open) modal.close();
  }

  function appendCodeToken(parent, text, className = '') {
    if (!text) return;
    const token = document.createElement('span');
    token.textContent = text;
    if (className) token.className = className;
    parent.appendChild(token);
  }

  function isIdentStart(ch) {
    return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z');
  }
  function isIdentChar(ch) {
    return isIdentStart(ch) || (ch >= '0' && ch <= '9') || ch === '_' || ch === '.' || ch === '-';
  }

  // [Map Local] / [Script] / [* Rewrite] 是 Surge 声明语法，不是 JS：按
  // key=value、URL/pattern、引号字符串、数字与 %APPEND% 着色；严格线性扫描，避免长无等号行回溯。
  function highlightDeclarationLine(parent, line) {
    const commentAt = line.search(/\s+#/);
    const code = commentAt < 0 ? line : line.slice(0, commentAt);
    const comment = commentAt < 0 ? '' : line.slice(commentAt);
    let cursor = 0;
    // Map Local / Rewrite 行可能以 URL 或 ^https?:// 正则开头，先整体识别。
    const leading = code.match(/^(\s*)(\^?(?:https?\??|wss?\??):(?:\\?\/){2}[^\s,]*)/);
    if (leading) {
      appendCodeToken(parent, leading[1]);
      appendCodeToken(parent, leading[2], 'syn-string');
      cursor = leading[0].length;
    }
    let last = cursor;
    while (last < code.length) {
      const eqAt = code.indexOf('=', last);
      if (eqAt < 0) break;
      let keyEnd = eqAt;
      while (keyEnd > last && /\s/.test(code[keyEnd - 1])) keyEnd -= 1;
      let keyStart = keyEnd;
      while (keyStart > last && isIdentChar(code[keyStart - 1])) keyStart -= 1;
      if (keyStart === keyEnd || !isIdentStart(code[keyStart])) {
        appendCodeToken(parent, code.slice(last, eqAt + 1));
        last = eqAt + 1;
        continue;
      }
      let valueStart = eqAt + 1;
      while (valueStart < code.length && /\s/.test(code[valueStart])) valueStart += 1;
      appendCodeToken(parent, code.slice(last, keyStart));
      appendCodeToken(parent, code.slice(keyStart, valueStart), 'syn-rule');
      let valueEnd = valueStart;
      const quote = code[valueEnd];
      if (quote === '"' || quote === "'" || quote === '`') {
        valueEnd += 1;
        while (valueEnd < code.length) {
          if (code[valueEnd] === '\\') { valueEnd += 2; continue; }
          if (code[valueEnd] === quote) { valueEnd += 1; break; }
          valueEnd += 1;
        }
      } else {
        while (valueEnd < code.length && code[valueEnd] !== ',' && !/\s/.test(code[valueEnd])) valueEnd += 1;
      }
      const value = code.slice(valueStart, valueEnd);
      const className = /^["'`]/.test(value) ? 'syn-string'
        : /^\^?(?:https?\??|wss?\??):(?:\\?\/){2}/.test(value) ? 'syn-string'
          : /^%[A-Z]+%$/.test(value) ? 'syn-keyword'
            : /^-?\d/.test(value) ? 'syn-number' : 'syn-value';
      appendCodeToken(parent, value, className);
      last = valueEnd;
    }
    appendCodeToken(parent, code.slice(last));
    appendCodeToken(parent, comment, 'syn-comment');
  }

  function highlightRuleLine(parent, line) {
    const commentAt = line.search(/\s+#/);
    const code = commentAt < 0 ? line : line.slice(0, commentAt);
    const comment = commentAt < 0 ? '' : line.slice(commentAt);
    const indentAt = code.search(/\S/);
    if (indentAt < 0) {
      appendCodeToken(parent, code);
      appendCodeToken(parent, comment, 'syn-comment');
      return;
    }
    appendCodeToken(parent, code.slice(0, indentAt));
    const content = code.slice(indentAt);
    const assignment = content.match(/^([A-Za-z][\w -]*)(\s*=\s*)(.*)$/);
    if (assignment) {
      appendCodeToken(parent, assignment[1], 'syn-rule');
      appendCodeToken(parent, assignment[2]);
      appendCodeToken(parent, assignment[3], 'syn-value');
    } else if (content.includes(',')) {
      const parts = content.split(',');
      const rule = parts[0].trim();
      appendCodeToken(parent, rule, /^[A-Z][A-Z0-9-]*$/.test(rule) ? 'syn-rule' : 'syn-keyword');
      appendCodeToken(parent, parts[0].slice(rule.length));
      parts.slice(1).forEach((part, index) => {
        appendCodeToken(parent, ',');
        const value = part.trim();
        const leading = part.slice(0, part.length - part.trimStart().length);
        const trailing = part.slice(part.trimEnd().length);
        appendCodeToken(parent, leading);
        const className = index === 0 ? 'syn-value' : index === 1 ? 'syn-policy' : 'syn-modifier';
        appendCodeToken(parent, value, className);
        appendCodeToken(parent, trailing);
      });
    } else {
      appendCodeToken(parent, content, /^(?:AND|OR|NOT|%APPEND%)$/.test(content.trim()) ? 'syn-keyword' : '');
    }
    appendCodeToken(parent, comment, 'syn-comment');
  }

  function clearElement(el) {
    if (!el) return;
    if (typeof el.replaceChildren === 'function') el.replaceChildren();
    else el.innerHTML = '';
  }

  let configDialogActiveSection = '';

  function clearConfigDialogDom() {
    configDialogConfigText = '';
    configDialogModuleKey = '';
    configDialogEpoch = -1;
    configDialogActiveSection = '';
    configDialogSub.textContent = '';
    clearElement(configDialogContent);
    const tocBar = document.getElementById('config-toc');
    if (tocBar) { clearElement(tocBar); tocBar.hidden = true; }
    configDialogBody.scrollTop = 0;
  }

  // 关闭配置弹层并清掉可能残留的受保护配置文本。
  function dismissConfigDialog() {
    if (configDialog.open) {
      try { configDialog.close(); } catch (_) { /* 忽略 */ }
    }
    configDialogReturnFocusReset();
    clearConfigDialogDom();
  }

  function configDialogReturnFocusReset() {
    configReturnFocus = null;
  }

  const MAX_HIGHLIGHT_CHARS = 100000;
  const MAX_HIGHLIGHT_LINES = 2000;
  const MAX_HIGHLIGHT_LINE_CHARS = 2000;

  function renderConfigCodeInto(targetEl, configText, emptyText = '暂无配置') {
    clearElement(targetEl);
    if (!configText) {
      targetEl.textContent = emptyText;
      return;
    }
    const lines = configText.length <= MAX_HIGHLIGHT_CHARS ? configText.split('\n') : null;
    if (!lines || lines.length > MAX_HIGHLIGHT_LINES || lines.some((l) => l.length > MAX_HIGHLIGHT_LINE_CHARS)) {
      targetEl.textContent = configText;
      return;
    }
    const code = document.createElement('code');
    let section = '';
    lines.forEach((line, index) => {
      if (index) code.appendChild(document.createTextNode('\n'));
      const row = document.createElement('span');
      row.className = 'config-code-line';
      const trimmed = line.trim();
      if (trimmed.startsWith('#') && !trimmed.startsWith('#!')) {
        appendCodeToken(row, line, 'syn-comment');
      } else if (trimmed.startsWith('#!')) {
        const indentAt = line.length - trimmed.length;
        const directive = line.slice(indentAt);
        const equalsAt = directive.indexOf('=');
        appendCodeToken(row, line.slice(0, indentAt));
        if (equalsAt < 0) {
          appendCodeToken(row, directive, 'syn-directive');
        } else {
          const key = directive.slice(0, equalsAt + 1);
          const value = directive.slice(equalsAt + 1);
          appendCodeToken(row, key, 'syn-directive');
          appendCodeToken(row, value, /^https?:\/\//.test(value) ? 'syn-string' : 'syn-value');
        }
      } else if (/^\[[^\]]+\]$/.test(trimmed)) {
        section = trimmed.slice(1, -1).toLowerCase();
        row.setAttribute('data-config-section', trimmed.slice(1, -1).trim());
        appendCodeToken(row, line, 'syn-section');
      } else if (['script', 'map local', 'header rewrite', 'body rewrite', 'url rewrite'].includes(section)) {
        highlightDeclarationLine(row, line);
      } else {
        highlightRuleLine(row, line);
      }
      code.appendChild(row);
    });
    targetEl.appendChild(code);
  }

  function renderConfigCode(configText) {
    renderConfigCodeInto(configDialogContent, configText, '暂无配置');
  }

  let configDialogConfigText = '';
  let configDialogModuleKey = '';
  let configDialogEpoch = -1;

  function renderConfigDialog(module, d) {
    const configText = typeof d?.config === 'string' ? d.config : '';
    const meta = resolveModule(module);
    const lineCount = configText ? configText.split('\n').length : 0;
    const rawFile = String(meta?.slug || meta?.name || module || 'module').trim().replace(/[\\/:*?"<>|\s]+/g, '-');
    const fileLabel = rawFile.endsWith('.sgmodule') ? rawFile : `${rawFile}.sgmodule`;
    configDialogSub.textContent = `${meta?.name || module} · ${lineCount} 行`;
    renderConfigCode(configText);
    // 复制配置只在本次实时校验并已展示的配置上开放，不读取离线缓存。
    const allowed = Boolean(configText && !sessionExpired && whitelisted && verifiedUid &&
      detailData && detailData.config === configText);
    configDialogConfigText = allowed ? configText : '';
    configDialogModuleKey = allowed ? String(module) : '';
    configDialogEpoch = allowed ? ownerEpoch : -1;
    function extractConfigSectionText(configText, sectionName) {
      if (!configText || !sectionName) return '';
      const targetKey = sectionName.trim().toLowerCase();
      const lines = configText.split('\n');
      const out = [];
      let capturing = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (/^\[[^\]]+\]$/.test(trimmed)) {
          const name = trimmed.slice(1, -1).trim().toLowerCase();
          if (capturing) break;
          if (name === targetKey) {
            capturing = true;
            out.push(line);
          }
          continue;
        }
        if (capturing) out.push(line);
      }
      return out.join('\n').trim();
    }

    async function copyActiveConfigSection() {
      if (!configDialog.open || sessionExpired || !whitelisted || !verifiedUid) return;
      if (!configDialogActiveSection || !configDialogConfigText ||
          configDialogModuleKey !== detailModule || configDialogEpoch !== ownerEpoch) return;
      if (!detailData || detailData.config !== configDialogConfigText) return;
      const chunk = extractConfigSectionText(configDialogConfigText, configDialogActiveSection);
      if (!chunk) return;
      haptic('light');
      const btn = document.getElementById('config-copy-section');
      if (await execCopy(chunk)) {
        if (btn) btn.textContent = `已复制 [${configDialogActiveSection}]`;
        toast(`已复制 [${configDialogActiveSection}] 分段`);
        setTimeout(() => {
          if (btn?.isConnected && configDialog.open && configDialogActiveSection) {
            btn.textContent = `复制 [${configDialogActiveSection}]`;
          }
        }, 1800);
      } else {
        toast('复制失败，请长按配置文本手动复制');
      }
    }

    let copyBar = document.getElementById('config-copy-bar');
    if (!copyBar) {
      copyBar = document.createElement('div');
      copyBar.id = 'config-copy-bar';
      copyBar.className = 'config-copy-bar';
      copyBar.innerHTML = `<div class="config-copy-meta"><span class="config-copy-file" id="config-copy-file"></span><span class="config-copy-lines" id="config-copy-lines"></span></div><div class="config-copy-actions"><button class="config-toc-copy-btn" id="config-copy-section" type="button" hidden>复制当前段</button><button class="btn btn-sm btn-outline-primary config-copy-btn" id="config-copy" type="button">${svgIcon('copy', 'tabler-icon-sm')}<span class="config-copy-label">复制配置</span></button></div>`;
      copyBar.querySelector('#config-copy-section')?.addEventListener('click', copyActiveConfigSection);
      if (configDialogContent?.parentNode === configDialogBody) {
        configDialogBody.insertBefore(copyBar, configDialogContent);
      } else {
        configDialogBody.appendChild(copyBar);
      }
    }
    const copySectionBtn = document.getElementById('config-copy-section');
    if (copySectionBtn) { copySectionBtn.hidden = true; copySectionBtn.disabled = !allowed; }
    configDialogActiveSection = '';
    const copyFileEl = document.getElementById('config-copy-file');
    const copyLinesEl = document.getElementById('config-copy-lines');
    if (copyFileEl) copyFileEl.textContent = fileLabel;
    if (copyLinesEl) copyLinesEl.textContent = `${lineCount} 行`;
    const copyBtn = document.getElementById('config-copy');
    if (copyBtn) copyBtn.disabled = !allowed;
    const copyLabel = copyBtn?.querySelector('.config-copy-label');
    if (copyLabel) copyLabel.textContent = '复制配置';
    // 顶部区块快速跳转胶囊（Mini TOC）：仅在识别出 2 个以上 [Section] 时展示。
    let tocBar = document.getElementById('config-toc');
    if (!tocBar) {
      tocBar = document.createElement('div');
      tocBar.id = 'config-toc';
      tocBar.className = 'config-toc';
      tocBar.setAttribute('role', 'navigation');
      tocBar.setAttribute('aria-label', '配置区块跳转');
      tocBar.addEventListener('click', (ev) => {
        const pill = ev.target?.closest?.('[data-jump-sec]');
        if (!pill) return;
        const secName = String(pill.dataset.jumpSec || '').trim();
        const secKey = secName.toLowerCase();
        const target = Array.from(configDialogContent?.querySelectorAll('[data-config-section]') || [])
          .find((el) => String(el.getAttribute('data-config-section') || '').toLowerCase() === secKey);
        if (target) {
          haptic('selection');
          configDialogActiveSection = secName;
          for (const el of tocBar.querySelectorAll('.config-toc-pill')) {
            el.classList.toggle('is-active', el === pill);
          }
          const secBtn = document.getElementById('config-copy-section');
          if (secBtn && configDialogConfigText) {
            secBtn.textContent = `复制 [${secName}]`;
            secBtn.hidden = false;
          }
          target.scrollIntoView({ behavior: reduceMotion?.matches ? 'auto' : 'smooth', block: 'start' });
        }
      });
      if (configDialogContent?.parentNode === configDialogBody) {
        configDialogBody.insertBefore(tocBar, configDialogContent);
      } else {
        configDialogBody.appendChild(tocBar);
      }
    }
    const seenSec = new Set();
    const uniqueSecs = [];
    for (const el of configDialogContent?.querySelectorAll('[data-config-section]') || []) {
      const name = String(el.getAttribute('data-config-section') || '').trim();
      const key = name.toLowerCase();
      if (!name || seenSec.has(key)) continue;
      seenSec.add(key);
      uniqueSecs.push(name);
    }
    clearElement(tocBar);
    if (uniqueSecs.length >= 2) {
      for (const s of uniqueSecs) {
        const btn = document.createElement('button');
        btn.className = 'config-toc-pill';
        btn.type = 'button';
        btn.dataset.jumpSec = s;
        btn.textContent = `[${s}]`;
        tocBar.appendChild(btn);
      }
      tocBar.hidden = false;
    } else {
      tocBar.hidden = true;
    }
    configDialogBody.scrollTop = 0;
  }

  async function copyOwnConfig() {
    const button = document.getElementById('config-copy');
    const label = button?.querySelector('.config-copy-label');
    if (!configDialog.open || sessionExpired || !whitelisted || !verifiedUid) return;
    const configText = configDialogConfigText;
    if (!configText || configDialogModuleKey !== detailModule || configDialogEpoch !== ownerEpoch) return;
    if (!detailData || detailData.config !== configText) return;
    // 校验弹窗里真实展示的文本，避免复制到与当前权限不一致的内容。
    const displayed = configDialogContent?.textContent || '';
    if (displayed !== configText) return;
    haptic('light');
    if (await execCopy(configText)) {
      if (label) label.textContent = '已复制';
      toast('已复制当前配置');
      setTimeout(() => {
        if (button?.isConnected && configDialog.open && label) label.textContent = '复制配置';
      }, 1800);
      return;
    }
    toast('复制失败，请长按配置文本手动复制');
  }

  async function openConfigDialog(trigger) {
    if (!whitelisted || !hasVerifiedIdentity() || !verifiedUid || !detailModule || !detailData?.config || configDialog.open || sessionExpired) return;
    const module = detailModule;
    const snapshot = takeIdentity();
    const request = detailRequest;
    if (trigger) trigger.disabled = true;
    try {
      const fresh = await fetchDetail(module, snapshot, 'view');
      if (!identityStillValid(snapshot, true) || request !== detailRequest || !modal.open ||
          configDialog.open || detailModule !== module) return;
      cacheSet(detailCacheKey(module), snapshot.epoch, fresh);
      if (!fresh.config) {
        renderDetailData(module, fresh, false);
        toast('当前会员权限不可用');
        return;
      }
      const { shareURL: _discard, ...withoutLink } = fresh;
      detailData = withoutLink;
      haptic('light');
      configReturnFocus = trigger || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      renderConfigDialog(module, fresh);
      configDialog.showModal();
      configDialog.focus({ preventScroll: true });
    } catch {
      if (identityStillValid(snapshot, true) && request === detailRequest && !sessionExpired) toast('暂时无法验证权限，请稍后再试');
    } finally {
      if (trigger?.isConnected) trigger.disabled = false;
    }
  }

  configDialog.addEventListener('close', () => {
    const skipFocus = overlayFocusSkip.delete('config');
    clearConfigDialogDom();
    const target = configReturnFocus;
    configReturnFocus = null;
    if (!skipFocus && target?.isConnected) target.focus({ preventScroll: true });
  });
  configDialogBody.addEventListener('click', (e) => {
    if (e.target.closest('#config-copy')) copyOwnConfig();
  });
  configDialog.addEventListener('click', (e) => { if (e.target === configDialog) configDialog.close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !configDialog.open) return;
    e.preventDefault();
    configDialog.close();
  }, true);
  document.getElementById('config-close').addEventListener('click', () => configDialog.close());

  // HTML inert：弹层打开时让背景内容不可聚焦/不可交互（原生 dialog 已自带，这里显式声明便于审计）
  const backdropRegions = ['.hero', '#discover', '#explore', '#tabs', '#category-scroll', '#list-summary', '#modules', '#external', '#surge', '#profile', '#dock'];
  const setBackdropInert = (on) => {
    for (const sel of backdropRegions) {
      const el = document.querySelector(sel);
      if (el) el.inert = on;
    }
  };

  // 任何关闭路径（close() / Esc / 原生 cancel）都在这里统一收尾
  modal.addEventListener('close', () => {
    const skipFocus = overlayFocusSkip.delete('modal');
    invalidateLinkCopy();
    detailRequest++;
    if (configDialog.open) {
      configReturnFocus = null;
      configDialog.close();
    }
    clearConfigDialogDom();
    permReturnModule = null;
    setBackdropInert(extDetailEl.open);
    const closingModuleId = detailModule;
    detailModule = null;
    detailData = null;
    syncTgBack();
    if (supports('7.7')) { try { tg.enableVerticalSwipes(); } catch { /* 忽略 */ } }
    syncButtons();
    if (pendingGroupingRender) {
      pendingGroupingRender = false;
      if (view === 'lib') renderList();
      else if (view === 'external') renderExternal();
    }
    const target = modalReturnFocus;
    modalReturnFocus = null;
    if (skipFocus) {
      /* 由显式跳转关闭时不再回填焦点，避免抢走新视图焦点 */
    } else if (target?.isConnected && !modal.contains(target)) target.focus({ preventScroll: true });
    else if (closingModuleId) {
      const fallback = [...document.querySelectorAll('[data-detail-id], [data-self-detail-id]')]
        .find((el) => (el.getAttribute('data-detail-id') || el.getAttribute('data-self-detail-id')) === closingModuleId);
      if (fallback && !modal.contains(fallback)) fallback.focus({ preventScroll: true });
    }
  });
  // 点击 ::backdrop（dialog 自身的空白区）关闭
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  // 详情头部：长按复制「模块名 + 版本」，不依赖异步剪贴板 API。
  const modalHead = document.querySelector('#modal .modal-head');
  let metaPressTimer = null;
  let metaPressStart = null;
  let metaPressFired = false;
  const cancelMetaPress = () => {
    clearTimeout(metaPressTimer);
    metaPressTimer = null;
    metaPressStart = null;
  };
  const copyDetailIdentity = async () => {
    const version = (modalSub.textContent.match(/v\d+(?:\.\d+)*/) || [''])[0];
    const text = [modalTitle.textContent, version].filter(Boolean).join(' ');
    if (!text) return;
    if (await execCopy(text)) {
      haptic('notify');
      toast('已复制模块名与版本');
    } else {
      toast('复制失败，请长按选中文本');
    }
  };
  if (modalHead) modalHead.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('button')) return;
    metaPressFired = false;
    metaPressStart = { x: e.clientX, y: e.clientY };
    clearTimeout(metaPressTimer);
    metaPressTimer = setTimeout(() => { metaPressFired = true; haptic('light'); }, 550);
  });
  if (modalHead) modalHead.addEventListener('pointermove', (e) => {
    if (!metaPressStart) return;
    if (Math.hypot(e.clientX - metaPressStart.x, e.clientY - metaPressStart.y) > 10) cancelMetaPress();
  });
  if (modalHead) modalHead.addEventListener('pointerup', () => {
    if (!metaPressStart) return;
    const fired = metaPressFired;
    cancelMetaPress();
    if (fired) copyDetailIdentity();
  });
  if (modalHead) modalHead.addEventListener('pointercancel', cancelMetaPress);

  // ---- 潮汐四时色彩与 TG 全屏 / 安全区 / 陀螺仪 ----
  function applyTimeOfDay() {
    const h = new Date().getHours();
    const tod = h >= 5 && h < 10 ? 'dawn' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'sunset' : 'night';
    document.documentElement.dataset.tod = tod;
  }
  applyTimeOfDay();

  function syncTgSafeArea() {
    if (!inTelegram || !supports('8.0')) return;
    try {
      const ca = tg.contentSafeAreaInset || {};
      const sa = tg.safeAreaInset || {};
      const root = document.documentElement;
      const setOrRemove = (name, val) => {
        const px = Math.max(0, Number(val) || 0);
        if (px > 0) root.style.setProperty(name, `${px}px`);
        else root.style.removeProperty(name);
      };
      setOrRemove('--tg-safe-area-inset-top', sa.top);
      setOrRemove('--tg-content-safe-area-inset-top', ca.top);
      setOrRemove('--tg-safe-area-inset-bottom', sa.bottom);
      setOrRemove('--tg-content-safe-area-inset-bottom', ca.bottom);
      root.dataset.fullscreen = tg.isFullscreen ? '1' : '0';
    } catch (_) { /* 旧客户端忽略 */ }
  }

  let gyroRunning = false;
  function syncGyroscope() {
    if (!inTelegram || !supports('8.0') || !tg.Gyroscope) return;
    const shouldRun = view === 'home' && !document.hidden && !reduceMotion?.matches;
    try {
      if (shouldRun && !gyroRunning && typeof tg.Gyroscope.start === 'function') {
        tg.Gyroscope.start({ refresh_rate: 100 });
        gyroRunning = true;
      } else if (!shouldRun && gyroRunning && typeof tg.Gyroscope.stop === 'function') {
        tg.Gyroscope.stop();
        gyroRunning = false;
        document.documentElement.style.setProperty('--gyro-x', '0px');
        document.documentElement.style.setProperty('--gyro-y', '0px');
      }
    } catch (_) { /* 传感器不可用或被拒，静默回退 */ }
  }

  // ---- Telegram 事件与初始化 ----
  if (inTelegram) {
    document.documentElement.dataset.tg = '1';
    tg.ready();
    tg.expand();
    if (supports('8.0') && ['ios', 'android'].includes(String(tg.platform || '').toLowerCase()) && typeof tg.requestFullscreen === 'function') {
      try { tg.requestFullscreen(); } catch (_) { /* 非移动端或拒绝时保持 expand */ }
    }
    syncTgSafeArea();
    syncNativeColors();
    try {
      tg.onEvent('themeChanged', () => { applyTheme(); syncNativeColors(); syncButtons(); });
    } catch (_) { /* 忽略 */ }
    if (supports('6.1')) {
      tg.BackButton.onClick(() => {
        if (extFilterEl.open) { closeExtFilter(); return; }
        if (extDetailEl.open) { closeExtDetail(); return; }
        if (configDialog.open) { configDialog.close(); return; }
        if (modal.open) { closeModal(); return; }
        const api = window.__tideExplore;
        if (view === 'explore' && api && typeof api.handleBack === 'function' && api.handleBack()) {
          syncTgBack();
          return;
        }
        if (view !== 'home' && view !== 'me') {
          switchView('home');
          return;
        }
        syncTgBack();
      });
    }
    if (supports('7.10')) {
      tg.SecondaryButton.onClick(() => {
        haptic('light');
        if (links.channel) openExternal(links.channel);
      });
    }
    if (supports('8.0')) {
      // 回到前台：恢复安装按钮、刷新主题色与四时色彩，按需恢复陀螺仪。
      tg.onEvent('activated', () => {
        try { tg.MainButton.hideProgress(); } catch (_) { /* 忽略 */ }
        applyTheme();
        applyTimeOfDay();
        syncTgSafeArea();
        syncNativeColors();
        syncGyroscope();
        void loadIdentity();
      });
      try {
        tg.onEvent('fullscreenChanged', syncTgSafeArea);
        tg.onEvent('contentSafeAreaChanged', syncTgSafeArea);
        tg.onEvent('safeAreaChanged', syncTgSafeArea);
        tg.onEvent('homeScreenAdded', () => {
          const title = document.getElementById('home-screen-title');
          const sub = document.getElementById('home-screen-sub');
          if (title) title.textContent = '已添加到主屏幕';
          if (sub) sub.textContent = '可从设备桌面直接打开 KolaFlow';
        });
        tg.onEvent('gyroscopeChanged', () => {
          if (view !== 'home' || document.hidden || reduceMotion?.matches) return;
          const x = Math.max(-6, Math.min(6, (Number(tg.Gyroscope?.y) || 0) * 1.4));
          const y = Math.max(-5, Math.min(5, (Number(tg.Gyroscope?.x) || 0) * 1.1));
          document.documentElement.style.setProperty('--gyro-x', `${x.toFixed(2)}px`);
          document.documentElement.style.setProperty('--gyro-y', `${y.toFixed(2)}px`);
        });
      } catch (_) { /* 忽略 */ }
      document.addEventListener('visibilitychange', syncGyroscope);
      window.addEventListener('pagehide', syncGyroscope);
      if (reduceMotion && typeof reduceMotion.addEventListener === 'function') {
        reduceMotion.addEventListener('change', syncGyroscope);
      }
      syncGyroscope();
      // prepared message 过期：清缓存重取，提示再点一次；用户取消（USER_DECLINED）静默。
      tg.onEvent('shareMessageFailed', (ev) => {
        if (!ev || ev.error !== 'MESSAGE_EXPIRED') return;
        if (detailModule) {
          preparedShares.delete('module:' + detailModule);
          prefetchShare(resolveModule(detailModule));
          toast('分享已过期，已刷新，请再点一次');
          return;
        }
        for (const key of surgeShareKeys) preparedShares.delete('surge:' + key);
        if (surgeShareKeys.size) toast('分享已过期，请再点一次');
      });
    }
  } else if (mq && typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', applyTheme);
  }
  applyTheme();

  // ---- 列表交互 ----
  function selectCategory(next) {
    // 兼容旧偏好 / URL / 首页入口里的「收藏」分类：归到状态筛选，不改变分类条件。
    if (next === '收藏') {
      const categoryChanged = current !== '全部';
      current = '全部';
      if (categoryChanged) syncCategoryURL('全部');
      statusFilter = 'favs';
      syncStatusURL('favs');
      haptic('selection');
      prefs.set('tab', '全部');
      renderTabs();
      renderList();
      return;
    }
    if (next === current) return;
    current = next;
    syncCategoryURL(next);
    haptic('selection');
    prefs.set('tab', next);
    renderTabs();
    renderList();
  }

  categorySelectEl.addEventListener('change', () => selectCategory(categorySelectEl.value));
  if (categoryChipsEl) categoryChipsEl.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-category]');
    if (chip) selectCategory(chip.getAttribute('data-category'));
  });
  if (listSortEl) listSortEl.addEventListener('click', () => {
    listSort = listSort === 'recent' ? 'category' : 'recent';
    const url = new URL(location.href);
    if (listSort === 'recent') url.searchParams.set('sort', 'recent');
    else url.searchParams.delete('sort');
    history.replaceState(history.state, '', url);
    haptic('selection');
    renderList();
  });
  if (statusFiltersEl) statusFiltersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status-filter]');
    if (btn) selectStatus(btn.getAttribute('data-status-filter'));
  });
  if (quickFiltersEl) quickFiltersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick-filter]');
    if (!btn) return;
    const next = btn.getAttribute('data-quick-filter');
    if (!['all', 'mitm', 'script', 'params'].includes(next)) return;
    quickFilter = next;
    const url = new URL(location.href);
    if (next === 'all') url.searchParams.delete('filter');
    else url.searchParams.set('filter', next);
    history.replaceState(history.state, '', url);
    haptic('selection');
    renderList();
  });
  if (libSearchEl) libSearchEl.addEventListener('input', () => {
    searchQuery = libSearchEl.value;
    renderList();
    const url = new URL(location.href);
    if (view === 'lib') url.searchParams.set('view', 'lib');
    if (searchQuery.trim()) url.searchParams.set('q', searchQuery);
    else url.searchParams.delete('q');
    history.replaceState({ view }, '', url);
  });
  favFilterEl.addEventListener('click', () => {
    selectStatus(statusFilter === 'favs' ? 'all' : 'favs');
  });
  permissionFilterEl.addEventListener('click', () => {
    haptic('light');
    if (whitelisted) switchView('me');
    else openPermModal();
  });

  function installFromButton(button) {
    if (!whitelisted || sessionExpired || !inTelegram || !installBase || button.disabled) return;
    const url = installUrl(button.getAttribute('data-install'));
    const opened = openExternal(url);
    if (!opened) {
      button.disabled = !whitelisted;
      button.classList.remove('busy');
      button.textContent = '导入 Surge';
      haptic('error');
      toast('未能打开 Surge 中转页，请使用复制链接手动导入');
      const container = button.closest('.card, .detail-actions, #modal') || button.parentNode;
      const copyBtn = container && typeof container.querySelector === 'function' ? container.querySelector('[data-copy]') : null;
      if (copyBtn && !copyBtn.disabled && typeof copyBtn.focus === 'function') copyBtn.focus({ preventScroll: true });
      return;
    }
    haptic('medium');
    button.disabled = true;
    button.classList.add('busy');
    button.textContent = '正在打开…';
    setTimeout(() => {
      button.disabled = false;
      button.classList.remove('busy');
      button.disabled = !whitelisted;
      button.textContent = '导入 Surge';
    }, 1800);
  }

  function copyFromButton(button) {
    if (!button.disabled) copyModuleLink('own', button.getAttribute('data-copy'), button);
  }

  // 一键安装两跳：tg.openLink 开外部浏览器中间页（必须同步在点击手势内调用）。
  // 真机实测：锚点点击会把小程序自身 WebView 导航走，且其中 surge:// 被静默吞掉；
  // iOS 没有可达的内置浏览器路线，外部浏览器是唯一可靠出口。
  listEl.addEventListener('click', (e) => {
    if (Date.now() < suppressCardClickUntil) return;
    const appIcon = e.target.closest('[data-openurl]');
    if (appIcon) {
      haptic('light');
      openExternal(appIcon.getAttribute('data-openurl'));
      return;
    }
    const fav = e.target.closest('[data-fav]');
    if (fav) {
      if (!hasVerifiedIdentity()) { haptic('error'); toast('验证身份后可使用收藏'); return; }
      const target = fav.getAttribute('data-fav');
      const m = resolveModule(target);
      if (!m) return;
      const key = readKey(m);
      const on = !favs.has(key);
      if (on) favs.add(key); else favs.delete(key);
      haptic('selection');
      prefs.set('favs', JSON.stringify([...favs]));
      renderHome();
      // 原地更新星标，避免整表重渲染重放入场动画。
      fav.classList.toggle('on', on);
      fav.setAttribute('aria-pressed', String(on));
      fav.setAttribute('aria-label', `${on ? '取消收藏' : '收藏'} ${m.name}`);
      if (statusFilter === 'favs') renderList();
      else renderStatusFilters(libraryBaseItems());
      return;
    }
    const install = e.target.closest('[data-install]');
    if (install) {
      installFromButton(install);
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      copyFromButton(copy);
      return;
    }
    if (e.target.closest('[data-empty-all]')) {
      resetLibraryFilters();
      return;
    }
    const detail = e.target.closest('[data-detail]');
    if (detail) {
      openDetail(detail.getAttribute('data-detail'));
    }
  });

  // 列表长按：同一次手势内起 550ms 计时，松手时触发分享；位移超过 10px 视为滚动。
  let cardPressTimer = null;
  let cardPressStart = null;
  let cardPressFired = false;
  const cancelCardPress = () => {
    clearTimeout(cardPressTimer);
    cardPressTimer = null;
    cardPressStart = null;
  };
  listEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const hit = e.target.closest('.module-hit[data-detail]');
    if (!hit) return;
    cardPressFired = false;
    cardPressStart = { x: e.clientX, y: e.clientY, target: hit.getAttribute('data-detail') };
    clearTimeout(cardPressTimer);
    cardPressTimer = setTimeout(() => {
      cardPressFired = true;
      haptic('light');
    }, 550);
  });
  listEl.addEventListener('pointermove', (e) => {
    if (!cardPressStart) return;
    if (Math.hypot(e.clientX - cardPressStart.x, e.clientY - cardPressStart.y) > 10) cancelCardPress();
  });
  listEl.addEventListener('pointerup', () => {
    if (!cardPressStart) return;
    const target = cardPressStart.target;
    const fired = cardPressFired;
    cancelCardPress();
    if (!fired) return;
    suppressCardClickUntil = Date.now() + 700;
    shareModuleCard(target);
  });
  listEl.addEventListener('pointercancel', cancelCardPress);
  listEl.addEventListener('pointerleave', cancelCardPress);

  // ---- 分享卡片：详情打开时预取 prepared message，点击时同步 shareMessage 保手势 ----
  // （pitfalls #52 同源：await 之后再调原生方法会失去点击手势窗口）
  function preparedShareGet(key) {
    if (!hasVerifiedIdentity()) return null;
    const o = verifiedUid ? preparedShares.get(key) : null;
    return o?.id && o.exp - 60 > Date.now() / 1000 ? o : null;
  }
  const shareCacheGet = (key) => preparedShareGet('module:' + key);

  // 预取可能早于详情 DOM 挂载；渲染完成或回包后都按当前缓存同步按钮与状态。
  function syncShareUi(moduleKey = detailModule) {
    if (!moduleKey || detailModule !== moduleKey) return;
    const status = document.getElementById('share-status');
    const btn = document.getElementById('share-btn');
    if (shareUnavailable.has(moduleKey)) {
      if (btn) { btn.disabled = true; btn.title = '当前会话暂不支持分享'; }
      if (status) { status.textContent = '当前会话不支持分享'; status.dataset.ready = 'false'; }
      return;
    }
    const cached = shareCacheGet(moduleKey);
    if (cached) {
      if (btn) { btn.disabled = false; btn.title = '分享模块概览卡片到 Telegram 聊天'; }
      if (status) { status.textContent = '分享卡片已就绪'; status.dataset.ready = 'true'; }
    } else if (status && status.dataset.ready === 'true') {
      status.textContent = '正在准备分享…';
      status.dataset.ready = 'false';
    }
  }

  async function prefetchShare(m) {
    const cacheKey = readKey(m);
    if (!hasVerifiedIdentity() || !inTelegram || !supports('8.0') || !m || !m.slug || !cacheKey || shareUnavailable.has(cacheKey)) return;
    const snapshot = takeIdentity();
    const status = document.getElementById('share-status');
    if (status && detailModule === cacheKey) {
      status.textContent = '正在准备分享…';
      status.dataset.ready = 'false';
    }
    // 不因本地缓存跳过校验：同一 WebView 里 TG 会话的缓存会被密码会话命中，
    // 必须每次向 Worker 确认会话类型（403 = 密码会话，不可分享）。
    try {
      const resp = await fetch(
        `${apiBase}/share-message/${encodeURIComponent(m.name)}?slug=${encodeURIComponent(m.slug)}`,
        { credentials: 'same-origin' },
      );
      if (!identityStillValid(snapshot) || isAuthExpiredStatus(resp.status)) return;
      if (resp.status === 403) {
        shareUnavailable.add(cacheKey);
        preparedShares.delete('module:' + cacheKey);
        syncShareUi(cacheKey);
        return;
      }
      if (!resp.ok) return;
      const d = await resp.json();
      if (!identityStillValid(snapshot)) return;
      if (d.id) {
        preparedShares.set('module:' + cacheKey, { id: d.id, exp: d.expirationDate || Math.floor(Date.now() / 1000) + 3600 });
        syncShareUi(cacheKey);
      }
    } catch (_) {
      /* 预取失败不阻断详情，点击时再试 */
      if (identityStillValid(snapshot) && detailModule === cacheKey && !shareCacheGet(cacheKey)) {
        const now = document.getElementById('share-status');
        if (now) now.textContent = '点击分享时重试';
      }
    }
  }

  // ---- 权限引导（#299）：非会员常驻非阻塞横幅 + 引导弹层 ----
  function syncPermBanner() {
    document.getElementById('perm-banner').hidden = !(view === 'lib' && inTelegram && !whitelisted);
    document.getElementById('perm-banner-message').textContent = permissionMessage();
    const btn = document.getElementById('perm-banner-btn');
    btn.textContent = identityState === 'nonmember' ? '去设置' : '查看状态';
    for (const action of document.querySelectorAll('[data-ext-install-id], [data-ext-copy-id]')) action.disabled = !hasVerifiedIdentity();
  }

  function permRows() {
    const m = member || { group: false, channel: false, bot: false };
    const row = (key, label) => `
      <div class="perm-row">
        <span class="perm-status${m[key] ? ' ok' : ''}">${m[key] ? '✓' : '○'}</span>
        <span class="perm-label">${label}</span>
        ${m[key]
          ? `<button class="btn btn-sm btn-outline-primary perm-join" data-open="${key}" type="button">打开</button>`
          : `<button class="btn btn-sm btn-outline-primary perm-join" data-join="${key}" type="button">加入</button>`}
      </div>`;
    return row('group', '加入讨论群') + row('channel', '关注发布频道') + row('bot', '启动 bot（私聊发 /start）');
  }

  function renderPermissionModal() {
    modalTitle.textContent = identityState === 'nonmember' ? '解锁导入权限' : '会员权限';
    modalSub.textContent = permissionMessage();
    const rows = identityState === 'nonmember' ? permRows() : '';
    const busy = identityState === 'checking' || identityState === 'unknown';
    modalBody.innerHTML = `
      <div class="modal-section card">
        ${rows}
        <p class="modal-desc copy-hint">${esc(permissionMessage())}</p>
        <button class="btn btn-primary" id="perm-refresh" type="button"${busy ? ' disabled' : ''}>${busy ? '正在验证…' : '刷新状态'}</button>
      </div>`;
  }
  function openPermModal() {
    haptic('light');
    if (modal.open && detailModule) permReturnModule = detailModule;
    else if (!modal.open) permReturnModule = null;
    detailModule = null;
    detailData = null;
    dismissConfigDialog();
    clearModalIcon();
    renderPermissionModal();
    openModal();
  }

  async function refreshMembership() {
    const returnModule = permReturnModule;
    const next = await loadIdentity(true);
    if (!next || next === 'expired' || sessionExpired) return;
    toast(permissionMessage());
    haptic(next === 'member' ? 'notify' : 'light');
    if (modal.open && modalBody.innerHTML.includes('id="perm-refresh"')) {
      if (next === 'member' && returnModule) {
        permReturnModule = null;
        openDetail(returnModule);
      } else {
        renderPermissionModal();
      }
    }
  }

  async function fetchDetail(module, snapshot = takeIdentity(), purpose = 'view') {
    const meta = resolveModule(module);
    const apiName = meta ? meta.name : module;
    const query = purpose === 'view' ? '?purpose=view' : '';
    const resp = await fetch(`${apiBase}/detail/${encodeURIComponent(apiName)}${query}`, apiFetchOptions());
    if (!identityStillValid(snapshot)) throw new Error('session-changed');
    if (isAuthExpiredStatus(resp.status)) throw new Error('session-expired');
    if (!resp.ok) throw new Error('detail ' + resp.status);
    const body = await resp.json();
    if (!identityStillValid(snapshot)) throw new Error('session-changed');
    return body;
  }

  // 两段式详情（#312）：首响应带 aiPending 时轮询补完整版，最多 3 次；弹层已关或换模块即停。
  async function pollDetail(module, key, epoch, request, snapshot, tries = 0) {
    if (tries >= 3) return;
    await new Promise((r) => setTimeout(r, 2500));
    if (!modal.open || detailModule !== module || !identityStillValid(snapshot) || request !== detailRequest) return;
    try {
      const d2 = await fetchDetail(module, snapshot, 'view');
      if (!identityStillValid(snapshot) || request !== detailRequest) return;
      if (d2.aiPending) {
        pollDetail(module, key, epoch, request, snapshot, tries + 1);
        return;
      }
      cacheSet(key, epoch, d2);
      if (modal.open && detailModule === module) renderDetailData(module, d2, false);
    } catch (_) { /* 忽略，下次打开再取 */ }
  }

  function clearManualCopy() {
    clearTimeout(manualCopyTimer);
    if (manualCopyInput) manualCopyInput.value = '';
    manualCopyInput = null;
  }

  function setCopyLabel(btn, label) {
    if (!btn) return;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    if (btn.classList?.contains('sheet-cta-icon')) {
      const ready = label === '链接已就绪，点击复制';
      btn.classList.toggle('is-ready', ready);
      const tag = btn.querySelector('.sheet-cta-copy-text');
      if (tag) tag.textContent = ready ? '再点复制' : '';
      return;
    }
    const span = btn.querySelector('span');
    if (span) span.textContent = label;
    else btn.textContent = label;
  }

  function invalidateLinkCopy() {
    if (copyJob) {
      clearTimeout(copyJob.timer);
      copyJob.button.disabled = false;
      setCopyLabel(copyJob.button, '复制链接');
      copyJob = null;
    }
    clearManualCopy();
  }

  function showManualCopy(url) {
    clearManualCopy();
    clearModalIcon();
    modalTitle.textContent = '手动复制链接';
    modalSub.textContent = '当前环境不支持自动复制';
    modalBody.innerHTML = `
      <div class="modal-section card">
        <input class="form-control copy-input" id="copy-input" aria-label="复制链接" readonly>
        <button class="btn btn-primary" id="copy-select" type="button">全选链接</button>
        <p class="modal-desc copy-hint">点「全选链接」，再使用系统的复制操作。</p>
      </div>`;
    openModal();
    const input = document.getElementById('copy-input');
    input.value = url;
    manualCopyInput = input;
    manualCopyTimer = setTimeout(clearManualCopy, COPY_TTL);
    document.getElementById('copy-select').addEventListener('click', () => {
      if (manualCopyInput !== input || !input.value) return;
      haptic('light');
      input.focus();
      input.select();
      input.setSelectionRange(0, input.value.length);
    });
  }

  async function execCopy(text) {
    // 优先使用系统剪贴板，保留点击触发时的用户激活。
    try {
      if (typeof navigator.clipboard?.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* 尝试模态框内的兼容复制 */ }
    const previous = document.activeElement;
    const dialogs = document.querySelectorAll('dialog[open]');
    const host = previous?.closest?.('dialog[open]') || dialogs[dialogs.length - 1] || document.body;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    host.appendChild(ta);
    try {
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      return Boolean(document.execCommand('copy'));
    } catch { return false; }
    finally {
      ta.remove();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    }
  }

  function copyAllowed(kind) {
    return !sessionExpired && hasVerifiedIdentity() && (kind !== 'own' || whitelisted);
  }

  async function shareMiniappLink(href) {
    if (!href) { toast('暂未配置小程序入口'); return; }
    const ok = await execCopy(href);
    if (ok) {
      haptic('notify');
      toast('小程序链接已复制，可直接发给好友');
    } else {
      toast('自动复制失败，请重试');
    }
  }

  function copyPrepared(url, onDone, onManual) {
    // 仅在用户的第二次点击中直接调用一次剪贴板；拒绝时改手选，不做异步重试。
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') { onManual(); return; }
      Promise.resolve(navigator.clipboard.writeText(url)).then(onDone, onManual);
    } catch { onManual(); }
  }

  async function prepareLink(job) {
    try {
      let value;
      if (job.kind === 'own') {
        value = (await fetchDetail(job.target, job.snapshot, 'link')).shareURL;
        if (typeof value !== 'string' || !value.startsWith('/content/')) throw new Error('no link');
        value = new URL(value, apiBase);
        if (value.origin !== apiBase) throw new Error('invalid link');
      } else {
        if (!EXT_ID_RE.test(job.target)) throw new Error('invalid id');
        const request = new URL('/ext-copy', apiBase);
        request.searchParams.set('id', job.target);
        const response = await fetch(request.href, apiFetchOptions({ cache: 'no-store' }));
        if (!identityStillValid(job.snapshot) || copyJob !== job) return;
        if (isAuthExpiredStatus(response.status)) return;
        if (!response.ok) throw new Error('no link');
        const raw = (await response.json()).url;
        if (!identityStillValid(job.snapshot)) return;
        if (typeof raw !== 'string' || !raw) throw new Error('invalid link');
        value = new URL(raw);
        if (value.protocol !== 'https:' || value.username || value.password) throw new Error('invalid link');
      }
      if (copyJob !== job) return;
      if (!identityStillValid(job.snapshot) || !copyAllowed(job.kind) || !job.button.isConnected) { invalidateLinkCopy(); return; }
      job.url = value.href;
      job.readyAt = Date.now();
      job.button.disabled = false;
      setCopyLabel(job.button, '链接已就绪，点击复制');
      toast('链接已就绪，请再点一次复制', { strong: true, duration: 3600 });
      job.timer = setTimeout(() => { if (copyJob === job) invalidateLinkCopy(); }, COPY_TTL);
    } catch {
      if (copyJob !== job) return;
      invalidateLinkCopy();
      if (!sessionExpired) toast('暂时无法准备链接，请重试');
    }
  }

  function copyModuleLink(kind, target, button) {
    if (!target || !copyAllowed(kind) || button.disabled) return;
    const ready = copyJob;
    if (ready?.url && ready.kind === kind && ready.target === target && ready.button === button &&
        identityStillValid(ready.snapshot) && Date.now() - ready.readyAt < COPY_TTL) {
      const url = ready.url;
      button.disabled = true;
      const finish = (manual) => {
        if (copyJob !== ready || !copyAllowed(kind)) return;
        invalidateLinkCopy();
        if (manual) showManualCopy(url);
        else { haptic('notify'); toast('链接已复制'); }
      };
      copyPrepared(url, () => finish(false), () => finish(true));
      return;
    }
    invalidateLinkCopy();
    const job = { kind, target, button, epoch: ownerEpoch, snapshot: takeIdentity() };
    copyJob = job;
    button.disabled = true;
    setCopyLabel(button, '正在验证…');
    void prepareLink(job);
  }

  // 分享必须在用户手势内同步调用原生分享；未准备好只触发预取并提示再次主动点击。
  function shareModuleCard(target) {
    if (!inTelegram || !supports('8.0')) {
      toast('当前会话暂不支持分享');
      return;
    }
    const m = resolveModule(target);
    if (!m || !m.slug) return;
    if (!hasVerifiedIdentity()) return;
    const cacheKey = readKey(m);
    const cached = shareCacheGet(cacheKey);
    if (!cached) {
      toast('分享准备中，请稍后重试');
      void prefetchShare(m);
      return;
    }
    haptic('medium');
    try {
      tg.shareMessage(cached.id, (sent) => {
        if (sent) {
          haptic('notify');
          toast('已分享');
        }
      });
    } catch (_) {
      toast('分享失败，可用复制链接');
    }
  }

  function detailFallbackMitm(raw) {
    const value = String(raw || '').trim();
    if (!value) return 'MITM 未知';
    if (value === '需要') return 'MITM 必需';
    if (value === '不需要' || value === '不涉及') return 'MITM 不涉及';
    if (/^可选/.test(value)) return 'MITM 可选' + (value.length > 2 ? `（${value.slice(2)}）` : '');
    if (/^部分/.test(value)) return 'MITM 部分' + (value.length > 2 ? `（${value.slice(2)}）` : '');
    if (/^MITM/i.test(value)) return value;
    return 'MITM ' + value;
  }

  function detailConditionText(meta, facts) {
    const parts = [];
    if (meta?.category) parts.push(String(meta.category));
    const rawMitm = String(meta?.mitm || '').trim();
    const mitm = String(facts?.mitm || '');
    if (/部分/.test(mitm) || /^部分/.test(rawMitm)) parts.push('部分场景需 MITM');
    else if (/可选/.test(mitm) || /^可选/.test(rawMitm)) parts.push('按需配置 MITM');
    else if (/不涉及|不需要/.test(mitm) || rawMitm === '不需要' || rawMitm === '不涉及') parts.push('不涉及 MITM');
    else if (/必需|需要/.test(mitm) || rawMitm === '需要') parts.push('需启用 MITM');
    else parts.push('MITM 条件待核对');
    if (String(meta?.script || '').trim() || /^(?:含|需要)脚本$/.test(String(facts?.script || '').trim())) parts.push('依赖脚本');
    if (String(facts?.params || '').trim() === '可配参数' || (Array.isArray(meta?.abilities) && meta?.abilities.includes('可配参数'))) parts.push('可配参数');
    return parts.length ? `Surge · ${parts.join(' · ')}` : 'Surge 模块';
  }

  function detailRiskMarkup(meta, facts) {
    const rawMitm = typeof meta?.mitm === 'string' ? meta.mitm.trim() : '';
    const rawScript = typeof meta?.script === 'string' ? meta.script.trim() : '';
    const abilities = Array.isArray(meta?.abilities) ? meta.abilities : [];
    const mitm = String(facts?.mitm || detailFallbackMitm(rawMitm));
    const script = String(facts?.script || '');
    const needsMitm = rawMitm === '需要' ||
      (/需要|必需|可选|部分/.test(mitm) && !/不涉及|不需要/.test(mitm)) ||
      /^可选|^部分/.test(rawMitm);
    const hasScript = Boolean(rawScript) || abilities.includes('Script') || /^(?:含|需要)脚本$/.test(script.trim());
    const unknown = /未知|待核对/.test(mitm) || /未知|未声明|待核对/.test(script || '脚本未知');
    let text;
    if (needsMitm || hasScript) {
      const items = [];
      if (needsMitm) items.push('MITM 证书与解密');
      if (hasScript) items.push('脚本执行');
      text = `此模块涉及 ${items.join(' 与 ')}。导入前请确认已了解对应范围，并核对原始配置。`;
    } else if (unknown) {
      text = 'MITM 与脚本能力尚未完全确认，导入前请先核对原始配置。';
    } else {
      text = '目录声明本模块不涉及 MITM 或脚本，仍建议导入前核对原始配置。';
    }
    return `<div class="detail-risk" role="note">${svgIcon('alert-circle', 'tabler-icon-sm')}<p>${esc(text)}</p></div>`;
  }

  function toggleDetailDescButton(button) {
    const id = button.getAttribute('aria-controls');
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    const expanded = button.getAttribute('aria-expanded') === 'true';
    target.classList.toggle('is-clamped', expanded);
    button.setAttribute('aria-expanded', String(!expanded));
    button.textContent = expanded ? '展开完整说明' : '收起说明';
    haptic('light');
  }

  // 图标远程加载失败时回退到同模块内置 SVG，避免详情标题与预览出现空白图标。
  const repairDetailIcon = (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.matches('.icon img[data-fallback-icon]')) return;
    const wrap = img.parentElement;
    if (!wrap) return;
    const iconId = img.getAttribute('data-fallback-icon') || 'i-box';
    wrap.innerHTML = `<svg class="sprite-icon" aria-hidden="true"><use href="icons.svg#${esc(iconId)}"></use></svg>`;
  };
  modalIconEl.addEventListener('error', repairDetailIcon, true);
  modalBody.addEventListener('error', repairDetailIcon, true);

  function renderDetail(d, module, stale = false) {
    const resolved = resolveModule(module);
    const meta = resolved || {};
    const moduleKey = resolved ? readKey(resolved) : module;
    const moduleName = resolved?.name || module;
    const entries = [...(d.history ?? [])].reverse();
    const latest = entries[0] || {};
    const category = meta.category || d.category || 'KolaFlow';
    const rawMitm = typeof meta.mitm === 'string' ? meta.mitm.trim() : '';
    const rawScript = typeof meta.script === 'string' ? meta.script.trim() : '';
    const abilities = Array.isArray(meta.abilities)
      ? meta.abilities.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim())
      : [];
    const facts = catalogFactsFor(resolved || meta);
    const mitmLabel = typeof facts.mitm === 'string' && facts.mitm.trim()
      ? facts.mitm.trim()
      : detailFallbackMitm(rawMitm);
    const scriptLabel = typeof facts.script === 'string' && facts.script.trim()
      ? facts.script.trim()
      : ((rawScript || abilities.includes('Script')) ? '含脚本' : '脚本未知');
    const paramLabel = typeof facts.params === 'string' && facts.params.trim()
      ? facts.params.trim()
      : (abilities.includes('可配参数') ? '可配参数' : '参数未知');
    const versionValue = detailVersionText(latest.version || meta.version) || '未知';
    const dateValue = String(latest.date || meta.updated || '').trim() || '未知';
    const sourceValue = `KolaFlow${meta.author ? ' · ' + meta.author : ''}`;
    const conditionValue = detailConditionText(meta, { mitm: mitmLabel, script: scriptLabel, params: paramLabel });
    const st = d.stats && typeof d.stats === 'object' ? d.stats : null;
    let evidenceText;
    if (stale) {
      evidenceText = '离线缓存不含配置统计，能力标签取自目录元数据；未核实实际行为与真机兼容性。';
    } else if (st) {
      const statsParts = [];
      if (Number.isFinite(Number(st.ruleCount)) && Number(st.ruleCount) > 0) statsParts.push(`${Number(st.ruleCount)} 条规则`);
      if (Array.isArray(st.sections)) statsParts.push(`${st.sections.length} 个配置段`);
      evidenceText = (statsParts.length
        ? `已读取服务端配置统计（${statsParts.join('，')}）；`
        : '服务端未返回完整配置统计；') + '未进行真机验证，实际行为以原始配置为准。';
    } else {
      evidenceText = '仅有目录与服务端详情，缺少配置统计；未核实实际行为与真机兼容性。';
    }
    const descText = String(d.overview || d.desc || meta.desc || '').replace(/\r\n/g, '\n').trim();
    const descLong = [...descText].length > 80 || descText.includes('\n');
    const featureItems = (Array.isArray(d.features) ? d.features : [])
      .filter((f) => typeof f === 'string' && f.trim());
    const features = featureItems.map((f) => `<li>${esc(f)}</li>`).join('');
    const histItem = (h, isLatest) => `
      <div class="hist-item${isLatest ? ' hist-latest' : ''}">
        <span class="hist-dot" aria-hidden="true"></span>
        <div class="hist-body">
          <div class="hist-ver">${esc(h.version)}${isLatest ? '<span class="hist-latest-chip">当前</span>' : ''}<span class="hist-date">${esc(h.date)}</span></div>
          ${(h.items || []).map((it) => `<div class="hist-items">${esc(it)}</div>`).join('')}
        </div>
      </div>`;
    // 默认显示最近 3 条，更早的折叠，避免日志占满弹层。
    const older = entries.slice(3);
    const hist = entries.length
      ? `<div class="version-timeline">${entries.slice(0, 3).map((h, i) => histItem(h, i === 0)).join('')}${older.length ? `
      <div class="hist-older" id="hist-older" hidden>${older.map((h) => histItem(h, false)).join('')}</div>` : ''}</div>${older.length ? `
      <button class="btn btn-sm btn-outline-secondary hist-toggle" id="hist-toggle" type="button">展开更早 ${older.length} 条</button>` : ''}`
      : '';
    const statsChips = [
      st?.ruleCount ? `${st.ruleCount} 条规则` : null,
      Array.isArray(st?.sections) ? `${st.sections.length} 个配置段` : null,
      mitmLabel && !/未知/.test(mitmLabel) ? mitmLabel : null,
      scriptLabel && !/未知/.test(scriptLabel) ? scriptLabel : null,
      paramLabel && !/未知/.test(paramLabel) ? paramLabel : null,
    ].filter(Boolean).map((s) => `<span class="badge tag">${esc(s)}</span>`).join('');
    const isFav = favs.has(moduleKey);
    const followId = moduleKey || readKey(meta);
    const isFollow = shelfFollows(followId);
    const shelfActions = followId ? `
      <div class="detail-shelf-actions" aria-label="关注更新">
        <button class="detail-shelf-btn" type="button" data-shelf-follow="${esc(followId)}" aria-pressed="${isFollow}" aria-label="关注 ${esc(moduleName)}">${svgIcon('heart')}<span>关注更新</span></button>
      </div>` : '';
    const factRow = (key, value, extra = '') => `
      <div class="detail-fact-row">
        <span class="detail-fact-key">${esc(key)}</span>
        <div class="detail-fact-value"><b>${esc(value)}</b>${extra}</div>
      </div>`;
    const rawMitmNote = rawMitm && rawMitm !== mitmLabel
      ? `<small class="detail-fact-raw">目录原文：${esc(rawMitm)}</small>`
      : '';
    const scriptExtra = rawScript
      ? `<code class="detail-fact-code">${esc(rawScript)}</code>`
      : '';
    const riskMarkup = detailRiskMarkup(meta, { mitm: mitmLabel, script: scriptLabel, params: paramLabel });
    const canConfig = !stale && whitelisted && typeof d.config === 'string' && Boolean(d.config);
    const canCopy = canConfig; // 链接只在点击后现取，不保留在详情数据。
    const canInstall = canConfig && installBase && inTelegram && whitelisted;
    let installDisabledLabel = '会员解锁后导入';
    if (!inTelegram) installDisabledLabel = '请在 Telegram 内导入';
    else if (stale) installDisabledLabel = '等待在线详情后导入';
    else if (whitelisted && !installBase) installDisabledLabel = '当前环境暂不支持导入';
    else if (whitelisted && !canConfig) installDisabledLabel = '暂未取到可导入配置';
    const installAction = canInstall
      ? `<button class="btn btn-primary detail-import" data-install="${esc(moduleName)}" type="button">导入 Surge</button>`
      : `<button class="btn btn-primary detail-import" type="button" disabled>${esc(installDisabledLabel)}</button>`;
    const copyDisabledTitle = !whitelisted
      ? '需会员权限：加群+关注频道+启动 bot'
      : stale ? '等待在线详情后再复制' : '暂未取到可复制链接';
    const copyAction = canCopy
      ? `<button class="btn btn-outline-secondary" data-copy="${esc(moduleName)}" aria-label="复制模块链接" type="button">${svgIcon('link')}<span>复制链接</span></button>`
      : `<button class="btn btn-outline-secondary" aria-label="复制链接不可用" type="button" disabled title="${esc(copyDisabledTitle)}">${svgIcon('link')}<span>复制链接</span></button>`;
    const configDisabledLabel = !whitelisted
      ? '配置详情（需验证会员）'
      : stale ? '配置详情（等待在线详情）' : '配置详情（暂无配置）';
    const configAction = canConfig
      ? `<button class="btn btn-outline-secondary" data-config-open aria-label="查看配置详情" type="button">${svgIcon('code')}<span>配置详情</span></button>`
      : `<button class="btn btn-outline-secondary" type="button" disabled>${esc(configDisabledLabel)}</button>`;
    const canShare = !stale && hasVerifiedIdentity() && inTelegram && supports('8.0') && !shareUnavailable.has(moduleKey);
    const shareButton = (cls) => `<button class="${cls}" id="share-btn" aria-label="分享模块概览卡片到聊天" type="button"${canShare ? '' : ' disabled'} title="${canShare ? '分享模块概览卡片到 Telegram 聊天' : '当前 Telegram 版本或会话暂不支持分享'}">${svgIcon('share-3')}<span>分享卡片</span></button>`;
    const shareAction = canShare ? '' : shareButton('btn btn-outline-secondary');
    const sharePreview = canShare ? `
      <details class="detail-more detail-share-fold">
        <summary>分享卡片预览 <span>按需展开</span></summary>
        <section class="share-preview" aria-label="分享卡片预览">
          <div class="share-preview-head">
            ${moduleIconMarkup(meta)}
            <div class="share-preview-copy">
              <span class="share-preview-label">将发送</span>
              <b>${esc(moduleName)}</b>
              <span class="share-preview-version">${esc(latest.version || meta.version || '')}</span>
            </div>
          </div>
          <p class="share-preview-desc">${esc((d.overview || d.desc || '模块概览').slice(0, 120))}</p>
          <div class="share-preview-foot">
            <div class="share-preview-stats">${statsChips}</div>
            <span class="share-preview-status" id="share-status" data-ready="false" aria-live="polite">正在准备分享…</span>
          </div>
          <div class="share-preview-actions">
            ${shareButton('btn btn-primary')}
            <span>会带上完整版本、概览与安装入口</span>
          </div>
        </section>
      </details>` : '';
    const permissionAction = inTelegram && !whitelisted
      ? '<button class="btn btn-outline-primary detail-unlock" data-permission-open type="button">查看解锁条件</button>'
      : '';
    const capTone = (kind, value) => {
      const v = String(value || '');
      if (/未知|待核对/.test(v)) return 'is-unknown';
      if (kind === 'mitm') {
        if (/不需要|不涉及/.test(v)) return 'is-clear';
        if (/可选|部分/.test(v)) return 'is-caution';
        return 'is-warn';
      }
      if (kind === 'script') {
        if (/不含脚本|无脚本/.test(v)) return 'is-clear';
        return /含脚本|需要脚本/.test(v) ? 'is-warn' : 'is-unknown';
      }
      if (/可配参数/.test(v)) return 'is-caution';
      return /无可配参数/.test(v) ? 'is-clear' : 'is-unknown';
    };
    const mitmTile = mitmLabel.replace(/^MITM\s*/i, '') || mitmLabel;
    const capTiles = [
      { key: 'MITM', value: mitmTile, tone: capTone('mitm', mitmLabel) },
      { key: '脚本', value: scriptLabel, tone: capTone('script', scriptLabel) },
      { key: '参数', value: paramLabel, tone: capTone('params', paramLabel) },
    ].map((cap) => `
      <div class="detail-cap-tile ${cap.tone}">
        <span class="detail-cap-key">${esc(cap.key)}</span>
        <b class="detail-cap-val">${esc(cap.value)}</b>
      </div>`).join('');
    const lockNote = inTelegram && !whitelisted
      ? `<div class="detail-lock-note" role="note">${svgIcon('lock', 'tabler-icon-sm')}<p><b>当前账号未解锁会员</b>：可查看公开说明与能力摘要；导入 Surge、复制链接与配置详情不可用。</p></div>`
      : '';
    let nextStepText;
    if (canInstall) nextStepText = '点「导入 Surge」→ 在 Surge 中核对并手动确认。本页不会自动安装，也不记录安装结果。';
    else if (!inTelegram) nextStepText = '请在 Telegram 小程序内打开后再导入；当前只可查看公开说明。';
    else if (!whitelisted) nextStepText = '加入讨论群、关注频道并启动 bot 解锁会员后，才能导入、复制链接与查看配置。';
    else if (stale) nextStepText = '当前离线仅显示缓存摘要，不提供配置、复制链接与导入；联网重新加载后再导入。';
    else if (!canConfig) nextStepText = '尚未取得可导入的在线配置，请稍后重试；配置未就绪时不会开放导入。';
    else if (!installBase) nextStepText = '当前环境缺少导入入口，暂不可转交 Surge。';
    else nextStepText = `${installDisabledLabel}；请确认身份与配置后再导入。`;
    const copyFooterBtn = canCopy
      ? `<button class="sheet-cta-icon" data-copy="${esc(moduleName)}" aria-label="复制 Surge 安装链接" title="复制 Surge 安装链接（粘贴到 Surge 导入）" type="button">${svgIcon('link')}</button>`
      : `<button class="sheet-cta-icon" aria-label="复制 Surge 安装链接不可用" title="${esc(copyDisabledTitle)}" type="button" disabled>${svgIcon('link')}</button>`;
    const ownSlug = typeof meta.slug === 'string' ? meta.slug.trim() : '';
    const miniappShareAction = ownSlug && ownTelegramLink(ownSlug)
      ? `<button class="btn btn-outline-secondary" type="button" data-share-miniapp="${esc(ownSlug)}" aria-label="分享小程序模块页" title="复制小程序链接发给好友，打开直达本模块（非 Surge 安装链接）">${svgIcon('share-3')}<span>分享小程序</span></button>`
      : '';
    const sheetActionCount = (miniappShareAction ? 1 : 0) + (canShare ? 0 : 1) + 1;
    const sheetActionsClass = sheetActionCount === 1 ? 'sheet-actions sheet-actions--one' : sheetActionCount === 2 ? 'sheet-actions sheet-actions--two' : 'sheet-actions';
    const favFooterBtn = moduleKey
      ? `<button class="sheet-cta-icon" data-self-fav="${esc(moduleKey)}" aria-pressed="${isFav}" aria-label="${isFav ? '取消收藏' : '收藏'} ${esc(moduleName)}" title="${isFav ? '取消收藏' : '收藏'}" type="button">${svgIcon('bookmark')}</button>`
      : '';
    return `
      <div class="detail-top">
        <p class="detail-lede${descLong ? ' is-clamped' : ''}${descText ? '' : ' is-empty'}" id="detail-lede">${esc(descText || '暂无功能说明，请以原始配置为准。')}</p>
        ${descLong ? '<button class="detail-lede-toggle" type="button" data-desc-toggle aria-expanded="false" aria-controls="detail-lede">展开完整说明</button>' : ''}
      </div>
      ${lockNote}
      <section class="detail-cap-card" aria-labelledby="detail-cap-title">
        <h3 id="detail-cap-title">能力与条件</h3>
        <div class="detail-cap-grid">${capTiles}</div>
        <p class="detail-cap-note">来自目录与服务端声明，不代表安全背书；未知或可选状态保持原样。</p>
      </section>
      ${riskMarkup}
      <div class="detail-next-step" role="status"><b>下一步</b><span>${esc(nextStepText)}</span></div>
      <div class="${sheetActionsClass}">
        ${miniappShareAction}
        ${shareAction}
        ${configAction}
      </div>
      ${shelfActions}
      ${canShare ? '' : `<div class="sheet-hint">${miniappShareAction ? '当前环境不支持直接发送分享卡片，可用「分享小程序」复制链接发给好友。' : '当前 Telegram 版本或会话暂不支持分享卡片。'}</div>`}
      ${sharePreview}
      ${features ? `<details class="detail-more detail-features"><summary>功能要点 <span>${featureItems.length}</span></summary><ul class="feature-list">${features}</ul></details>` : ''}
      <details class="detail-more detail-evidence">
        <summary>核对依据与技术说明</summary>
        <div class="detail-evidence-body">
          <p class="detail-evidence-line"><span>核对范围</span><b>${esc(evidenceText)}</b></p>
          ${rawScript ? `<p class="detail-evidence-line"><span>脚本文件</span><code class="detail-fact-code">${esc(rawScript)}</code></p>` : ''}
          ${abilities.length ? `<div class="detail-abilities" aria-label="目录能力标签">${abilities.map((a) => `<span class="detail-ability">${esc(a)}</span>`).join('')}</div>` : ''}
        </div>
      </details>
      <details class="detail-install-guide">
        <summary>真机安装指引</summary>
        <ol>
          <li>先在 Surge 中安装并信任 MITM 证书（仅当模块声明需要或可选 MITM）。</li>
          <li>点击“导入 Surge”会打开外部浏览器中间页，确认后在 Surge 中安装模块。</li>
          <li>导入后回到小程序核对模块版本；本页只负责跳转安装，不记录安装结果。</li>
        </ol>
      </details>
      <div class="detail-groups">
        ${resolved ? otherVersionsSection(resolved) : ''}
        <section class="modal-section card detail-history-card">
          <h3>更新日志</h3>
          ${hist || '<div class="detail-empty">暂无记录</div>'}
        </section>
      </div>
      <div class="sheet-primary-action sheet-sticky-cta">
        <div class="sheet-cta-row">${copyFooterBtn}${favFooterBtn}${installAction}</div>
        ${permissionAction}
      </div>`;
  }

  function markSeen(target) {
    const m = resolveModule(target);
    if (!m) return;
    const key = readKey(m);
    if (!key || (buildModuleIndex(data).byKey.get(key) || []).length !== 1) return;
    const version = typeof m.version === 'string' ? m.version.trim() : String(m.version ?? '').trim();
    // 详情成功渲染后才进入最近浏览；关注中的模块同步刷新已确认版本。
    const shelf = shelfState();
    if (shelf.enabled) {
      shelf.addHistory(key, { version, author: m.author || 'KolaFlow' });
      if (version) shelf.confirmModuleVersion(key, version);
      refreshShelfViews();
    }
    if (!m.version) return;
    if (seen[key] === m.version) return;
    seen[key] = m.version;
    prefs.set('seen', JSON.stringify(seen));
    if (statusFilter === 'updated') {
      renderList();
    } else {
      for (const el of listEl.querySelectorAll('.module-cell')) {
        if (el.getAttribute('data-card') === key) {
          const labels = moduleLifecycle(m, seen[key]);
          const badges = el.querySelector('.module-lifecycle');
          const hit = el.querySelector('.module-hit');
          if (badges) badges.innerHTML = moduleLifecycleMarkup(labels);
          if (hit) hit.setAttribute('aria-label', moduleCardLabel(m, labels));
        }
      }
      renderStatusFilters(libraryBaseItems());
    }
    if (view === 'me') renderProfile();
  }

  function renderDetailData(module, d, stale) {
    const meta = resolveModule(module) || {};
    const displayName = meta.name || d?.name || module;
    const raw = d && typeof d === 'object' ? d : {};
    const allowProtected = !stale && whitelisted && hasVerifiedIdentity() && !sessionExpired;
    const { shareURL: _discard, ...withoutLink } = raw;
    const viewData = allowProtected ? withoutLink : toDisplayDetail(raw);
    detailData = viewData;
    const latest = (viewData.history ?? []).at(-1);
    setModalIcon(module);
    modalTitle.textContent = displayName;
    const versionValue = detailVersionText(latest?.version || meta.version);
    const dateValue = String(latest?.date || meta.updated || '').trim();
    const subParts = ['KolaFlow', meta.category || viewData.category, versionValue]
      .filter(Boolean).map((item) => esc(item));
    if (dateValue) subParts.push(`<span class="modal-sub-nowrap">${esc(dateValue)}</span>`);
    if (stale) subParts.push('离线缓存');
    modalSub.innerHTML = subParts.join(' · ');
    modalBody.innerHTML = renderDetail(viewData, module, stale);
    if (allowProtected && configDialog.open && viewData.config) {
      renderConfigDialog(module, viewData);
    } else if (configDialog.open) {
      dismissConfigDialog();
    }
    if (!allowProtected) clearConfigDialogDom();
    syncShareUi(module);
    markSeen(module);
  }

  function detailLoadingMarkup(resolved) {
    return `
      <div class="detail-skeleton" aria-hidden="true">
        <div class="tide-skeleton-bar is-title"></div>
        <div class="tide-skeleton-bar is-sub"></div>
        <div class="detail-skeleton-grid">
          <div class="tide-skeleton-bar detail-skeleton-tile"></div>
          <div class="tide-skeleton-bar detail-skeleton-tile"></div>
          <div class="tide-skeleton-bar detail-skeleton-tile"></div>
        </div>
        <div class="tide-skeleton-bar detail-skeleton-cta"></div>
      </div>
      <div class="loading detail-loading" role="status"><span class="thinking-mark" aria-hidden="true"><i></i><i></i><i></i></span><span>正在整理模块信息…</span></div>
      ${resolved ? otherVersionsSection(resolved) : ''}`;
  }

  function detailFailureMarkup(module, resolved) {
    const meta = resolved || resolveModule(module);
    const name = meta?.name || module;
    const desc = String(meta?.desc || '').trim();
    return `
      <div class="detail-state card" role="alert">
        <div class="detail-state-head">${svgIcon('alert-circle')}<b>模块详情加载失败</b></div>
        <p class="detail-state-copy">暂时无法读取 ${esc(name)} 的在线详情与配置。${desc ? `目录简介：${esc(desc)}` : ''}</p>
        <p class="detail-state-copy">已保留目录信息与其他版本入口；如果外部版本也未加载成功，可在下方单独重试。</p>
        <button class="btn btn-sm btn-outline-secondary hist-toggle" id="detail-retry" type="button">${svgIcon('refresh', 'tabler-icon-sm')}<span>重试加载详情</span></button>
      </div>
      ${meta ? otherVersionsSection(meta, { selfAvailable: false }) : ''}`;
  }

  async function openDetail(target, trigger = null) {
    if (typeof target !== 'string' || !target) return;
    const resolved = resolveModule(target);
    if (!resolved && isKnownModuleTarget(target)) return; // 同名/同 ID 歧义：不打开错误模块
    const module = resolved ? readKey(resolved) : target;
    const displayName = resolved?.name || target;
    invalidateLinkCopy();
    const request = ++detailRequest;
    haptic('light');
    detailModule = module;
    detailData = null;
    dismissConfigDialog();
    setModalIcon(module);
    modalTitle.textContent = displayName;
    modalSub.textContent = ['KolaFlow', resolved?.category, detailVersionText(resolved?.version), '正在读取版本、配置与权限']
      .filter(Boolean).join(' · ');
    modalBody.innerHTML = detailLoadingMarkup(resolved);
    openModal(trigger);
    if (resolved && externalVersionRefs(resolved).length) void ensureExternalLoaded();
    await identityReady;
    await prefsReady;
    if (!modal.open || detailModule !== module || request !== detailRequest || sessionExpired) return;
    migrateDetailCacheKeys(data, verifiedUid, String(window.MODULES_BUILD || window.APP_VERSION || ''));
    const epoch = ownerEpoch;
    const key = detailCacheKey(module);
    const cached = cacheGet(key);
    if (cached) renderDetailData(module, cached, true);
    if (useDevice) void tgStorageCall(tg.DeviceStorage, 'removeItem', ['detail:' + encodeURIComponent(displayName)]);
    prefetchShare(resolved || resolveModule(module));
    const slowTimer = setTimeout(() => {
      const l = modalBody.querySelector('.loading');
      if (l) l.textContent = 'AI 整理详情中，首次加载稍慢…';
    }, 2500);
    const snapshot = takeIdentity();
    try {
      const d = await fetchDetail(module, snapshot, 'view');
      clearTimeout(slowTimer);
      if (!modal.open || detailModule !== module || !identityStillValid(snapshot) || request !== detailRequest) return;
      cacheSet(key, epoch, d);
      renderDetailData(module, d, false);
      if (d.aiPending) pollDetail(module, key, epoch, request, snapshot);
    } catch (_) {
      clearTimeout(slowTimer);
      if (!modal.open || detailModule !== module) return;
      if (!identityStillValid(snapshot) || request !== detailRequest) return;
      if (cached) {
        renderDetailData(module, cached, true);
      } else {
        const metaForSub = resolved || resolveModule(module) || {};
        modalSub.textContent = ['KolaFlow', metaForSub.category, detailVersionText(metaForSub.version), '详情加载失败']
          .filter(Boolean).join(' · ');
        modalBody.innerHTML = detailFailureMarkup(module, resolved);
        document.getElementById('detail-retry')?.addEventListener('click', () => openDetail(module));
      }
    }
  }

  modalBody.addEventListener('click', (e) => {
    const descToggle = e.target.closest('[data-desc-toggle]');
    if (descToggle) {
      toggleDetailDescButton(descToggle);
      return;
    }
    const moreToggle = e.target.closest('[data-other-version-more]');
    if (moreToggle) {
      const more = moreToggle.closest('.other-version-group')?.querySelector('.other-version-more');
      if (more) {
        const willOpen = more.hidden;
        more.hidden = !willOpen;
        moreToggle.setAttribute('aria-expanded', String(willOpen));
        moreToggle.textContent = willOpen ? '收起其余版本' : `展开其余 ${more.children.length} 个`;
        haptic('light');
      }
      return;
    }
    const extRetry = e.target.closest('[data-ext-retry]');
    if (extRetry) {
      if (!extRetry.disabled) {
        extRetry.disabled = true;
        extRetry.textContent = '正在重新读取…';
        loadExternal(true);
      }
      return;
    }
    const externalVersion = e.target.closest('[data-ext-version-id]');
    if (externalVersion) {
      const item = extVisibleItems.get(externalVersion.getAttribute('data-ext-version-id'));
      if (item) {
        haptic('light');
        openExtDetail(item, externalVersion);
      }
      return;
    }
    const configTrigger = e.target.closest('[data-config-open]');
    if (configTrigger) {
      openConfigDialog(configTrigger);
      return;
    }
    if (e.target.closest('[data-permission-open]')) {
      openPermModal();
      return;
    }
    const appIcon = e.target.closest('[data-openurl]');
    if (appIcon) {
      haptic('light');
      openExternal(appIcon.getAttribute('data-openurl'));
      return;
    }
    const install = e.target.closest('[data-install]');
    if (install) {
      installFromButton(install);
      return;
    }
    const shareMiniappBtn = e.target.closest('[data-share-miniapp]');
    if (shareMiniappBtn) {
      void shareMiniappLink(ownTelegramLink(shareMiniappBtn.getAttribute('data-share-miniapp')));
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      copyFromButton(copy);
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) {
      const key = open.getAttribute('data-open');
      const url = key === 'group' ? links.group : key === 'channel' ? links.channel : links.bot;
      if (url) { haptic('light'); openExternal(url); }
      return;
    }
    const join = e.target.closest('[data-join]');
    if (join) {
      const key = join.getAttribute('data-join');
      const url = key === 'group' ? links.group : key === 'channel' ? links.channel : links.bot;
      if (url) {
        haptic('medium');
        openExternal(url);
      }
      return;
    }
    if (e.target.closest('#perm-refresh')) {
      refreshMembership();
      return;
    }
    const share = e.target.closest('#share-btn');
    if (share) {
      if (!hasVerifiedIdentity()) return;
      const key = detailModule;
      const cached = key && shareCacheGet(key);
      if (!cached) {
        toast('分享准备中，请稍后重试');
        prefetchShare(resolveModule(key));
        return;
      }
      haptic('medium');
      try {
        tg.shareMessage(cached.id, (sent) => {
          if (sent) {
            haptic('notify');
            toast('已分享');
          }
        });
      } catch (_) {
        haptic('error');
        toast('分享失败，可用复制链接');
      }
      return;
    }
    const toggle = e.target.closest('#hist-toggle');
    if (!toggle) return;
    const older = document.getElementById('hist-older');
    const willOpen = older.hidden;
    older.hidden = !willOpen;
    toggle.textContent = willOpen ? '收起更早记录' : `展开更早 ${older.querySelectorAll('.hist-item').length} 条`;
    haptic('light');
  });

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('perm-banner-btn').addEventListener('click', openPermModal);

  // ---- 个人菜单 / Qoder 侧边栏入口：右上角头像始终可见并唤出抽屉 ----
  const whoEl = document.getElementById('who');
  const qoderDrawerEl = document.getElementById('qoder-drawer');
  const qoderBackdropEl = document.getElementById('qoder-backdrop');

  function renderMembershipCard(me, identityOk, isMember, compact = false) {
    const isAdmin = identityOk && me?.role === 'admin';
    const tier = isAdmin ? 'admin' : (identityOk && isMember ? 'member' : 'free');
    const title = tier === 'admin' ? 'ADMIN' : (tier === 'member' ? 'MEMBER' : 'FREE');
    const subTitle = tier === 'admin' ? 'CORE ACCESS' : (tier === 'member' ? 'TIDE PASS' : 'VISITOR PASS');
    const topRight = tier === 'admin' ? '核心管理员' : (tier === 'member' ? '已解锁权益' : '解锁权限');
    const bottomLeft = tier === 'admin'
      ? '全库导入与管理权限已激活'
      : (tier === 'member' ? '全库一键导入与复制已解锁' : '加入群组 · 关注频道解锁导入');
    const displayName = me?.name || (me?.username ? '@' + me.username : 'KolaFlow');
    return `<button class="kf-pass-card is-${tier}${compact ? ' is-compact' : ''}" type="button" data-drawer-perm aria-label="${esc(title)} 权限状态">
      <span class="kf-pass-top">
        <span class="kf-pass-brand">KolaFlow</span>
        <span class="kf-pass-action">${esc(topRight)} ${svgIcon('sparkles', 'tabler-icon-sm')}</span>
      </span>
      <span class="kf-pass-main">
        <strong class="kf-pass-tier">${esc(title)}</strong>
        <span class="kf-pass-sub">${esc(subTitle)}</span>
      </span>
      <span class="kf-pass-foot">
        <span class="kf-pass-desc">${esc(bottomLeft)}</span>
        <span class="kf-pass-user">${esc(displayName)}</span>
      </span>
    </button>`;
  }

  function renderQoderDrawer() {
    if (!qoderDrawerEl) return;
    const me = lastMe || {};
    const name = me.name || (me.username ? '@' + me.username : 'Telegram 用户');
    const identityOk = hasVerifiedIdentity();
    const roleLabel = identityOk
      ? (me.role === 'admin' ? '管理员' : (whitelisted ? '已解锁' : '未解锁'))
      : '点击查看';
    const version = String(window.APP_VERSION || '?');
    const shelf = shelfState();
    const shelfOn = shelf.enabled !== false;
    const favCount = activeFavoriteCount() + (shelfOn ? shelf.ids('externalFavs').length : 0);
    const followCount = shelfOn ? shelf.ids('following').length : 0;
    const authorCount = shelfOn ? shelf.ids('authors').length : 0;
    const historyCount = shelfOn ? shelf.ids('history').length : 0;
    const initialChar = name.trim().charAt(0).toUpperCase() || 'U';
    const avatarHtml = me.photo
      ? `<img class="qoder-user-avatar" src="${esc(me.photo)}" alt="" loading="lazy">`
      : `<span class="qoder-user-initial">${esc(initialChar)}</span>`;
    const menuItem = (kind, iconName, gem, label, meta = '') => `
      <button class="qoder-item" type="button" data-drawer-entry="${esc(kind)}">
        <span class="qoder-gem-icon" data-gem="${esc(gem)}" aria-hidden="true">${svgIcon(iconName, 'tabler-icon-sm')}</span>
        <span class="qoder-item-label">${esc(label)}</span>
        ${meta ? `<span class="qoder-item-meta">${esc(meta)}</span>` : ''}
      </button>`;
    const communityUrl = links?.group || links?.channel || '';
    qoderDrawerEl.innerHTML = `
      <div class="qoder-head">
        <img class="qoder-logo" src="kolaflow-icon.png" width="28" height="28" alt="">
        <span class="qoder-brand">KolaFlow</span>
      </div>
      <div class="qoder-pass-wrap">
        ${renderMembershipCard(me, identityOk, whitelisted, true)}
      </div>
      <nav class="qoder-group" aria-label="个人书架">
        ${menuItem('favs', 'bookmark', 'favs', '我的收藏', favCount ? String(favCount) : '')}
        ${menuItem('following', 'heart', 'following', '关注模块', followCount ? String(followCount) : '')}
        ${menuItem('authorsFollowed', 'users', 'authorsFollowed', '关注作者', authorCount ? String(authorCount) : '')}
        ${menuItem('history', 'clock', 'history', '最近浏览', historyCount ? String(historyCount) : '')}
      </nav>
      <div class="qoder-sep" aria-hidden="true"></div>
      <nav class="qoder-group" aria-label="帮助与关于">
        ${menuItem('help', 'info-circle', '', '帮助与安装指引')}
        ${menuItem('changelog', 'file-text', '', '小程序更新日志', `v${version}`)}
        ${menuItem('about', 'sparkles', '', '关于 KolaFlow')}
      </nav>
      <div class="qoder-spacer"></div>
      ${communityUrl ? `<button class="qoder-promo" type="button" data-drawer-url="${esc(communityUrl)}">
        <span>加入讨论群 · 获取最新模块</span>
        ${svgIcon('chevron-right', 'tabler-icon-sm')}
      </button>` : ''}
      <div class="qoder-userbar">
        <button class="qoder-user-main" type="button" data-drawer-perm>
          ${avatarHtml}
          <span class="qoder-user-copy">
            <b>${esc(name)}</b>
            <small>${esc(roleLabel)}</small>
          </span>
        </button>
        <button class="qoder-user-gear" type="button" data-drawer-perm aria-label="查看权限状态">
          ${svgIcon('shield-lock', 'tabler-icon-sm')}
        </button>
      </div>`;
  }

  function openDrawer() {
    if (!qoderDrawerEl) { switchView('me'); return; }
    renderQoderDrawer();
    if (qoderBackdropEl) qoderBackdropEl.hidden = false;
    qoderDrawerEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-drawer-open');
    if (whoEl) whoEl.setAttribute('aria-expanded', 'true');
    haptic('light');
  }

  function closeDrawer() {
    if (!qoderDrawerEl) return;
    document.body.classList.remove('is-drawer-open');
    qoderDrawerEl.setAttribute('aria-hidden', 'true');
    if (whoEl) whoEl.setAttribute('aria-expanded', 'false');
    if (qoderBackdropEl) {
      setTimeout(() => {
        if (!document.body.classList.contains('is-drawer-open')) qoderBackdropEl.hidden = true;
      }, 280);
    }
  }

  function toggleDrawer() {
    if (document.body.classList.contains('is-drawer-open')) closeDrawer();
    else openDrawer();
  }

  function openMe() { openDrawer(); }
  if (whoEl) {
    whoEl.addEventListener('click', toggleDrawer);
    whoEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDrawer(); }
    });
  }
  if (qoderBackdropEl) {
    qoderBackdropEl.addEventListener('click', closeDrawer);
  }
  if (qoderDrawerEl) {
    qoderDrawerEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-drawer-perm]')) {
        closeDrawer();
        openPermModal();
        return;
      }
      const urlBtn = e.target.closest('[data-drawer-url]');
      if (urlBtn) {
        const u = urlBtn.getAttribute('data-drawer-url');
        closeDrawer();
        if (u) openExternal(u);
        return;
      }
      const entry = e.target.closest('[data-drawer-entry]');
      if (entry) {
        const kind = entry.getAttribute('data-drawer-entry');
        closeDrawer();
        if (kind === 'favs' || kind === 'following' || kind === 'authorsFollowed' || kind === 'history' || kind === 'updates') {
          if (!shelfOpenExplore({ kind })) toast('浏览页暂不可用');
        } else if (kind === 'help') openHelpGuide();
        else if (kind === 'changelog') openAppChangelog();
        else if (kind === 'about') openAbout();
      }
    });
    // 抽屉从右侧展开：仅允许抽屉内右滑关闭
    let dStartX = 0;
    qoderDrawerEl.addEventListener('touchstart', (e) => {
      dStartX = e.touches?.[0]?.clientX || 0;
    }, { passive: true });
    qoderDrawerEl.addEventListener('touchend', (e) => {
      const endX = e.changedTouches?.[0]?.clientX || 0;
      if (endX - dStartX > 56) closeDrawer();
    }, { passive: true });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('is-drawer-open')) closeDrawer();
  });

  const VIEWS = new Set(['home', 'explore', 'lib', 'external', 'surge', 'me']);
  const CROSS_VIEW_PARAMS = {
    explore: ['cat', 'filter', 'status', 'category', 'tag', 'sort'],
    lib: ['category', 'tag', 'sort', 'kind', 'topic', 'app', 'author'],
    external: ['cat', 'filter', 'status', 'kind', 'topic', 'app', 'author'],
    surge: ['q', 'cat', 'filter', 'status', 'category', 'tag', 'sort', 'kind', 'topic', 'app', 'author'],
    home: ['q', 'cat', 'filter', 'status', 'category', 'tag', 'sort', 'kind', 'topic', 'app', 'author'],
  };

  function currentCatalogQuery(v = view) {
    if (v === 'explore') {
      const api = window.__tideExplore;
      if (api && typeof api.getLiveQuery === 'function') return api.getLiveQuery();
      return api && typeof api.getQuery === 'function' ? api.getQuery() : '';
    }
    if (v === 'lib') return libSearchEl ? libSearchEl.value : searchQuery;
    if (v === 'external') return extSearchEl ? extSearchEl.value : '';
    return null;
  }

  function syncViewURL(next, replace = false) {
    if (next === 'me') return;
    const url = new URL(location.href);
    if (next === 'home') url.searchParams.delete('view');
    else url.searchParams.set('view', next);
    for (const key of CROSS_VIEW_PARAMS[next] || []) url.searchParams.delete(key);
    if (next === 'lib') {
      if (searchQuery) url.searchParams.set('q', searchQuery);
      else url.searchParams.delete('q');
      if (current && current !== '全部') url.searchParams.set('cat', current);
      else url.searchParams.delete('cat');
      if (quickFilter !== 'all') url.searchParams.set('filter', quickFilter);
      else url.searchParams.delete('filter');
      if (statusFilter !== 'all') url.searchParams.set('status', statusFilter);
      else url.searchParams.delete('status');
      if (listSort === 'recent') url.searchParams.set('sort', 'recent');
      else url.searchParams.delete('sort');
    } else if (next === 'external') {
      const q = (extSearchEl?.value || '').trim();
      if (q) url.searchParams.set('q', q);
      else url.searchParams.delete('q');
      if (extSelectedCategory) url.searchParams.set('category', extSelectedCategory);
      else url.searchParams.delete('category');
      if (extSelectedTag) url.searchParams.set('tag', extSelectedTag);
      else url.searchParams.delete('tag');
      if (extSort === 'name') url.searchParams.set('sort', 'name');
      else url.searchParams.delete('sort');
    } else if (next === 'explore') {
      const api = window.__tideExplore;
      const q = api && typeof api.getQuery === 'function' ? api.getQuery() : '';
      if (q) url.searchParams.set('q', q);
      else url.searchParams.delete('q');
    } else if (next === 'surge') {
      url.searchParams.delete('q');
    }
    const method = replace ? 'replaceState' : 'pushState';
    const entry = { view: next };
    if (next === 'explore') entry.internalBack = true;
    history[method](entry, '', url);
  }

  function focusExploreSearch() {
    const input = document.getElementById('explore-search');
    if (!input) return;
    try { input.focus({ preventScroll: true }); } catch { input.focus?.(); }
  }

  function switchView(v, silent, opts = {}) {
    // 兼容旧链接 ?view=lib / ?view=external，统一收敛到单一模块库视图 explore。
    if (v === 'lib' || v === 'external') v = 'explore';
    if (view !== v) invalidateLinkCopy();
    if (!VIEWS.has(v)) return;
    const changed = view !== v;
    const outgoing = view;
    if (changed && !silent && outgoing === 'external') syncExternalURL(true);
    if (changed) {
      // 离开视图时立即取消本视图的防抖定时器，避免旧查询稍后回写 URL。
      if (outgoing === 'explore') {
        const api = window.__tideExplore;
        if (api && typeof api.commitLiveQuery === 'function') api.commitLiveQuery();
        if (api && typeof api.cancelPending === 'function') api.cancelPending();
        if (api && typeof api.saveScroll === 'function') api.saveScroll();
      }
      if (outgoing === 'external' && v !== 'external') {
        clearTimeout(extSearchTimer);
        extSearchTimer = 0;
      }
    }
    if (changed && view !== 'me') viewScroll.set(view, window.scrollY);
    if (v !== 'me') prefs.set('view', v);
    let libQueryChanged = false;
    let extQueryChanged = false;
    // 目录三视图共用同一查询词；各源已有筛选与滚动位置保持不动。
    if (changed && !opts.skipQuerySync &&
        ['explore', 'lib', 'external'].includes(outgoing) &&
        ['explore', 'lib', 'external'].includes(v)) {
      const q = currentCatalogQuery(outgoing);
      if (q !== null) {
        if (v === 'lib' && libSearchEl) {
          if ((libSearchEl.value || '') !== q) {
            libSearchEl.value = q;
            libQueryChanged = true;
            viewScroll.set('lib', 0);
          }
          searchQuery = q;
        } else if (v === 'external' && extSearchEl) {
          if ((extSearchEl.value || '') !== q) {
            extSearchEl.value = q;
            extQueryChanged = true;
            viewScroll.set('external', 0);
          }
        } else if (v === 'explore' && window.__tideExplore && typeof window.__tideExplore.setQuery === 'function') {
          const api = window.__tideExplore;
          const before = typeof api.getQuery === 'function' ? api.getQuery() : '';
          if (before !== q) viewScroll.set('explore', 0);
          api.setQuery(q, { silent: true });
        }
      }
    }
    view = v;
    if (changed && !silent && !opts.skipURL) {
      if (v === 'me') {
        // 「我的」不写 view 参数，但单独占一条历史记录，便于从收藏返回。
        try { history.pushState({ view: 'me' }, '', location.href); } catch { /* 忽略 */ }
      } else {
        syncViewURL(v);
        if (v === 'explore' && window.__tideExplore && typeof window.__tideExplore.syncURL === 'function') {
          window.__tideExplore.syncURL(true);
        }
      }
    }
    if (!silent && changed) haptic('selection');

    const apply = () => {
      const isHome = v === 'home';
      const isExplore = v === 'explore';
      const isLib = v === 'lib';
      const isExt = v === 'external';
      const isSurge = v === 'surge';
      const isMe = v === 'me';
      const inCatalog = isExplore || isLib || isExt;
      if (inCatalog) lastCatalogView = v;
      const heroSub = document.getElementById('hero-sub');
      if (heroSub) heroSub.textContent = isExt
        ? '社区模块索引'
        : isSurge
          ? 'Surge 6 与小程序更新'
          : isExplore
            ? '搜索模块、作者与专题'
            : isLib
              ? 'KolaFlow 模块'
              : 'Surge 配置与模块';
      if (pageTitleEl) pageTitleEl.textContent = isExt ? '模块库' : isSurge ? '更新' : isExplore ? '搜索与发现' : isLib ? '模块库' : isHome ? '发现' : '我的';
      const pageHeading = document.getElementById('page-heading');
      if (pageHeading) pageHeading.hidden = isHome || isMe || isExplore;
      tabsEl.hidden = !isLib;
      if (categoryScrollEl) categoryScrollEl.hidden = !isLib;
      if (statusFiltersEl) statusFiltersEl.hidden = !isLib;
      if (quickFiltersEl) quickFiltersEl.hidden = !isLib;
      if (libFilterMoreEl) libFilterMoreEl.hidden = !isLib;
      if (listSummaryEl) listSummaryEl.hidden = !isLib;
      if (exploreEl) exploreEl.hidden = !isExplore;
      listEl.hidden = !isLib;
      if (skipLinkEl) {
        skipLinkEl.href = '#' + (isHome ? 'discover' : isExplore ? 'explore' : isExt ? 'external' : isSurge ? 'surge' : isMe ? 'profile' : 'modules');
      }
      if (extEl) extEl.hidden = !isExt;
      if (surgeEl) surgeEl.hidden = !isSurge;
      if (discoverEl) discoverEl.hidden = !isHome;
      syncPermBanner();
      document.getElementById('profile').hidden = !isMe;
      const dock = document.getElementById('dock');
      if (dock) dock.hidden = false;
      const dockView = inCatalog ? 'explore' : v;
      const dockOrder = ['home', 'explore', 'surge'];
      const dockIdx = Math.max(0, dockOrder.indexOf(dockView));
      if (dock) dock.style.setProperty('--dock-idx', String(dockIdx));
      for (const b of document.querySelectorAll('.dock-btn')) {
        if (b.getAttribute('data-view') === dockView) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      }
      if (isHome) renderHome();
      if (isExplore) renderExplore();
      if (isExplore && opts.focusSearch) focusExploreSearch();
      if (isLib && (libQueryChanged || opts.renderLib)) renderList();
      if (isExt && extQueryChanged && extLoaded) renderExternal();
      if (isMe) renderProfile();
      else unmountProfileExtensions();
      if (isSurge) renderSurge();
      if (window.__tideExplore && typeof window.__tideExplore.onViewChange === 'function') {
        window.__tideExplore.onViewChange(v);
      }
      syncGyroscope();
      syncTgBack();
    };

    const restoreScroll = () => {
      if (!changed || v === 'me') return;
      requestAnimationFrame(() => window.scrollTo(0, viewScroll.get(v) || 0));
    };
    if (!silent && changed && !opts.instant && !reduceMotion?.matches && document.startViewTransition) {
      const transition = document.startViewTransition(apply);
      transition.finished.then(restoreScroll).catch(restoreScroll);
    } else {
      apply();
      if (changed) restoreScroll();
    }
    if (v === 'external') { if (!extLoadFailed && (!extLoaded || !opts.restoreHistory)) loadExternal(false); }
    else if (v === 'lib' || v === 'explore') void ensureExternalLoaded();
    syncButtons();
  }

  function syncTgBack() {
    if (!supports('6.1')) return;
    const overlay = Boolean((modal && modal.open) || (extDetailEl && extDetailEl.open) ||
      (extFilterEl && extFilterEl.open) || (configDialog && configDialog.open));
    const exploreBack = view === 'explore' && window.__tideExplore &&
      typeof window.__tideExplore.hasBack === 'function' && window.__tideExplore.hasBack();
    const show = overlay || exploreBack || (view !== 'home' && view !== 'me');
    try {
      if (show) tg.BackButton.show();
      else tg.BackButton.hide();
    } catch { /* 旧客户端忽略 */ }
  }

  function renderExplore() {
    if (window.__tideExplore && typeof window.__tideExplore.render === 'function') {
      window.__tideExplore.render();
    }
  }

  // 发现搜索入口：从任意位置进入 view=explore；若由弹窗触发先关闭弹窗并处理焦点。
  function openExplore(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const api = window.__tideExplore;
    if (api && typeof api.cancelPending === 'function') api.cancelPending();
    if (extFilterEl && extFilterEl.open) { overlayFocusSkip.add('extFilter'); closeExtFilter(); }
    if (extDetailEl && extDetailEl.open) { overlayFocusSkip.add('extDetail'); closeExtDetail(); }
    if (configDialog && configDialog.open) { overlayFocusSkip.add('config'); configDialog.close(); }
    if (modal && modal.open) { overlayFocusSkip.add('modal'); modal.close(); }
    if (api && typeof api.open === 'function') api.open(opts);
    const wasExplore = view === 'explore';
    // 从首页/个人页等入口重新进入探索页时回到顶部，不沿用上次离开时的滚动位置。
    viewScroll.set('explore', 0);
    if (!wasExplore) switchView('explore', false, { skipQuerySync: true, skipURL: true, instant: true });
    else { renderExplore(); try { window.scrollTo(0, 0); } catch { /* 忽略 */ } }
    if (api && typeof api.syncURL === 'function') api.syncURL(false);
    else syncViewURL('explore');
    const root = document.getElementById('explore');
    const target = root || document.getElementById('explore-search');
    try { target?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (view !== 'explore') return;
        if ((modal && modal.open) || (extDetailEl && extDetailEl.open) ||
            (extFilterEl && extFilterEl.open) || (configDialog && configDialog.open)) return;
        const active = document.activeElement;
        if (active && active !== document.body && active !== document.documentElement) return;
        try { target?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ }
      });
    }
    syncTgBack();
  }

  function buildTideHost() {
    return {
      getCatalogIndex,
      getView: () => view,
      externalState: () => ({
        loaded: extLoaded,
        failed: extLoadFailed,
        stale: extSnapshotStale,
        pending: Boolean(extLoadPromise) || (!extLoaded && !extLoadFailed),
      }),
      ensureExternal: () => {
        if (!extLoaded && !extLoadPromise && !extLoadFailed) void loadExternal(false);
        return extLoadPromise;
      },
      retryExternal: () => loadExternal(true),
      externalById: (id) => {
        if (typeof id !== 'string' || !id) return null;
        const index = getCatalogIndex();
        const map = index && index.externalById;
        return map && typeof map.get === 'function' ? (map.get(id) || null) : null;
      },
      openSelf: (key, trigger) => openDetail(key, trigger),
      openExternalItem: (item, trigger, shelfKind) => {
        const requestedId = shelfKind && shelfState().originalId?.(shelfKind, item.id);
        openExtDetail(item, trigger, { requestedId });
      },
      onExploreRoute: () => syncTgBack(),
      haptic,
      toast,
      shelf: shelfState,
      shelfIds,
      shelfHasExternal,
      shelfFollows,
      shelfFollowsAuthor,
      ownFavIds: () => [...favs],
      isOwnFav: (key) => favs.has(key),
      facts: catalogFactsText,
      switchView: (v, silent, opts) => switchView(v, silent, opts),
      syncViewURL,
      focusExploreSearch,
      safeRawUrl: safeExternalRawUrl,
    };
  }
  window.__tideHost = buildTideHost();
  window.getCatalogIndex = getCatalogIndex;
  window.openExplore = openExplore;
  window.renderExplore = renderExplore;
  window.refreshShelfViews = refreshShelfViews;

  // ---- Surge 更新日志（通道优先：正式版 / Beta）----
  const surgeEl = document.getElementById('surge');
  const surgeBodyEl = document.getElementById('surge-body');
  let surgeChannel = 'stable';
  let surgePlatform = 'all'; // 正式版按端筛选：all / mac / ios / tvos
  let surgeDate = '';        // Beta 选中的日期，空表示首页默认最新
  let surgeCalMonth = '';    // 日历当前月份 YYYY-MM
  let surgeDaysCache = [];   // 当前 Beta 的日期分组，供日历翻月时重绘
  let surgeDeepLink = null;  // startapp 深链待定位的卡片（正式版版本 / Beta 日期）
  const surgeShareUnavailable = new Set(); // 签发被拒的卡片，隐藏分享按钮
  const surgeSharePending = new Set();     // 正在请求中的卡片，避免重复请求
  const surgeShareKeys = new Set();        // 已请求过的 key，过期时统一清缓存
  let surgeBulkToggle = false;             // 全部展开/折叠时跳过逐卡预取，避免一次打 20+ 请求

  // 条目渲染：区分小节标题（§前缀）、长段落与要点，避免通篇圆点没有层次
  function surgeItems(items, opts) {
    const list = Array.isArray(items) ? items : [];
    const fold = (opts && opts.fold) || 0;
    const render = (raw) => {
      const text = String(raw ?? '');
      if (text.startsWith('§')) return `<div class="surge-h">${esc(text.slice(1))}</div>`;
      // 阈值放到 110：中文 70 字往往只是一个正常要点，会把列表打散
      if (!(opts && opts.plain) && [...text].length > 110) return `<p class="surge-p">${richText(text)}</p>`;
      return `<div class="surge-li">${richText(text)}</div>`;
    };
    // 条目过多时先给前 fold 条、其余折叠：一条多端消息动辄二三十条，全展开会拉得很长
    if (fold > 0 && list.length > fold + 4) {
      const rest = list.length - fold;
      return `<div class="surge-list">${list.slice(0, fold).map(render).join('')}</div>` +
        `<div class="surge-list" hidden>${list.slice(fold).map(render).join('')}</div>` +
        `<button class="surge-more" type="button">展开其余 ${rest} 条</button>`;
    }
    return `<div class="surge-list">` + list.map(render).join('') + `</div>`;
  }

  // surge-log.json 仍在进入更新日志时才请求，不拖慢首屏；前台与控制台共用同一加载器。
  let surgeLogLoading = false;
  const surgeLogCallbacks = [];
  function flushSurgeLogCallbacks(err) {
    const pending = surgeLogCallbacks.splice(0, surgeLogCallbacks.length);
    for (const cb of pending) cb(err || null);
  }
  function ensureSurgeLog(done) {
    if (window.SURGE_LOG) { done(null); return; }
    if (typeof done === 'function') surgeLogCallbacks.push(done);
    if (surgeLogLoading) return;
    surgeLogLoading = true;
    let authExpired = false;
    const ver = document.querySelector('meta[name="surge-log-ver"]')?.content || '';
    fetch('surge-log.json' + (ver ? '?v=' + ver : ''))
      .then((resp) => {
        if (resp.status === 401) {
          authExpired = true;
          if (typeof isAuthExpiredStatus === 'function') isAuthExpiredStatus(resp.status);
          return null;
        }
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then((data) => {
        surgeLogLoading = false;
        if (!data || authExpired) { flushSurgeLogCallbacks(new Error('unavailable')); return; }
        window.SURGE_LOG = data;
        flushSurgeLogCallbacks(null);
      })
      .catch(() => {
        surgeLogLoading = false;
        if (!authExpired && surgeBodyEl) {
          surgeBodyEl.innerHTML = errorState('更新日志加载失败，请检查网络后重试', 'data-surge-retry', '重新加载');
        }
        flushSurgeLogCallbacks(new Error('load failed'));
      });
  }
  window.KolaEnsureSurgeLog = ensureSurgeLog;

  // 按官方 Release Notes 的原生结构渲染：小节标题 / 说明段落 / 项目列表
  function surgeRawSections(secs) {
    const list = Array.isArray(secs) ? secs : [];
    return list.map((sec) => {
      const lv = sec.level === 4 ? ' lv4' : '';
      const title = sec.title ? `<div class="surge-h${lv}">${esc(sec.title)}</div>` : '';
      const paras = (sec.paras || []).map((t) => `<p class="surge-para">${richText(t)}</p>`).join('');
      const items = (sec.items || []).length
        ? `<div class="surge-list">${sec.items.map((t) => `<div class="surge-li">${richText(t)}</div>`).join('')}</div>`
        : '';
      return title + paras + items;
    }).join('');
  }

  // Beta 的日历：只在有更新的月份间切换，有更新的日子可点
  function surgeCalendar(days, activeDate) {
    const months = [...new Set(days.map((d) => d.date.slice(0, 7)))].sort();
    if (!months.length) return '';
    const month = months.includes(surgeCalMonth) ? surgeCalMonth : activeDate.slice(0, 7);
    const idx = months.indexOf(month);
    const [y, m] = month.split('-').map(Number);
    const has = new Set(days.map((d) => d.date));
    const firstWd = new Date(y, m - 1, 1).getDay();
    const total = new Date(y, m, 0).getDate();
    const week = ['日', '一', '二', '三', '四', '五', '六'];

    let cells = week.map((w) => `<span class="cal-wd">${w}</span>`).join('');
    for (let i = 0; i < firstWd; i++) cells += '<span></span>';
    for (let d = 1; d <= total; d++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const on = has.has(iso);
      const sel = iso === activeDate;
      cells += `<button class="cal-day${on ? ' has' : ''}${sel ? ' on' : ''}" type="button"${on ? ` data-day="${iso}"` : ' disabled'}>${d}</button>`;
    }
    const prev = idx > 0 ? `<button class="btn btn-icon btn-ghost-secondary cal-nav" type="button" aria-label="上个月" data-cal="${months[idx - 1]}">‹</button>` : '<span></span>';
    const next = idx < months.length - 1 ? `<button class="btn btn-icon btn-ghost-secondary cal-nav" type="button" aria-label="下个月" data-cal="${months[idx + 1]}">›</button>` : '<span></span>';
    return `<div class="surge-cal">
      <div class="surge-cal-head">${prev}<span class="surge-cal-month">${y} 年 ${m} 月</span>${next}</div>
      <div class="surge-cal-grid">${cells}</div>
    </div>`;
  }

  // 单个平台的小节（Beta 多端 / 正式版详情共用）
  function surgeSection(platform, items, fold) {
    return `<div class="surge-sec">
      ${platform ? `<div class="surge-sec-name"><span class="surge-badge">${esc(platform)}</span></div>` : ''}
      ${surgeItems(items, { fold: fold || 0 })}
    </div>`;
  }

  // 富文本：先把 `code` 抽出占位，再做链接与转义，最后还原成等宽标签，
  // 否则 code 内的 URL 会被拆成一串链接。
  function richText(text) {
    const codes = [];
    const staged = String(text ?? '').replace(/`([^`]+)`/g, (_m, c) => {
      codes.push(c);
      return '\u0000' + (codes.length - 1) + '\u0000';
    });
    const html = linkify(esc(staged));
    return html.replace(/\u0000(\d+)\u0000/g, (_m, i) =>
      `<code class="surge-code">${esc(codes[Number(i)])}</code>`);
  }

  // 把正文里的网址变成可点链接（输入是已转义的文本，只认 http/https）
  const LINK_RE = /(https?:\/\/[^\s<>"'）】、，。；]+)/g;
  function linkify(html) {
    return String(html).replace(LINK_RE, (m) =>
      `<a class="surge-link" href="${m}" target="_blank" rel="noopener noreferrer">${m}</a>`);
  }

  // 取一句话的前 n 个字，用于生成折叠态摘要
  function cut(text, n) {
    const t = String(text || '').replace(/^§/, '');
    const arr = [...t];
    return arr.length > n ? arr.slice(0, n).join('') + '…' : t;
  }

  // Beta 摘要：各端首条要点拼一句，折叠时也能看出这天改了什么
  function betaDigest(day) {
    const parts = [];
    for (const [plat, items] of day.secs) {
      const first = (items || []).find((x) => x && !x.startsWith('§'));
      if (first) parts.push(`${plat}：${cut(first, 20)}`);
      if (parts.length >= 2) break;
    }
    if (!parts.length) {
      const n = day.notes[0];
      if (n) {
        const first = (n.items || []).find((x) => x && !x.startsWith('§'));
        parts.push(`${n.title || '更新'}：${cut(first || '', 30)}`);
      }
    }
    return parts.join(' · ');
  }

  // 官方 Release Notes 对应版本的地址；tvOS 官网无独立页面，落到 iOS 6 说明
  function officialUrl(platform, version) {
    if (platform === 'mac') return `https://nssurge.com/support/mac/release-notes#v${encodeURIComponent(String(version ?? ''))}`;
    return 'https://nssurge.com/surge-ios-6/release-notes';
  }

  function zhDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return esc(iso || '');
    return `${Number(m[2])} 月 ${Number(m[3])} 日`;
  }

  // Beta 按日期聚合成「一天一卡」，卡内再按端分节
  function groupBetaByDate(posts) {
    const map = new Map();
    for (const p of posts) {
      const day = String(p.date || '');
      if (!map.has(day)) map.set(day, { date: day, secs: new Map(), notes: [] });
      const g = map.get(day);
      const sections = Array.isArray(p.sections) ? p.sections : [];
      if (sections.length) {
        for (const sec of sections) {
          const key = sec.platform || 'Engine';
          g.secs.set(key, (g.secs.get(key) || []).concat(sec.items || []));
        }
      } else {
        g.notes.push({ title: p.title || '', items: p.items || [] });
      }
    }
    return [...map.values()]
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .map((g) => ({ ...g, secs: [...g.secs.entries()], notes: g.notes }));
  }

  // 全部展开 / 全部折叠：按当前是否有未展开的卡片切换文案
  function syncExpandAll() {
    const btn = document.getElementById('surge-expand-all');
    if (!btn || !surgeBodyEl) return;
    const all = [...surgeBodyEl.querySelectorAll('details')];
    const allOpen = all.length > 0 && all.every((d) => d.open);
    btn.dataset.mode = allOpen ? 'close' : 'open';
    btn.textContent = allOpen ? '全部折叠' : '全部展开';
  }

  // ---- 更新日志卡片分享：与模块详情同一套 prepared message + shareMessage ----
  function surgeShareBtn(key) {
    if (!inTelegram || !supports('8.0')) return '';
    return `<button class="btn btn-sm btn-outline-primary surge-share" type="button" data-share-surge="${esc(key)}">${svgIcon('share-3', 'tabler-icon-sm')}<span>分享到聊天</span></button>`;
  }

  const surgeShareGet = (key) => preparedShareGet('surge:' + key);

  async function prefetchSurgeShare(key) {
    if (!hasVerifiedIdentity() || !inTelegram || !supports('8.0') || surgeShareUnavailable.has(key) || surgeSharePending.has(key)) return;
    const snapshot = takeIdentity();
    const q = new URLSearchParams();
    if (key.startsWith('s:')) {
      const [, platform, ...rest] = key.split(':');
      q.set('kind', 'stable');
      q.set('platform', platform);
      q.set('version', rest.join(':'));
    } else if (key.startsWith('b:')) {
      q.set('kind', 'beta');
      q.set('date', key.slice(2));
    } else {
      return;
    }
    surgeSharePending.add(key);
    surgeShareKeys.add(key);
    try {
      const resp = await fetch(`${apiBase}/share-surge?${q}`, { credentials: 'same-origin' });
      // 同 UID 重验也会推进 identityRequest：必须先校验快照，再决定是否把 401 视为会话过期。
      if (!identityStillValid(snapshot)) return;
      if (isAuthExpiredStatus(resp.status)) return;
      if (resp.status === 403) {
        surgeShareUnavailable.add(key);
        preparedShares.delete('surge:' + key);
        for (const btn of surgeBodyEl.querySelectorAll('[data-share-surge]')) {
          if (btn.getAttribute('data-share-surge') === key) btn.remove();
        }
        return;
      }
      if (!resp.ok) return;
      const d = await resp.json();
      if (d.id && identityStillValid(snapshot)) {
        preparedShares.set('surge:' + key, { id: d.id, exp: d.expirationDate || Math.floor(Date.now() / 1000) + 3600 });
      }
    } catch (_) { /* 预取失败不阻断渲染，点击时再试 */ }
    finally { if (snapshot.epoch === ownerEpoch) surgeSharePending.delete(key); }
  }

  function prefetchOpenSurgeShares() {
    if (!surgeBodyEl) return;
    for (const d of surgeBodyEl.querySelectorAll('details[open][data-share-key]')) {
      prefetchSurgeShare(d.getAttribute('data-share-key'));
    }
  }

  // startapp 深链落到具体卡片：正式版按版本、Beta 按日期；日志懒加载完成后仍会生效。
  function focusSurgeTarget() {
    if (!surgeDeepLink) return;
    const target = surgeDeepLink;
    surgeDeepLink = null;
    const sel = target.kind === 'stable'
      ? `details.surge-ver[data-version="${target.version}"]`
      : `details.surge-day[data-date="${target.date}"]`;
    const card = surgeBodyEl.querySelector(sel);
    if (!card) return;
    card.open = true;
    requestAnimationFrame(() => card.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  function applySurgeDeepLink(slug) {
    if (slug === 'surge') {
      surgeChannel = 'stable';
      surgePlatform = 'all';
    } else if (slug.startsWith('surge-b-')) {
      const date = slug.slice('surge-b-'.length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      surgeChannel = 'beta';
      surgeDate = date;
      surgeDeepLink = { kind: 'beta', date };
    } else if (slug.startsWith('surge-s-')) {
      const m = slug.slice('surge-s-'.length).match(/^(mac|ios|tvos)-(\d+(?:-\d+){1,3})$/);
      if (!m) return;
      surgeChannel = 'stable';
      surgePlatform = m[1];
      surgeDeepLink = { kind: 'stable', version: m[2].replace(/-/g, '.') };
    } else {
      return;
    }
    switchView('surge', true);
  }

  function latestDateShort(values) {
    let best = '';
    for (const raw of values) {
      const m = String(raw || '').match(/\d{4}-\d{2}-\d{2}/);
      if (m && m[0] > best) best = m[0];
    }
    return best ? best.slice(5) : '';
  }

  function renderSyncStatusBar() {
    const bar = document.getElementById('sync-status-bar');
    if (!bar) return;
    const ownDates = (Array.isArray(data) ? data : []).map((m) => m?.updated);

    let libState = 'is-loading';
    let libTime = '同步中';
    if (extLoadFailed) {
      libState = 'is-warn';
      libTime = '加载失败';
    } else if (extSnapshotStale) {
      libState = 'is-warn';
      libTime = '离线缓存';
    } else if (extLoaded) {
      libState = 'is-ok';
      const visible = extDirectoryItems();
      libTime = latestDateShort([...ownDates, ...visible.map((x) => x?.updatedAt)]) || `${visible.length} 项`;
    }

    let surgeState = 'is-loading';
    let surgeTime = '加载中';
    if (window.SURGE_LOG) {
      const log = window.SURGE_LOG || {};
      const betaDates = (Array.isArray(log.beta) ? log.beta : []).map((b) => b?.date);
      surgeState = 'is-ok';
      surgeTime = latestDateShort(betaDates) || '已就绪';
    }

    const pill = (state, label, time) =>
      `<span class="sync-pill ${state}"><span class="sync-dot" aria-hidden="true"></span><span class="sync-pill-label">${esc(label)}</span><span class="sync-pill-time">${esc(time)}</span></span>`;
    bar.innerHTML = pill(libState, '模块库', libTime) + pill(surgeState, 'Surge 日志', surgeTime);
  }

  function renderSurge() {
    if (!surgeBodyEl) return;
    renderSyncStatusBar();
    ensureShelfUpdatesContainer();
    syncShelfUpdatesPanel();
    ensureShelfExternalNames();
    if (!window.SURGE_LOG) {
      surgeBodyEl.innerHTML = '<div class="surge-empty">正在加载更新日志…</div>';
      ensureSurgeLog((err) => { if (!err) renderSurge(); });
      return;
    }
    const log = window.SURGE_LOG || {};
    const stable = Array.isArray(log.stable) ? log.stable : [];
    const beta = Array.isArray(log.beta) ? log.beta : [];


  for (const t of document.querySelectorAll('.surge-tab')) {
      t.setAttribute('aria-pressed', String(t.getAttribute('data-channel') === surgeChannel));
    }

    if (surgeChannel === 'stable') {
      const plats = stable.filter((p) => surgePlatform === 'all' || p.id === surgePlatform);
      const filter = `
        <div class="surge-toolbar">
          <div class="surge-filter" role="group" aria-label="按端筛选">
            ${[['all', '全部'], ['mac', 'Mac'], ['ios', 'iOS'], ['tvos', 'tvOS']].map(([k, label]) => `
              <button class="btn btn-sm surge-chip" type="button" data-platform="${k}"
                aria-pressed="${surgePlatform === k}">${label}</button>`).join('')}
          </div>
          <button class="btn btn-sm btn-outline-primary surge-all" type="button" id="surge-expand-all" data-mode="open">全部展开</button>
        </div>`;
      if (!plats.length) {
        surgeBodyEl.innerHTML = filter + '<div class="surge-empty">该端暂无正式版数据</div>';
        return;
      }
      surgeBodyEl.innerHTML = filter + plats.map((p) => `
        <div class="surge-plat">
          <div class="surge-plat-head">
            <span class="surge-plat-name">${esc(p.name ?? '')}</span>
            <span class="surge-plat-note">${p.versions.length} 个版本</span>
          </div>
          ${p.versions.map((v, i) => {
            const zh = v.itemsLang === 'zh' && Array.isArray(v.items) && v.items.length;
            const raw = Array.isArray(v.rawSections) ? v.rawSections : [];
            // 英文原文版本直接按官方布局展示；中文版本点是归纳版，官方原文收进「查看详情」
            const body = zh
              ? surgeItems(v.items, { plain: true }) +
                (raw.length ? `<button class="btn btn-sm btn-outline-primary surge-detail" type="button">查看详情（官方原文）</button>
                <div class="surge-raw" hidden>
                  <p class="surge-raw-tip">以下为 Surge 官方 Release Notes 原文</p>
                  ${surgeRawSections(raw)}
                </div>` : '')
              : surgeRawSections(raw);
            // 最新版本仅在内容较短时默认展开；长日志默认收起，避免一次铺开上万像素，仍可点开或全部展开。
            const rawWeight = raw.reduce((sum, section) => sum + JSON.stringify(section).length, 0) +
              (Array.isArray(v.items) ? JSON.stringify(v.items).length : 0);
            const autoOpen = i === 0 && rawWeight <= 1400;
            return `
            <details class="surge-ver card" data-version="${esc(v.version ?? '')}" data-share-key="s:${esc(p.id)}:${esc(v.version ?? '')}"${autoOpen ? ' open' : ''}>
              <summary>
                <span class="surge-ver-head">
                  <span class="surge-ver-no">v${esc(String(v.version ?? '').replace(/^v+/i, ''))}</span>
                  ${v.build ? `<span class="surge-ver-build">Build ${esc(v.build)}</span>` : ''}
                  ${v.beta ? '<span class="surge-ver-beta">Beta</span>' : ''}
                  ${v.tag ? `<span class="surge-ver-tag">${esc(v.tag)}</span>` : ''}
                </span>
                ${v.summary ? `<span class="surge-ver-summary">${esc(v.summary)}</span>` : (v.date ? `<span class="surge-ver-summary">${esc(v.date)}</span>` : '')}
                <span class="surge-ver-chev" aria-hidden="true">›</span>
              </summary>
              ${body}
              <a class="surge-official" href="${esc(officialUrl(p.id, v.version))}"
                 target="_blank" rel="noopener noreferrer">在 Surge 官网查看该版本 ›</a>
              ${v.source ? `<div class="surge-source">${esc(v.source)}</div>` : ''}
              <div class="surge-actions">
                ${surgeShareBtn(`s:${p.id}:${v.version}`)}
                <button class="btn btn-sm btn-outline-secondary surge-collapse" type="button">收起</button>
              </div>
            </details>`;
          }).join('')}
        </div>`).join('') +
        `<p class="surge-foot">正式版取自 Surge 官方 Release Notes；中文为归纳要点，可点「查看详情」看官方原文。<br>只收录 Surge 6.0 及之后的改动。</p>`;
      syncExpandAll();
      prefetchOpenSurgeShares();
      focusSurgeTarget();
      return;
    }

    // ---- Beta：一天一卡，只展开最新一天 ----
    const days = groupBetaByDate(beta);
    if (!days.length) {
      surgeBodyEl.innerHTML = '<div class="surge-empty">暂无 Beta 快讯（抓取需要联网）</div>';
      return;
    }
    const activeDate = surgeDate && days.some((d) => d.date === surgeDate) ? surgeDate : days[0].date;
    // 日历收进悬浮窗：平时只占一行，需要时点开选择
    surgeDaysCache = days;
    const picker = `
      <div class="surge-toolbar">
        <button class="btn btn-outline-secondary surge-pick" type="button" popovertarget="surge-cal-pop" id="surge-pick">
          <span class="surge-pick-text">
            <span class="surge-pick-date">${zhDate(activeDate)}</span>
            ${activeDate === days[0].date ? '<span class="surge-ver-tag">最新</span>' : ''}
          </span>
          <span class="surge-pick-ico" aria-hidden="true">选择日期 ›</span>
        </button>
        <button class="btn btn-sm btn-outline-primary surge-all" type="button" id="surge-expand-all" data-mode="open">全部展开</button>
      </div>
      <div id="surge-cal-pop" popover class="surge-cal-pop">${surgeCalendar(days, activeDate)}</div>`;
    surgeBodyEl.innerHTML = picker + days.map((d) => `
      <details class="surge-day card" data-date="${esc(d.date)}" data-share-key="b:${esc(d.date)}"${d.date === activeDate ? ' open' : ''}>
        <summary>
          <span class="surge-day-head">
            <span class="surge-day-date">${zhDate(d.date)}</span>
            ${d.date === days[0].date ? '<span class="surge-ver-tag">最新</span>' : ''}
          </span>
          <span class="surge-day-meta">${esc(betaDigest(d))}</span>
          <span class="surge-ver-chev" aria-hidden="true">›</span>
        </summary>
        ${d.secs.map(([k, items]) => surgeSection(k, items, 8)).join('')}
        ${d.notes.map((n) => `
          <div class="surge-sec">
            ${n.title ? `<div class="surge-h">${esc(n.title)}</div>` : ''}
            ${surgeItems(n.items)}
          </div>`).join('')}
        <div class="surge-actions">
          ${surgeShareBtn(`b:${d.date}`)}
          <button class="btn btn-sm btn-outline-secondary surge-collapse" type="button">收起</button>
        </div>
      </details>`).join('') +
      `<p class="surge-foot">Beta 快讯来自 Telegram 官方频道 @SurgeTestFlightFeed（自 Surge iOS 6 起），按日期聚合、同一天内按端分节。</p>`;
    syncExpandAll();
    prefetchOpenSurgeShares();
    focusSurgeTarget();

    // 深链 ?cal=1 直接展开日历（便于分享「按日期查看」的入口，也方便自查）
    if (new URLSearchParams(location.search).get('cal') === '1') {
      const pop = document.getElementById('surge-cal-pop');
      if (pop && pop.showPopover) pop.showPopover();
    }
  }

  if (surgeBodyEl) {
    // 展开卡片时预取分享卡片；也维护「全部展开/折叠」的文案
    surgeBodyEl.addEventListener('toggle', (e) => {
      const d = e.target.closest?.('details[data-share-key]');
      if (d && d.open && !surgeBulkToggle) prefetchSurgeShare(d.getAttribute('data-share-key'));
      syncExpandAll();
    }, true);
    surgeBodyEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-surge-retry]')) {
        surgeBodyEl.innerHTML = '<div class="surge-empty">正在重新加载更新日志…</div>';
        ensureSurgeLog((err) => { if (!err) renderSurge(); });
        return;
      }
      // 外链走 TG 的 openLink，WebView 里 target=_blank 常被拦
      const out = e.target.closest('.surge-official');
      if (out) {
        e.preventDefault();
        const href = out.getAttribute('href');
        const tg = window.Telegram && window.Telegram.WebApp;
        if (tg && tg.openLink) tg.openLink(href);
        else window.open(href, '_blank', 'noopener');
        return;
      }
      // 全部展开 / 全部折叠
      const allBtn = e.target.closest('#surge-expand-all');
      if (allBtn) {
        const close = allBtn.dataset.mode === 'close';
        surgeBulkToggle = true;
        surgeBodyEl.querySelectorAll('details').forEach((d) => { d.open = !close; });
        syncExpandAll();
        setTimeout(() => { surgeBulkToggle = false; }, 300);
        return;
      }
      // 更新日志卡片分享：prepared message 已预取时同步调用，保住点击手势
      const share = e.target.closest('[data-share-surge]');
      if (share) {
        e.preventDefault();
        const key = share.getAttribute('data-share-surge');
        if (!key) return;
        if (surgeShareUnavailable.has(key)) {
          toast('当前会话不支持分享');
          return;
        }
        const cached = surgeShareGet(key);
        if (!cached) {
          toast('分享准备中，请稍后重试');
          prefetchSurgeShare(key);
          return;
        }
        haptic('medium');
        try {
          tg.shareMessage(cached.id, (sent) => {
            if (sent) { haptic('notify'); toast('已分享'); }
          });
        } catch (_) {
          haptic('error');
          toast('分享失败，请稍后重试');
        }
        return;
      }

      // 卡片底部的收起：关掉并把卡片头部带回视野
      const colBtn = e.target.closest('.surge-collapse');
      if (colBtn) {
        const d = colBtn.closest('details');
        if (d) {
          d.open = false;
          d.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
        syncExpandAll();
        return;
      }
      // 老 WebView 不支持 popover 时的兜底
      const pick = e.target.closest('.surge-pick');
      if (pick && !('showPopover' in HTMLElement.prototype)) {
        const pop = document.getElementById('surge-cal-pop');
        if (pop) pop.classList.toggle('open');
        return;
      }
      // 日历翻月：只重绘悬浮窗内部，整页重渲染会把窗关掉
      const nav = e.target.closest('.cal-nav');
      if (nav) {
        surgeCalMonth = nav.getAttribute('data-cal');
        const pop = document.getElementById('surge-cal-pop');
        if (pop) {
          const active = surgeDate || (surgeDaysCache[0] || {}).date || '';
          pop.innerHTML = surgeCalendar(surgeDaysCache, active);
        }
        return;
      }
      // 日历选日期：展开当天并滚动过去
      const day = e.target.closest('.cal-day.has');
      if (day) {
        surgeDate = day.getAttribute('data-day');
        surgeCalMonth = surgeDate.slice(0, 7);
        haptic('selection');
        const pop = document.getElementById('surge-cal-pop');
        if (pop && pop.hidePopover) pop.hidePopover();
        renderSurge();
        const card = surgeBodyEl.querySelector(`.surge-day[data-date="${surgeDate}"]`);
        if (card) {
          card.open = true;
          card.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
        return;
      }
      // 正式版按端筛选
      const chip = e.target.closest('.surge-chip');
      if (chip) {
        const next = chip.getAttribute('data-platform');
        if (next && next !== surgePlatform) {
          surgePlatform = next;
          haptic('selection');
          renderSurge();
        }
        return;
      }
      // 查看官方原文
      const detailBtn = e.target.closest('.surge-detail');
      if (detailBtn) {
        const box = detailBtn.nextElementSibling;
        if (box && box.classList.contains('surge-raw')) {
          box.hidden = !box.hidden;
          detailBtn.textContent = box.hidden ? '查看详情' : '收起详情';
        }
        return;
      }
      const secMore = e.target.closest('.surge-more');
      if (secMore) {
        const hiddenList = secMore.previousElementSibling;
        if (hiddenList) {
          hiddenList.hidden = !hiddenList.hidden;
          secMore.textContent = hiddenList.hidden ? '展开其余要点' : '收起';
        }
        return;
      }
      const more = e.target.closest('.surge-beta-more');
      if (!more) return;
      const list = more.parentElement.querySelector('.surge-items');
      if (!list) return;
      const open = list.hidden;
      list.hidden = !open;
      more.textContent = open ? '收起要点' : '展开要点';
    });
  }
  for (const t of document.querySelectorAll('.surge-tab')) {
    t.addEventListener('click', () => {
      const next = t.getAttribute('data-channel');
      if (next === surgeChannel) return;
      surgeChannel = next;
      haptic('selection');
      renderSurge();
    });
  }

  const tideFavsEl = document.getElementById('tide-favs');
  if (tideFavsEl) tideFavsEl.addEventListener('click', () => openExplore({ kind: 'favs' }));
  // 其他区域的署名作者入口统一交给探索页，不在展示名上猜测身份。
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented) return;
    const author = e.target?.closest?.('[data-explore-author]');
    if (!author || author.closest('#explore')) return;
    e.preventDefault?.();
    openExplore({ author: author.getAttribute('data-explore-author') });
  });

  if (discoverEl) discoverEl.addEventListener('click', (e) => {
    const detail = e.target.closest('[data-detail]');
    if (detail) { openDetail(detail.getAttribute('data-detail')); return; }
    if (e.target.closest('[data-home-search]')) {
      if (window.__tideExplore && typeof window.__tideExplore.open === 'function') {
        window.__tideExplore.open({ kind: 'all' });
      }
      switchView('explore', false, { skipQuerySync: true, instant: true, focusSearch: true });
      return;
    }
    const topic = e.target.closest('[data-home-topic]');
    if (topic) {
      openExplore({ kind: 'topics', topic: topic.getAttribute('data-home-topic') });
      return;
    }
    const scene = e.target.closest('[data-home-scene]');
    if (scene) {
      const value = scene.getAttribute('data-home-scene');
      if (value === 'external') switchView('external');
      else openExplore({ kind: 'topics', topic: value || '去广告' });
      return;
    }
    const category = e.target.closest('[data-home-category]');
    if (category) {
      const value = category.getAttribute('data-home-category');
      if (value === '收藏') openExplore({ kind: 'favs' });
      else { switchView('lib'); selectCategory(value); }
      return;
    }
    const target = e.target.closest('[data-home-view]');
    if (target) {
      const value = target.getAttribute('data-home-view');
      if (value === 'explore') switchView('explore', false, { instant: true });
      else switchView(value);
    }
  });

  // 页面滚动快捷按钮。弹窗和输入期间由样式隐藏。
  function scrollJumpState(position, height, viewport) {
    const max = Math.max(0, height - viewport);
    const progress = max <= 0 ? 0 : position >= max - 4 ? 1 : Math.min(1, Math.max(0, position / max));
    return { up: position > 240, down: max > 240 && position < max - 4, progress };
  }

  function initScrollJumps() {
    const jumps = document.getElementById('scroll-jumps');
    if (!jumps) return;
    const up = jumps.querySelector('.scroll-jump-up');
    const down = jumps.querySelector('.scroll-jump-down');
    if (!up || !down) return;
    let frame = 0;
    function measure() {
      frame = 0;
      const root = document.scrollingElement || document.documentElement;
      const state = scrollJumpState(root.scrollTop, root.scrollHeight, root.clientHeight);
      up.hidden = !state.up;
      down.hidden = !state.down;
      jumps.hidden = !state.up && !state.down;
      up.style.setProperty('--jump-progress', String(state.progress * 100));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    function jump(bottom) {
      const root = document.scrollingElement || document.documentElement;
      window.scrollTo({ top: bottom ? root.scrollHeight : 0, behavior: reduceMotion?.matches ? 'auto' : 'smooth' });
    }
    up.addEventListener('click', () => jump(false));
    down.addEventListener('click', () => jump(true));
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(schedule);
      observer.observe(document.body);
    }
    measure();
  }
  initScrollJumps();

  // 底部 dock 导航：发现 / 模块 / 更新 / 我的
  const dock = document.getElementById('dock');
  if (dock) dock.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (!btn) return;
    const next = btn.getAttribute('data-view');
    if (next === view) {
      haptic('selection');
      if (next === 'explore' && window.__tideExplore && typeof window.__tideExplore.reset === 'function') {
        window.__tideExplore.reset();
        window.__tideExplore.syncURL?.(false);
      }
      window.scrollTo({ top: 0, behavior: reduceMotion?.matches ? 'auto' : 'smooth' });
      return;
    }
    switchView(next);
  });

  // 移动 WebView 的软件键盘会缩小视口；输入期间隐藏 dock，避免盖住搜索框与候选。
  function editableFocused() {
    const el = document.activeElement;
    return Boolean(el && el.matches('input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]), textarea, select') && !el.disabled && !el.readOnly);
  }
  function syncTypingState() {
    const typing = editableFocused();
    document.body.classList.toggle('typing', typing);
    if (dock) dock.inert = typing;
  }
  document.addEventListener('focusin', syncTypingState);
  document.addEventListener('focusout', () => requestAnimationFrame(syncTypingState));

  let profileExtensionContext = null;
  let profileExtensionMounted = [];

  // 深链：?view=explore&kind=topic... / ?view=surge&channel=beta 直接落到指定视图与通道（非法值忽略）
  {
    const q = new URLSearchParams(location.search);
    const want = q.get('view');
    const ch = q.get('channel');
    if (ch === 'beta' || ch === 'stable') surgeChannel = ch;
    if (want && VIEWS.has(want) && want !== 'me') {
      if (want === 'explore') {
        const api = window.__tideExplore;
        const saved = history.state && typeof history.state === 'object' && history.state.view === 'explore'
          ? history.state : null;
        let restored = null;
        if (api && typeof api.applyParams === 'function') restored = api.applyParams(q, saved);
        switchView(want, true, { skipQuerySync: true, skipURL: true });
        if (api) {
          if (typeof restored === 'number' && typeof api.restoreScroll === 'function') {
            api.restoreScroll(restored);
          } else if (restored === null && typeof api.syncURL === 'function') {
            api.syncURL(true);
          }
        }
      } else if (want === 'lib') {
        applyLibraryURL(q);
        switchView(want, true, { skipQuerySync: true, skipURL: true });
      } else if (want === 'external') {
        const restored = applyExternalURL(history.state);
        switchView(want, true, { skipQuerySync: true, skipURL: true });
        if (typeof restored === 'number') requestAnimationFrame(() => window.scrollTo(0, restored));
      } else {
        switchView(want, true);
      }
    }
  }
  function applyLibraryURL(params = new URLSearchParams(location.search)) {
    const catRaw = params.get('cat');
    const legacyFavCategory = catRaw === '收藏';
    if (params.has('q')) {
      searchQuery = params.get('q') || '';
      if (libSearchEl) libSearchEl.value = searchQuery;
    }
    if (params.has('status')) {
      const statusRaw = params.get('status');
      statusFilter = STATUS_FILTER_KEYS.includes(statusRaw) ? statusRaw : 'all';
    } else if (legacyFavCategory) {
      statusFilter = 'favs';
    }
    if (params.has('cat')) {
      current = catRaw && ['全部', ...categories].includes(catRaw) ? catRaw : '全部';
    }
    if (params.has('filter')) {
      const filterRaw = params.get('filter');
      quickFilter = ['mitm', 'script', 'params'].includes(filterRaw) ? filterRaw : 'all';
    }
    if (params.has('sort')) {
      listSort = params.get('sort') === 'recent' ? 'recent' : 'category';
    }
    renderTabs();
    renderList();
  }
  window.addEventListener('popstate', (event) => {
    const params = new URL(location.href).searchParams;
    const stateView = event.state?.view;
    const urlView = params.get('view');
    if (urlView === 'console') return;
    const want = VIEWS.has(stateView) ? stateView : urlView;
    const target = want && VIEWS.has(want) ? want : 'home';
    let exploreScroll = null;
    let externalScroll = null;
    if (target === 'external') externalScroll = applyExternalURL(event.state);
    else if (target === 'lib') applyLibraryURL(params);
    else if (target === 'explore' && window.__tideExplore && typeof window.__tideExplore.applyParams === 'function') {
      const saved = event.state && typeof event.state === 'object' && event.state.view === 'explore'
        ? event.state : null;
      const restored = window.__tideExplore.applyParams(params, saved);
      if (typeof restored === 'number') exploreScroll = restored;
    }
    switchView(target, true, { skipQuerySync: true, skipURL: true, restoreHistory: true });
    if (target === 'explore' && exploreScroll !== null) {
      const api = window.__tideExplore;
      if (api && typeof api.restoreScroll === 'function') api.restoreScroll(exploreScroll);
      else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => window.scrollTo(0, exploreScroll));
    }
    if (target === 'external' && externalScroll !== null) {
      requestAnimationFrame(() => window.scrollTo(0, externalScroll));
    }
  });

  // ---- Profile 扩展位：通用挂载生命周期 ----
  // 扩展脚本在 app.js 之后按固定顺序加载，通过 window.KolaFlowProfile.register 注册：
  //   { id, mount({ slot, me, role }), unmount({ slot, me, role }) }
  // 每次 Profile 重绘前先卸载旧挂载并清空 slot，再调用 mount；离开「我的」或身份变化
  // 重绘同样触发卸载。重复渲染不会重复挂载，扩展异常不得影响主导航。
  const profileExtensions = [];

  function unmountProfileExtensions() {
    if (!profileExtensionMounted.length) return;
    const context = profileExtensionContext;
    const mounted = profileExtensionMounted;
    profileExtensionMounted = [];
    profileExtensionContext = null;
    for (const ext of mounted.slice().reverse()) {
      try { ext.unmount(context); } catch (_) { /* 扩展清理失败不阻断主流程 */ }
    }
  }

  function mountProfileExtensions(slot, me) {
    unmountProfileExtensions();
    if (!slot) return;
    slot.innerHTML = '';
    const context = { slot, element: slot, me: me || {}, role: me && me.role ? me.role : 'user' };
    profileExtensionContext = context;
    for (const ext of profileExtensions.slice()) {
      try {
        ext.mount(context);
        profileExtensionMounted.push(ext);
      } catch (_) { /* 单个扩展失败不影响其他扩展与页面 */ }
    }
  }

  const profileExtensionApi = {
    register(extension) {
      if (!extension || typeof extension !== 'object' || typeof extension.id !== 'string' ||
          !extension.id.trim() || typeof extension.mount !== 'function' || typeof extension.unmount !== 'function') {
        throw new TypeError('profile extension requires id, mount and unmount');
      }
      const id = extension.id.trim();
      if (profileExtensions.some((item) => item.id === id)) throw new Error('duplicate profile extension: ' + id);
      const entry = { id, mount: extension.mount, unmount: extension.unmount };
      profileExtensions.push(entry);
      return () => {
        const index = profileExtensions.indexOf(entry);
        if (index >= 0) profileExtensions.splice(index, 1);
        const mountedIndex = profileExtensionMounted.indexOf(entry);
        if (mountedIndex >= 0) {
          profileExtensionMounted.splice(mountedIndex, 1);
          try { entry.unmount(profileExtensionContext); } catch (_) { /* 忽略 */ }
        }
      };
    },
    list: () => profileExtensions.map((item) => item.id),
  };
  window.KolaFlowProfile = profileExtensionApi;

  function renderProfile() {
    unmountProfileExtensions();
    const me = lastMe || {};
    const name = me.name || (me.username ? '@' + me.username : 'Telegram 用户');
    const sub = [me.username ? '@' + me.username : '', me.uid ? 'ID ' + me.uid : ''].filter(Boolean).join(' · ');
    const version = String(window.APP_VERSION || '?');
    const identityOk = hasVerifiedIdentity();
    const shelf = shelfState();
    const shelfOn = shelf.enabled !== false;
    const roleLabel = identityOk && ['admin', 'user'].includes(me.role)
      ? (me.role === 'admin' ? '管理员' : '普通用户')
      : '身份未确认';
    const selfFav = activeFavoriteCount();
    const extFav = shelfOn ? shelf.ids('externalFavs').length : 0;
    const followingCount = shelfOn ? shelf.ids('following').length : 0;
    const authorCount = shelfOn ? shelf.ids('authors').length : 0;
    const historyCount = shelfOn ? shelf.ids('history').length : 0;
    const updateCount = shelfOn ? shelf.ids('updates').length : 0;
    const entryRow = (kind, icon, title, desc, side = '') => `
      <button class="shelf-row" type="button" data-entry="${esc(kind)}">
        <span class="shelf-row-icon" aria-hidden="true">${svgIcon(icon)}</span>
        <span class="shelf-row-copy"><b>${esc(title)}</b><small>${esc(desc)}</small></span>
        <span class="shelf-row-side">${side}${svgIcon('chevron-right', 'tabler-icon-sm')}</span>
      </button>`;
    const el = document.getElementById('profile');
    el.innerHTML = `
      <div class="profile-head card">
        <div class="profile-top">
          <button class="btn btn-icon btn-ghost-secondary profile-back" id="profile-back" type="button" aria-label="返回模块库">${svgIcon('chevron-left')}</button>
          <span class="profile-badge">${esc(permissionMessage())}</span>
        </div>
        ${renderMembershipCard(me, identityOk, whitelisted, false)}
        <div class="shelf-stats" role="group" aria-label="个人空间统计">
          <div class="shelf-stat"><span>收藏</span><b data-shelf-count="favs">${selfFav + extFav}</b></div>
          <div class="shelf-stat"><span>关注模块</span><b data-shelf-count="following">${followingCount}</b></div>
          <div class="shelf-stat"><span>关注作者</span><b data-shelf-count="authors">${authorCount}</b></div>
          <div class="shelf-stat"><span>最近浏览</span><b data-shelf-count="history">${historyCount}</b></div>
        </div>
        ${shelfOn ? '' : '<p class="shelf-hint">身份确认后可收藏、关注并保存最近浏览；记录只保存在当前设备与当前账号，不会上传。</p>'}
      </div>
      <nav class="shelf-card shelf-gem-list" aria-label="收藏与关注">
        <div class="shelf-section-head"><h3 class="shelf-section-title">收藏与关注</h3></div>
        ${entryRow('favs', 'bookmark', '我的收藏', (selfFav + extFav) ? `已收藏 ${selfFav + extFav} 个模块` : '点击书签即可收藏常用模块', `<span data-shelf-count="favs">${selfFav + extFav}</span>`)}
        ${entryRow('following', 'heart', '关注模块', updateCount ? `${updateCount} 个已关注模块有版本变化` : '按稳定 ID 记录上次查看版本', `<span data-shelf-count="following">${followingCount}</span>`)}
        ${entryRow('authorsFollowed', 'users', '关注作者', '按作者署名分组，不视为已认证用户', `<span data-shelf-count="authors">${authorCount}</span>`)}
        ${entryRow('updates', 'refresh', '版本更新', updateCount ? `${updateCount} 个关注模块有更新` : '暂无版本变化', `<span data-shelf-count="updates">${updateCount}</span>`)}
        ${entryRow('history', 'clock', '最近浏览', '仅记录成功打开的模块', `<span data-shelf-count="history">${historyCount}</span>`)}
      </nav>
      <section class="shelf-card" aria-labelledby="profile-following-title">
        <div class="shelf-section-head">
          <h3 class="shelf-section-title" id="profile-following-title">关注的模块</h3>
          <button class="shelf-link" type="button" data-entry="following">全部 ${svgIcon('chevron-right', 'tabler-icon-sm')}</button>
        </div>
        <div id="profile-following-list">${profileFollowingMarkup()}</div>
      </section>
      <section class="shelf-card" aria-labelledby="profile-authors-title">
        <div class="shelf-section-head">
          <h3 class="shelf-section-title" id="profile-authors-title">关注的作者</h3>
          <button class="shelf-link" type="button" data-entry="authorsFollowed">全部 ${svgIcon('chevron-right', 'tabler-icon-sm')}</button>
        </div>
        <div id="profile-authors-list">${profileAuthorsMarkup()}</div>
      </section>
      <section class="shelf-card" aria-labelledby="profile-history-title">
        <div class="shelf-section-head">
          <h3 class="shelf-section-title" id="profile-history-title">最近浏览</h3>
          <button class="shelf-clear" type="button" data-shelf-clear-history${historyCount ? '' : ' disabled'}>清除记录</button>
        </div>
        <div id="profile-history-list">${profileHistoryMarkup()}</div>
      </section>
      ${identityOk && whitelisted
        ? `<details class="profile-card card profile-perm-fold">
            <summary class="profile-perm-summary"><span class="profile-perm-ok">${svgIcon('check', 'tabler-icon-sm')}会员权限已全部激活</span><span class="profile-perm-toggle">展开明细</span></summary>
            ${permRows()}
            <p class="modal-desc copy-hint">已解锁：导入 Surge 与复制链接可用。</p>
          </details>`
        : `<div class="profile-card card">
            <h3>权限状态</h3>
            ${identityOk ? permRows() : ''}
            <button class="btn btn-primary" id="profile-join" type="button">查看权限状态</button>
          </div>`}
      <div class="profile-card card" hidden aria-hidden="true">
        <h3>控制台</h3>
        <button class="btn btn-outline-secondary console-entry" id="user-console-entry" type="button"
          aria-label="打开用户控制台">
          ${svgIcon('activity')}
          <span><b>用户控制台</b><small>查看当前账号与小程序状态</small></span>
          <span class="chev" aria-hidden="true">${svgIcon('chevron-right')}</span>
        </button>
        ${inTelegram && supports('8.0') && typeof tg.addToHomeScreen === 'function' ? `
        <button class="btn btn-outline-secondary console-entry" id="home-screen-entry" type="button"
          aria-label="添加到主屏幕">
          ${svgIcon('device-mobile')}
          <span><b id="home-screen-title">添加到主屏幕</b><small id="home-screen-sub">从桌面快捷直达 KolaFlow</small></span>
          <span class="chev" aria-hidden="true">${svgIcon('chevron-right')}</span>
        </button>` : ''}
      </div>
      <div id="profile-extension-slot" class="profile-extension-slot" data-profile-slot></div>
      <nav class="shelf-card" aria-label="帮助与关于">
        <div class="shelf-section-head"><h3 class="shelf-section-title">帮助与关于</h3></div>
        ${entryRow('help', 'info-circle', '帮助与安装指引', '身份、会员与模块导入说明')}
        ${entryRow('changelog', 'file-text', '小程序更新日志', `当前版本 v${version} · Tide 潮汐`)}
        ${entryRow('about', 'sparkles', '关于 KolaFlow', `版本 v${version} · 数据与权限说明`)}
      </nav>`;
    if (supports('8.0') && typeof tg.checkHomeScreenStatus === 'function') {
      try {
        tg.checkHomeScreenStatus((status) => {
          const entry = document.getElementById('home-screen-entry');
          const title = document.getElementById('home-screen-title');
          const sub = document.getElementById('home-screen-sub');
          if (!entry || !title || !sub) return;
          if (status === 'unsupported') {
            entry.hidden = true;
          } else if (status === 'added') {
            title.textContent = '已添加到主屏幕';
            sub.textContent = '可从设备桌面直接打开 KolaFlow';
          }
        });
      } catch (_) { /* 旧客户端忽略 */ }
    }
    const img = document.getElementById('profile-avatar');
    const initial = document.getElementById('profile-initial');
    if (img && initial) {
      const fallback = () => { img.hidden = true; initial.hidden = false; };
      img.onerror = fallback;
      if (me.photo) {
        img.src = me.photo;
        img.hidden = false;
      } else {
        fallback();
      }
    }
    ensureShelfExternalNames();
    mountProfileExtensions(document.getElementById('profile-extension-slot'), me);
  }

  function openHelpGuide() {
    haptic('light');
    detailModule = null;
    clearModalIcon();
    modalTitle.textContent = '帮助与安装指引';
    modalSub.textContent = `Mini App v${esc(String(window.APP_VERSION || '?'))} · Tide 潮汐`;
    modalBody.innerHTML = `
      <div class="modal-section card">
        <ol class="shelf-help-list">
          <li>在 Telegram 内打开小程序，等待身份与会员状态确认；浏览对所有 Telegram 用户开放。</li>
          <li>打开任意模块详情可查看声明与说明；导入 Surge 前请核对脚本与 MITM 范围。</li>
          <li>受保护模块的导入与复制需加入讨论群、关注频道并启动 bot 后解锁。</li>
          <li>收藏、关注与最近浏览保存在当前设备当前账号，不会上传；原有偏好同步保持不变。</li>
        </ol>
        <div class="shelf-note">本页不显示任何登录凭据。若会话过期，请重新验证或从机器人重新打开小程序。</div>
        <button class="btn btn-outline-secondary" id="help-perm" type="button" style="margin-top:10px">查看权限状态</button>
      </div>`;
    openModal();
    const permBtn = document.getElementById('help-perm');
    if (permBtn) permBtn.addEventListener('click', openPermModal);
  }

  function openAbout() {
    haptic('light');
    detailModule = null;
    clearModalIcon();
    const version = String(window.APP_VERSION || '?');
    modalTitle.textContent = '关于 KolaFlow';
    modalSub.textContent = `Mini App v${esc(version)} · Tide 潮汐`;
    const totalModules = activeModules.length + extDirectoryItems().length;
    modalBody.innerHTML = `
      <div class="modal-section card">
        <p class="modal-desc">KolaFlow 是面向 Surge 用户的统一模块工作台，支持搜索、筛选、收藏与一键转交 Surge。</p>
        <p class="modal-desc">浏览对所有 Telegram 用户开放；部分受保护模块的导入与复制需加入讨论群、关注频道并启动 bot 后解锁。会员状态与账号角色均以服务端返回为准。</p>
        <div class="shelf-info-grid">
          <div class="shelf-info-row"><span>小程序版本</span><b>v${esc(version)} · Tide 潮汐</b></div>
          <div class="shelf-info-row"><span>数据版本</span><b>${esc(String(window.MODULES_BUILD || '未提供'))}</b></div>
          <div class="shelf-info-row"><span>当前模块数</span><b>${extAll.length ? `共 ${totalModules} 个` : `已载入 ${activeModules.length} 个`}</b></div>
          <div class="shelf-info-row"><span>本地数据</span><b>仅收藏、关注与最近浏览，存于当前设备当前账号</b></div>
        </div>
        <p class="shelf-note">关注作者按署名分组，不代表平台认证；导入前请核对脚本与 MITM 范围。此处不显示登录凭据。</p>
        <div class="btn-list" style="margin-top:10px">
          <button class="btn btn-outline-secondary" id="about-help" type="button">帮助与安装指引</button>
          ${hasVerifiedIdentity() ? '<button class="btn btn-outline-secondary" id="about-perm" type="button">查看权限状态</button>' : ''}
          ${links.channel ? '<button class="btn btn-primary" id="about-channel" type="button">关注发布频道</button>' : ''}
        </div>
      </div>`;
    openModal();
    const ch = document.getElementById('about-channel');
    if (ch) ch.addEventListener('click', () => openExternal(links.channel));
    const help = document.getElementById('about-help');
    if (help) help.addEventListener('click', openHelpGuide);
    const perm = document.getElementById('about-perm');
    if (perm) perm.addEventListener('click', openPermModal);
  }

  // 小程序更新日志仅保留手动入口；版本变化静默记录，不自动弹窗。
  document.getElementById('app-changelog')?.addEventListener('click', openAppChangelog);

  function changelogBadge(items) {
    const text = (Array.isArray(items) ? items : []).join(' ');
    if (/修复|解决|回退|兜底|崩溃|异常|报错|遮挡|溢出/.test(text)) return '<span class="ver-kind is-fix">修复</span>';
    if (/新增|引入|建立|补齐|上线|支持|接入|升级|落地/.test(text)) return '<span class="ver-kind is-feat">新增</span>';
    return '<span class="ver-kind is-opt">优化</span>';
  }

  function openAppChangelog() {
    haptic('light');
    detailModule = null;
    clearModalIcon();
    modal.classList.remove('is-condensed');
    modalTitle.textContent = '小程序更新日志';
    modalSub.textContent = `KolaFlow Mini App · 当前版本 v${esc(String(window.APP_VERSION || '?'))} · Tide 潮汐`;
    const list = Array.isArray(window.APP_CHANGELOG) ? window.APP_CHANGELOG : [];
    const blocks = list.map((v, i) => `
      <div class="ver-block${i === 0 ? ' is-latest' : ''}">
        <span class="ver-node" aria-hidden="true"></span>
        <div class="ver-head">
          <span class="ver-tag">v${esc(String(v.version || '').replace(/^v+/i, ''))}</span>
          ${changelogBadge(v.items)}
          ${i === 0 ? '<span class="ver-latest">当前</span>' : ''}
          <span class="ver-date">${esc(v.date || '')}</span>
        </div>
        <ul class="ver-items">${(v.items || []).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
      </div>`).join('');
    modalBody.innerHTML = `
      <div class="modal-section card">
        <p class="modal-desc">小程序每次功能变动都会递增版本并记录在此；版本号读取当前构建（v${esc(String(window.APP_VERSION || '?'))} · Tide 潮汐）。</p>
        <div class="ver-timeline">${blocks || '<p class="modal-desc">暂无版本记录</p>'}</div>
      </div>`;
    openModal();
  }

  document.getElementById('profile').addEventListener('click', (e) => {
    if (e.target.closest('#home-screen-entry')) {
      haptic('medium');
      try {
        if (typeof tg.addToHomeScreen === 'function') tg.addToHomeScreen();
      } catch (_) {
        toast('当前客户端暂不支持添加到主屏幕');
      }
      return;
    }
    if (e.target.closest('#user-console-entry')) {
      const url = new URL(location.href);
      url.searchParams.set('view', 'console');
      haptic('selection');
      history.pushState({ ...(history.state || {}), view: 'console', kolaflowConsole: true }, '', url);
      window.dispatchEvent(new CustomEvent('kolaflow:open-console'));
      return;
    }
    if (e.target.closest('#profile-back')) { switchView(lastCatalogView); return; }
    const open = e.target.closest('[data-open]');
    if (open) {
      const key = open.getAttribute('data-open');
      const url = key === 'group' ? links.group : key === 'channel' ? links.channel : links.bot;
      if (url) { haptic('light'); openExternal(url); }
      return;
    }
    const join = e.target.closest('[data-join]');
    if (join) {
      const key = join.getAttribute('data-join');
      const url = key === 'group' ? links.group : key === 'channel' ? links.channel : links.bot;
      if (url) { haptic('medium'); openExternal(url); }
      return;
    }
    if (e.target.closest('#profile-join') || e.target.closest('[data-drawer-perm]')) { openPermModal(); return; }
    const entry = e.target.closest('[data-entry]');
    if (entry) {
      const kind = entry.getAttribute('data-entry');
      if (kind === 'favs') { if (!shelfOpenExplore({ kind: 'favs' })) toast('浏览页暂不可用'); }
      else if (kind === 'following') { if (!shelfOpenExplore({ kind: 'following' })) toast('浏览页暂不可用'); }
      else if (kind === 'authorsFollowed') { if (!shelfOpenExplore({ kind: 'authorsFollowed' })) toast('浏览页暂不可用'); }
      else if (kind === 'history') { if (!shelfOpenExplore({ kind: 'history' })) toast('浏览页暂不可用'); }
      else if (kind === 'updates') { if (!shelfOpenExplore({ kind: 'updates' })) toast('浏览页暂不可用'); }
      else if (kind === 'external') { switchView('external'); }
      else if (kind === 'help') { openHelpGuide(); }
      else if (kind === 'about') { openAbout(); }
      else if (kind === 'changelog') { openAppChangelog(); }
    }
  });

  // /me 是身份与会员状态的单一真源；客户端只读到 Telegram 用户信息不算确认。
  function applyIdentityState(next, me = null) {
    if (next !== 'member' && next !== 'nonmember') invalidateLinkCopy();
    if (next === 'nonmember' && copyJob?.kind === 'own') invalidateLinkCopy();
    identityState = next;
    whitelisted = next === 'member';
    lastMe = verifiedUid && me && String(me.uid ?? '') === verifiedUid ? me : null;
    member = next === 'member' || next === 'nonmember' ? lastMe?.member || null : null;
    window.__kolaflowMe = lastMe;
    const badge = document.getElementById('role-badge');
    const role = hasVerifiedIdentity() && ['admin', 'user'].includes(me?.role) ? me.role : null;
    badge.hidden = !role;
    badge.dataset.role = role || 'unknown';
    badge.textContent = role === 'admin' ? '管理员' : role === 'user' ? '普通用户' : '';
    badge.setAttribute('aria-label', role ? '当前身份：' + badge.textContent : '身份未确认');

    const who = document.getElementById('who');
    const name = lastMe?.name || (lastMe?.username ? '@' + lastMe.username : '');
    if (who) {
      who.hidden = false;
      document.getElementById('who-name').textContent = name || '菜单';
      const img = document.getElementById('who-avatar');
      const initial = document.getElementById('who-initial');
      initial.textContent = name ? name.trim().charAt(0).toUpperCase() : 'U';
      const fallback = () => { img.hidden = true; initial.hidden = false; };
      img.onerror = fallback;
      if (me?.photo) { img.src = me.photo; img.hidden = false; initial.hidden = true; }
      else fallback();
    }

    syncPermBanner();
    for (const button of document.querySelectorAll('[data-ext-install-id], [data-ext-copy-id]')) {
      button.disabled = !hasVerifiedIdentity();
    }
    renderTabs();
    renderList();
    refreshShelfViews();
    syncButtons();
    if (view === 'me') renderProfile();
    if (!whitelisted) {
      dismissConfigDialog();
      if (detailData) detailData = toDisplayDetail(detailData);
    }
    if (modal.open && detailModule && detailData) {
      if (!whitelisted) renderDetailData(detailModule, detailData, false);
    } else if (modal.open && modalBody.innerHTML.includes('id="perm-refresh"')) {
      renderPermissionModal();
    }
    publishIdentity(next === 'checking');
  }

  async function loadIdentity(refresh = false) {
    if (sessionExpired) return 'expired';
    if (publicCatalogDemo) {
      await Promise.resolve();
      applyIdentityState('unknown');
      mountPublicDemoBanner();
      return 'unknown';
    }
    const request = ++identityRequest;
    applyIdentityState('checking');
    try {
      const path = refresh ? '/me?refresh=1' : '/me';
      const r = await fetch(apiBase + path, apiFetchOptions());
      if (request !== identityRequest) return;
      if (isAuthExpiredStatus(r.status)) return 'expired';
      if (!r.ok) throw new Error('identity unavailable');
      const me = await r.json();
      if (request !== identityRequest || sessionExpired) return;
      // Telegram initData 的用户与 /me 不一致时明确过期，绝不复用上一会话身份。
      const telegramUid = inTelegram ? String(tg.initDataUnsafe?.user?.id ?? '') : '';
      if (telegramUid && String(me?.uid ?? '') !== telegramUid) {
        showSessionExpired();
        return 'expired';
      }
      const ownerChanged = setVerifiedUid(me);
      const next = membershipState(verifiedUid, me);
      if (ownerChanged && verifiedUid) {
        if (useCloud) void tgStorageCall(tg.CloudStorage, 'removeItems', [prefNames]);
        prefsReady = restoreScopedPreferences();
      }
      applyIdentityState(next, me);
      restartExtConfigAfterIdentity();
      if (next === 'member' && modal.open && detailModule && (!detailData || !detailData.config)) {
        const module = detailModule;
        const detailEpoch = ownerEpoch;
        const currentRequest = detailRequest;
        const snapshot = { epoch: detailEpoch, request: identityRequest, uid: verifiedUid };
        try {
          const fresh = await fetchDetail(module, snapshot, 'view');
          if (request === identityRequest && currentRequest === detailRequest && identityStillValid(snapshot, true) &&
              modal.open && detailModule === module && whitelisted) {
            cacheSet(detailCacheKey(module), detailEpoch, fresh);
            renderDetailData(module, fresh, false);
          }
        } catch { /* 不使用旧配置 */ }
      }
      return next;
    } catch {
      if (request !== identityRequest || sessionExpired) return;
      applyIdentityState('failed');
      restartExtConfigAfterIdentity();
      return 'failed';
    }
  }

  renderTabs();
  renderList();
  renderHome();
  syncButtons();
  const updatesVersion = document.getElementById('updates-version');
  if (updatesVersion) updatesVersion.textContent = `v${window.APP_VERSION || '?'}`;
  clearUnownedLocalData();
  identityReady = loadIdentity();

  // Telegram 的 startapp 仅接受字母、数字、_ 和 -。外部稳定 ID 含冒号，
  // 使用 ext_ 加无填充 base64url，浏览器也接受直接传入的模块 ID。
  function externalStartId(value) {
    if (typeof value !== 'string' || value.length > 512) return '';
    let id = value;
    if (value.startsWith('ext_')) {
      const payload = value.slice(4);
      if (!/^[A-Za-z0-9_-]+$/.test(payload)) return '';
      try {
        id = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
        if (btoa(id).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== payload) return '';
      } catch { return ''; }
    }
    return EXT_ID_RE.test(id) && id.indexOf(':') <= 48 ? id : '';
  }

  async function openExternalStart(id) {
    await identityReady;
    if (!hasVerifiedIdentity()) return;
    const identity = takeIdentity();
    await (extLoadPromise || ensureExternalLoaded());
    if (!identityStillValid(identity) || extSnapshotStale || modal.open || extDetailEl.open) return;
    const item = shelfExternalModule(id);
    if (item) openExtDetail(item, null, { requestedId: id });
  }

  // 保留自研 slug 与 Surge 日志入口。外部深链只打开核对详情，不自动转交。
  const startSlug = (inTelegram && tg.initDataUnsafe?.start_param)
    || new URLSearchParams(location.search).get('tgWebAppStartParam') || '';
  if (typeof startSlug === 'string' && startSlug) {
    if (startSlug === 'surge' || startSlug.startsWith('surge-s-') || startSlug.startsWith('surge-b-')) {
      applySurgeDeepLink(startSlug);
    } else {
      const target = data.find((m) => m.slug === startSlug);
      if (target) openDetail(readKey(target));
      else {
        const id = externalStartId(startSlug);
        if (id) void openExternalStart(id);
      }
    }
  }

  // 偏好异步回填：先按默认值渲染保证首屏，CloudStorage 到达后按需重渲染。
  async function restoreScopedPreferences() {
    const uid = verifiedUid;
    if (!uid) return;
    const epoch = ownerEpoch;
    const startVersions = Object.fromEntries(prefNames.map((key) => [key, prefVersion(uid, key)]));
    const values = await readScopedPrefs(prefNames, uid, epoch);
    if (!values || epoch !== ownerEpoch || verifiedUid !== uid) return;
    const unchanged = (key) => epoch === ownerEpoch && verifiedUid === uid && prefVersion(uid, key) === startVersions[key];
    const [tabRaw, favsRaw, seenRaw, viewRaw, seenVerRaw] = values;
    let changed = false;
    if (unchanged('tab') && !hasURLCategory && tabRaw) {
      if (tabRaw === '收藏') {
        if (!hasURLStatus && statusFilter !== 'favs') {
          statusFilter = 'favs';
          changed = true;
        }
      } else if (['全部', ...categories].includes(tabRaw) && tabRaw !== current) {
        current = tabRaw;
        changed = true;
      }
    }
    // 收藏与已读都迁移到稳定 ID；仅在唯一映射且无歧义时改写，否则保留安全降级。
    // 读取期间用户已改动的键不再用延迟云回包覆盖。
    if (unchanged('favs')) {
      try {
        const f = JSON.parse(favsRaw ?? '[]');
        if (Array.isArray(f)) {
          const migrated = migrateModuleFavorites(data, f);
          favs = new Set(migrated);
          changed = true;
          if (favsRaw !== null && JSON.stringify(migrated) !== JSON.stringify(f)) {
            prefs.set('favs', JSON.stringify(migrated));
          }
        }
      } catch { /* 损坏数据按空处理 */ }
    }
    if (unchanged('seen')) {
      try {
        const s = JSON.parse(seenRaw ?? '{}');
        if (s && typeof s === 'object' && !Array.isArray(s)) {
          const migrated = migrateModuleReads(data, s);
          seen = migrated;
          changed = true;
          if (seenRaw !== null && JSON.stringify(migrated) !== JSON.stringify(s)) {
            prefs.set('seen', JSON.stringify(migrated));
          }
        }
      } catch { /* 损坏数据按空处理 */ }
    }
    migrateDetailCacheKeys(data, verifiedUid, String(window.MODULES_BUILD || window.APP_VERSION || ''));
    if (changed) {
      renderTabs();
      renderList();
      renderHome();
    }

    // Luma 落地页固定为「发现」；URL 深链仍可直达模块、外部库与更新日志。
    if (unchanged('view') && viewRaw === 'me') prefs.set('view', 'home');

    const curVer = String(window.APP_VERSION || '');
    if (unchanged('seenVersion') && curVer && seenVerRaw !== curVer) {
      // 版本升级保持静默：只记录已见版本，不自动弹窗或打断操作；完整日志由用户手动打开。
      prefs.set('seenVersion', curVer);
    }
  }

  // 详情 Sheet 滚动时将头部图标与副标题收缩为紧凑吸顶缩略栏（滞回阈值避免布局高度变化导致来回震荡）。
  if (modalBody && modal) {
    let condensed = false;
    modalBody.addEventListener('scroll', () => {
      const top = modalBody.scrollTop;
      const next = condensed ? top > 12 : top > 56;
      if (next !== condensed) {
        condensed = next;
        modal.classList.toggle('is-condensed', next);
      }
    }, { passive: true });
    modal.addEventListener('close', () => {
      condensed = false;
      modal.classList.remove('is-condensed', 'is-dragging');
      modal.style.removeProperty('--sheet-rise');
      modalBody.scrollTop = 0;
    });

    // 详情 Sheet 头部下拉手势关闭（兼容 iOS 原生抽屉手感，不影响正文正常滚动）。
    const modalHeadEl = modal.querySelector('.modal-head');
    if (modalHeadEl) {
      let dragStartY = 0;
      let dragDeltaY = 0;
      let dragStartAt = 0;
      let dragging = false;
      const startDrag = (y) => {
        dragStartY = y;
        dragDeltaY = 0;
        dragStartAt = Date.now();
        dragging = true;
        modal.classList.add('is-dragging');
      };
      const moveDrag = (y) => {
        if (!dragging) return;
        const delta = y - dragStartY;
        dragDeltaY = delta > 0 ? delta : 0;
        modal.style.setProperty('--sheet-rise', `${dragDeltaY}px`);
      };
      const endDrag = () => {
        if (!dragging) return;
        dragging = false;
        modal.classList.remove('is-dragging');
        const elapsed = Math.max(Date.now() - dragStartAt, 1);
        const velocity = dragDeltaY / elapsed;
        if (dragDeltaY > 96 || (dragDeltaY > 42 && velocity > 0.55)) {
          haptic('light');
          modal.style.removeProperty('--sheet-rise');
          if (modal.open) modal.close();
        } else {
          modal.style.removeProperty('--sheet-rise');
        }
        dragDeltaY = 0;
      };
      const cancelDrag = () => {
        if (!dragging) return;
        dragging = false;
        modal.classList.remove('is-dragging');
        modal.style.removeProperty('--sheet-rise');
        dragDeltaY = 0;
      };
      modalHeadEl.addEventListener('touchstart', (e) => {
        if (e.target.closest('button') || e.touches.length !== 1) return;
        startDrag(e.touches[0].clientY);
      }, { passive: true });
      modalHeadEl.addEventListener('touchmove', (e) => {
        if (!dragging || e.touches.length !== 1) return;
        const y = e.touches[0].clientY;
        if (y > dragStartY) e.preventDefault();
        moveDrag(y);
      }, { passive: false });
      modalHeadEl.addEventListener('touchend', endDrag, { passive: true });
      modalHeadEl.addEventListener('touchcancel', cancelDrag, { passive: true });
    }
  }

  // 滚动超过 8px 时为顶栏开启磨砂底衬，同时为首页海岸 Hero 施加轻景深视差。
  const heroAppBarEl = document.querySelector('.hero.appbar');
  if (heroAppBarEl) {
    let scrolled = false;
    const syncAppBarScroll = () => {
      const y = window.scrollY;
      const next = y > 8;
      if (next !== scrolled) {
        scrolled = next;
        heroAppBarEl.classList.toggle('is-scrolled', next);
      }
      if (document.documentElement.dataset.motion !== 'off' && view === 'home') {
        const topicEl = homeContentEl?.querySelector?.('.tide-topic');
        if (topicEl && topicEl.style && typeof topicEl.style.setProperty === 'function') {
          topicEl.style.setProperty('--hero-py', `${Math.min(y * 0.16, 22)}px`);
          topicEl.style.setProperty('--hero-op', `${Math.max(0.72, 1 - y / 420)}`);
        }
      }
    };
    window.addEventListener('scroll', syncAppBarScroll, { passive: true });
    syncAppBarScroll();
  }

  // 收藏与关注按钮轻弹簧反馈，遵循 prefers-reduced-motion 与后台冻结保护。
  const syncMotionPolicy = () => {
    const off = document.visibilityState === 'hidden' || Boolean(reduceMotion?.matches);
    document.documentElement.dataset.motion = off ? 'off' : 'on';
  };
  document.addEventListener('visibilitychange', syncMotionPolicy);
  if (reduceMotion?.addEventListener) reduceMotion.addEventListener('change', syncMotionPolicy);
  syncMotionPolicy();

  document.addEventListener('click', (event) => {
    if (document.documentElement.dataset.motion === 'off') return;
    const btn = event.target?.closest?.('.tide-mark, .ext-mark, .detail-shelf-btn, .tide-follow-author, .sheet-cta-icon');
    if (!btn || btn.disabled) return;
    btn.classList.remove('is-popping');
    void btn.offsetWidth;
    btn.classList.add('is-popping');
    setTimeout(() => btn.classList.remove('is-popping'), 380);
  });
})();
