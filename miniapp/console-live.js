// 用户控制台只读视图。
//
// 激活：?view=console（直接打开或 SPA pushState）。数据来自 /me、window.MODULES、
// window.APP_VERSION/APP_CHANGELOG、与更新页共享加载器的 surge-log.json，不发起任何写请求。
//
// 严格边界：
//   - 不读取、不展示任何凭据、会话 token 或配置内容。
(() => {
  'use strict';

  function isConsoleUrl() {
    return new URLSearchParams(location.search).get('view') === 'console';
  }

  const apiBase = (() => {
    if (typeof window !== 'undefined' && typeof window.__KOLAFLOW_API_BASE__ === 'string' && window.__KOLAFLOW_API_BASE__.trim()) {
      return window.__KOLAFLOW_API_BASE__.trim().replace(/\/+$/, '');
    }
    return (typeof location !== 'undefined' && typeof location.origin === 'string') ? location.origin : '';
  })();

  const tg = (typeof window !== 'undefined' && window.Telegram && window.Telegram.WebApp)
    ? window.Telegram.WebApp
    : null;
  const canNative = !!(tg && tg.initData && typeof tg.isVersionAtLeast === 'function');
  const supports = (v) => canNative && tg.isVersionAtLeast(v);

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  // /me 由 app.js 并发加载并镜像到 window.__kolaflowMe；短等待避免首屏竞态。
  function waitMe() {
    return new Promise((resolve) => {
      const t0 = Date.now();
      const tick = () => {
        if (window.__kolaflowMe) { resolve(window.__kolaflowMe); return; }
        if (Date.now() - t0 > 3000) { resolve(null); return; }
        setTimeout(tick, 50);
      };
      tick();
    });
  }

  let currentTab = 'overview';
  let stopped = false;
  let active = false;
  let opening = false;
  let boundIdentity = null;
  let rootEl = null;
  let styleEl = null;
  let hiddenElements = [];
  let surgeLoading = false;
  let surgeFailed = false;
  let subscribed = false;
  let tgBackHandler = null;

  function readIdentity() {
    const snap = window.__kolaflowIdentity;
    if (snap && typeof snap === 'object') {
      const uid = String(snap.uid ?? '');
      const role = String(snap.role ?? '');
      const expired = Boolean(snap.expired) || snap.state === 'expired';
      const admin = Boolean(snap.admin) && role === 'admin' && !expired;
      return { uid, role, admin, expired, state: String(snap.state || '') };
    }
    const me = window.__kolaflowMe;
    const uid = String(me?.uid ?? '');
    const role = String(me?.role ?? '');
    const expired = Boolean(window.__kolaflowSessionExpired);
    return { uid, role, admin: Boolean(me) && role === 'admin' && !expired, expired, state: me ? 'ready' : 'unknown' };
  }

  function stopConsole(message) {
    if (stopped) return false;
    stopped = true;
    if (rootEl) {
      rootEl.innerHTML = `<div class="cl-card card"><p class="cl-empty">${esc(message)}</p></div>`;
    }
    return false;
  }

  // 过期、账号切换或失去管理权限时清空旧内容；同一 UID 角色不变的重验不打扰。
  function syncIdentity() {
    if (stopped) return false;
    const cur = readIdentity();
    if (!cur || cur.expired) return stopConsole('会话已过期，请重新打开小程序。');
    if (!boundIdentity) {
      boundIdentity = { uid: cur.uid, role: cur.role };
      return true;
    }
    if (cur.uid !== boundIdentity.uid) return stopConsole('账号已切换，请重新打开控制台。');
    if (boundIdentity.role === 'admin' && (cur.role !== 'admin' || !cur.admin)) {
      return stopConsole('管理权限已变更，请重新打开控制台。');
    }
    if (cur.role !== boundIdentity.role) boundIdentity = { ...boundIdentity, role: cur.role };
    return true;
  }

  function onIdentityChange() {
    const snap = window.__kolaflowIdentity;
    if (!boundIdentity && snap && typeof snap === 'object' && snap.checking) return;
    const previousRole = boundIdentity?.role;
    if (!syncIdentity()) return;
    if (rootEl && previousRole !== boundIdentity?.role) render(rootEl);
  }

  // 与更新页正式版默认视图同源：log.stable 各平台最新版本（versions[0]）。
  function surgeSummary() {
    const log = window.SURGE_LOG;
    if (!log) return null;
    const entries = Array.isArray(log.stable) ? log.stable : [];
    const items = [];
    for (const e of entries) {
      const versions = Array.isArray(e.versions) ? e.versions : [];
      if (versions.length) {
        const v = versions[0];
        items.push(`${e.name || 'Surge'} ${v.version || '—'}`);
      }
    }
    return items;
  }

  const STYLE = `
  .cl-root { position: fixed; inset: 0; z-index: 90; overflow-y: auto; background: var(--bg); color: var(--text);
    padding: max(16px, env(safe-area-inset-top), var(--tg-content-safe-area-inset-top, 0px)) 16px max(96px, env(safe-area-inset-bottom)); font-family: inherit; }
  .cl-root[hidden] { display: none !important; }
  .cl-root.cl-native-back .cl-back { display: none; }
  .cl-head { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
  .cl-back { min-inline-size: 44px; min-block-size: 44px; border-radius: 12px; background: var(--bg-elev); color: var(--text);
    display: grid; place-items: center; cursor: pointer; }
  .cl-brand { font-size: 17px; font-weight: 600; }
  .cl-badge { margin-inline-start: auto; font-size: 11px; padding: 4px 8px; border-radius: 999px;
    background: var(--bg-elev); color: var(--hint); border: 1px solid var(--line); }
  .cl-card { display: block; box-shadow: none; background: var(--bg-elev); border: 1px solid var(--line); border-radius: 16px; padding: 16px; margin-bottom: 16px; }
  .cl-card h2 { font-size: 15px; margin-bottom: 10px; }
  .cl-row { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; padding: 7px 0; }
  .cl-row + .cl-row { border-top: 1px solid var(--line); }
  .cl-row span:first-child { color: var(--hint); flex: 0 0 auto; }
  .cl-row span:last-child { text-align: end; overflow-wrap: anywhere; }
  .cl-seg { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 8px; margin-bottom: 14px; scrollbar-width: none; }
  .cl-seg::-webkit-scrollbar { display: none; }
  .cl-chip { flex: 0 0 auto; min-block-size: 36px; padding: 8px 12px; border-radius: 999px; border: 1px solid var(--line);
    background: var(--bg-elev); color: var(--hint); font-size: 13px; cursor: pointer; }
  .cl-chip[aria-selected="true"] { background: var(--accent); color: #fff; border-color: var(--accent); }
  .cl-item { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; padding: 9px 0; }
  .cl-item + .cl-item { border-top: 1px solid var(--line); }
  .cl-item small { color: var(--hint); font-size: 12px; }
  .cl-empty { font-size: 13px; color: var(--hint); line-height: 1.6; }
  @media (prefers-reduced-motion: reduce) { .cl-root * { transition: none !important; } }
  `;

  const TABS = [
    { id: 'overview', label: '概览' },
    { id: 'modules', label: '模块' },
    { id: 'logs', label: '日志' },
    { id: 'feedback', label: '我的工单' },
  ];

  function activeOwnModules() {
    const mods = Array.isArray(window.MODULES) ? window.MODULES : [];
    return mods.filter((m) => m && m.status !== 'removed');
  }

  function overviewHTML(me) {
    const surges = surgeSummary();
    const surgeText = surges
      ? (surges.length ? surges.join(' / ') : '暂无数据')
      : (surgeFailed ? '暂无数据' : '正在加载…');
    const roleLabel = me?.role === 'admin' ? '管理员'
      : me?.role === 'user' ? '普通用户'
      : '身份未确认';
    const rows = [
      ['服务端身份', roleLabel],
      ['模块', `${activeOwnModules().length} 个自管模块`],
      ['小程序版本', `v${window.APP_VERSION || '—'}`],
      ['Surge 最新版', surgeText],
    ].map(([k, v]) => `<div class="cl-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('');
    return `<div class="cl-card card"><h2>账号与版本</h2>${rows}</div>`;
  }

  function modulesHTML() {
    const mods = activeOwnModules();
    if (!mods.length) return '<div class="cl-card card"><p class="cl-empty">暂无自管模块数据。</p></div>';
    const items = mods.map((m) => `<div class="cl-item"><span>${esc(m.name)}</span><small>${esc(m.version || '—')}</small></div>`).join('');
    return `<div class="cl-card card"><h2>自管模块 · ${mods.length} 个</h2>${items}</div>`;
  }

  function logsHTML() {
    const list = Array.isArray(window.APP_CHANGELOG) ? window.APP_CHANGELOG : [];
    if (!list.length) return '<div class="cl-card card"><p class="cl-empty">暂无更新日志。</p></div>';
    const items = list.slice(0, 6).map((e) => `<div class="cl-item"><span>${esc('v' + (e.version || '—'))}</span><small>${esc(e.date || '')}</small></div>`).join('');
    return `<div class="cl-card card"><h2>最近更新</h2>${items}</div>`;
  }

  function panelHTML() {
    if (currentTab === 'modules') return modulesHTML();
    if (currentTab === 'logs') return logsHTML();
    if (currentTab === 'feedback') return '<div class="cl-card card"><h2>我的工单</h2><div id="cl-feedback" role="status"><p class="cl-empty">正在读取工单…</p></div></div>';
    return overviewHTML(window.__kolaflowMe);
  }

  function ensureConsoleSurge() {
    if (window.SURGE_LOG || surgeLoading || !active) return;
    surgeLoading = true;
    surgeFailed = false;
    const finish = (err) => {
      surgeLoading = false;
      if (err || !window.SURGE_LOG) surgeFailed = true;
      if (active && !stopped && rootEl && currentTab === 'overview') render(rootEl);
    };
    if (typeof window.KolaEnsureSurgeLog === 'function') {
      window.KolaEnsureSurgeLog(finish);
      return;
    }
    const ver = document.querySelector('meta[name="surge-log-ver"]')?.content || '';
    fetch('surge-log.json' + (ver ? '?v=' + ver : ''))
      .then((resp) => {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then((data) => {
        if (data && typeof data === 'object') window.SURGE_LOG = data;
        finish(null);
      })
      .catch(() => finish(new Error('load failed')));
  }

  async function loadFeedback(root) {
    const target = root.querySelector('#cl-feedback');
    if (!target) return;
    const identity = boundIdentity?.uid;
    const stillCurrent = () => !stopped && active && currentTab === 'feedback' &&
      boundIdentity?.uid === identity && syncIdentity() && root.contains(target);
    try {
      const response = await fetch(`${apiBase}/me/feedback`, { credentials: 'same-origin', cache: 'no-store' });
      if (!stillCurrent()) return;
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      if (!stillCurrent()) return;
      const labels = { open: '待处理', assigned: '已分派', in_progress: '处理中', closed: '已关闭' };
      const tickets = Array.isArray(data.tickets) ? data.tickets : [];
      target.innerHTML = tickets.length ? tickets.map(t => `<div class="cl-item">
        <span>${esc(t.id)} · ${esc(labels[t.status] || '未知状态')}</span>
        <small>${esc(t.updatedAt ? new Date(t.updatedAt).toLocaleString() : '')}</small></div>`).join('')
        : '<p class="cl-empty">暂无本人新工单。在授权反馈群发送 /report 后可在此查看状态。</p>';
    } catch {
      if (stillCurrent()) target.innerHTML = '<p class="cl-empty">工单读取失败，请切换分区后重试。</p>';
    }
  }

  function canGoBackInHistory() {
    if (typeof history === 'undefined' || typeof history.back !== 'function') return false;
    return Boolean(history.state && history.state.kolaflowConsole);
  }

  function exitConsole() {
    const url = new URL(location.href);
    url.searchParams.delete('view');
    const target = url.toString();
    if (canGoBackInHistory()) {
      unmountConsole();
      history.back();
      return;
    }
    if (typeof location.replace === 'function') location.replace(target);
    else location.href = target;
  }

  function subscribeIdentity() {
    if (subscribed) return;
    subscribed = true;
    const list = (window.__kolaflowIdentityListeners ||= []);
    if (!list.includes(onIdentityChange)) list.push(onIdentityChange);
    if (typeof window.addEventListener === 'function') window.addEventListener('kolaflow-identity', onIdentityChange);
  }

  function unsubscribeIdentity() {
    if (!subscribed) return;
    subscribed = false;
    const list = window.__kolaflowIdentityListeners;
    if (Array.isArray(list)) {
      const idx = list.indexOf(onIdentityChange);
      if (idx >= 0) list.splice(idx, 1);
    }
    if (typeof window.removeEventListener === 'function') window.removeEventListener('kolaflow-identity', onIdentityChange);
  }

  function unmountConsole() {
    if (!active) return;
    active = false;
    stopped = false;
    boundIdentity = null;
    unsubscribeIdentity();
    for (const item of hiddenElements) item.el.hidden = item.hidden;
    hiddenElements = [];
    if (rootEl) {
      if (typeof rootEl.remove === 'function') rootEl.remove();
      else { rootEl.hidden = true; rootEl.innerHTML = ''; }
    }
    rootEl = null;
    if (styleEl) {
      if (typeof styleEl.remove === 'function') styleEl.remove();
      else styleEl.textContent = '';
    }
    styleEl = null;
    if (supports('6.1')) {
      try {
        if (tgBackHandler && typeof tg.BackButton.offClick === 'function') tg.BackButton.offClick(tgBackHandler);
        tg.BackButton.hide();
      } catch (_) { /* 忽略旧客户端异常 */ }
    }
    tgBackHandler = null;
  }

  function render(root) {
    if (stopped || !syncIdentity()) return;
    rootEl = root;
    const chips = TABS.map((t) => `<button class="cl-chip btn btn-sm" type="button" role="tab"
      aria-selected="${t.id === currentTab}" data-cl-tab="${t.id}">${esc(t.label)}</button>`).join('');
    root.innerHTML = `
      <div class="cl-head">
        <button class="cl-back btn btn-icon btn-ghost-secondary" id="cl-back" type="button" aria-label="返回">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <span class="cl-brand">KolaFlow · 控制台</span>
        <span class="cl-badge badge">只读</span>
      </div>
      <div class="cl-seg nav nav-pills" role="tablist" aria-label="控制台分区">${chips}</div>
      ${panelHTML()}`;
    if (currentTab === 'feedback') void loadFeedback(root);
    else if (currentTab === 'overview') ensureConsoleSurge();
    root.querySelector('#cl-back').addEventListener('click', () => {
      if (supports('6.1')) { try { tg.BackButton.hide(); } catch (_) {} }
      exitConsole();
    });
    for (const b of root.querySelectorAll('[data-cl-tab]')) {
      b.addEventListener('click', () => {
        if (stopped || !active) return;
        currentTab = b.getAttribute('data-cl-tab');
        render(root);
      });
    }
  }

  async function openConsole() {
    if (active || opening) return;
    opening = true;
    try {
      await openConsoleInner();
    } finally {
      opening = false;
    }
  }

  async function openConsoleInner() {
    const me = await waitMe();
    if (!me) return;
    if (active || !isConsoleUrl()) return;
    if (stopped) return;
    const initial = readIdentity();
    if (!initial || initial.expired) return;
    active = true;
    boundIdentity = { uid: initial.uid, role: initial.role };
    subscribeIdentity();
    styleEl = document.createElement('style');
    styleEl.textContent = STYLE;
    document.head.appendChild(styleEl);
    const root = document.createElement('div');
    root.className = 'cl-root';
    root.id = 'cl-root';
    rootEl = root;
    document.body.appendChild(root);
    hiddenElements = [];
    for (const el of [document.getElementById('dock'), document.querySelector('main'), document.getElementById('discover')]) {
      if (el) { hiddenElements.push({ el, hidden: el.hidden }); el.hidden = true; }
    }
    render(root);
    if (canNative) {
      try {
        tgBackHandler = () => {
          if (supports('6.1')) { try { tg.BackButton.hide(); } catch (_) {} }
          exitConsole();
        };
        tg.BackButton.onClick(tgBackHandler);
        tg.BackButton.show();
        // 原生返回胶囊与自研 #cl-back 同屏会互相遮挡，原生可用时隐藏自研按钮并让标题避开原生头部栏。
        root.className = 'cl-root cl-native-back';
      } catch (_) { /* 旧客户端无原生返回键 */ }
    }
  }

  if (typeof window.addEventListener === 'function') {
    window.addEventListener('kolaflow:open-console', () => { void openConsole(); });
    window.addEventListener('popstate', () => {
      if (isConsoleUrl()) void openConsole();
      else unmountConsole();
    });
  }

  if (isConsoleUrl()) void openConsole();
})();
