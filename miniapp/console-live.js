// 用户控制台只读视图。
//
// 激活：?view=console。数据来自 /me、window.MODULES、window.APP_VERSION/APP_CHANGELOG、
// window.SURGE_LOG，不发起任何写请求。
//
// 严格边界：
//   - 不读取、不展示任何凭据、会话 token 或配置内容。
(() => {
  'use strict';

  const q = new URLSearchParams(location.search);
  if (q.get('view') !== 'console') return;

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
  let boundIdentity = null;
  let rootEl = null;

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

  // 最新 Surge 版本与日期：从 SURGE_LOG 的真实数据取，取不到就明确空态。
  function latestSurge() {
    const log = window.SURGE_LOG || {};
    const entries = Array.isArray(log.stable) ? log.stable : [];
    for (const e of entries) {
      const versions = Array.isArray(e.versions) ? e.versions : [];
      if (versions.length) {
        const v = versions[0];
        return { name: e.name || 'Surge', version: v.version || '—', date: v.date || '—' };
      }
    }
    return null;
  }

  const STYLE = `
  .cl-root { position: fixed; inset: 0; z-index: 90; overflow-y: auto; background: var(--bg); color: var(--text);
    padding: max(16px, env(safe-area-inset-top)) 16px max(96px, env(safe-area-inset-bottom)); font-family: inherit; }
  .cl-root[hidden] { display: none !important; }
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

  function overviewHTML(me) {
    const surge = latestSurge();
    const roleLabel = me?.role === 'admin' ? '管理员'
      : me?.role === 'user' ? '普通用户'
      : '身份未确认';
    const rows = [
      ['服务端身份', roleLabel],
      ['模块', `${(window.MODULES || []).length} 个自管模块`],
      ['小程序版本', `v${window.APP_VERSION || '—'}`],
      ['Surge 最新版', surge ? `${surge.name} ${surge.version}` : '暂无数据'],
    ].map(([k, v]) => `<div class="cl-row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('');
    return `<div class="cl-card card"><h2>账号与版本</h2>${rows}</div>`;
  }

  function modulesHTML() {
    const mods = Array.isArray(window.MODULES) ? window.MODULES : [];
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

  async function loadFeedback(root) {
    const target = root.querySelector('#cl-feedback');
    if (!target) return;
    const identity = boundIdentity?.uid;
    const stillCurrent = () => !stopped && currentTab === 'feedback' &&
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

  function exitConsole() {
    const url = new URL(location.href);
    url.searchParams.delete('view');
    location.href = url.toString();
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
    root.querySelector('#cl-back').addEventListener('click', () => {
      if (supports('6.1')) { try { tg.BackButton.hide(); } catch (_) {} }
      exitConsole();
    });
    for (const b of root.querySelectorAll('[data-cl-tab]')) {
      b.addEventListener('click', () => {
        if (stopped) return;
        currentTab = b.getAttribute('data-cl-tab');
        render(root);
      });
    }
  }

  const identityListeners = (window.__kolaflowIdentityListeners ||= []);
  identityListeners.push(onIdentityChange);
  if (typeof window.addEventListener === 'function') window.addEventListener('kolaflow-identity', onIdentityChange);

  (async () => {
    const me = await waitMe();
    if (!me) return;
    if (stopped) return;
    const initial = readIdentity();
    if (!initial || initial.expired) return;
    boundIdentity = { uid: initial.uid, role: initial.role };
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.className = 'cl-root';
    root.id = 'cl-root';
    rootEl = root;
    document.body.appendChild(root);
    for (const el of [document.getElementById('dock'), document.querySelector('main'), document.getElementById('discover')]) {
      if (el) el.hidden = true;
    }
    render(root);
    if (canNative) {
      try {
        tg.BackButton.onClick(() => { tg.BackButton.hide(); exitConsole(); });
        tg.BackButton.show();
      } catch (_) { /* 旧客户端无原生返回键 */ }
    }
  })();
})();
