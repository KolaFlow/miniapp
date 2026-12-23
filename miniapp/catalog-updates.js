/* 「更新」页分段控制器：将 模块变动 / 关注收件箱 / Surge 官方日志 清晰分层，
 * 避免单屏堆叠。消费 KolaFlow/catalog/catalog/dist/ 的 status.json、changelog.json、dead-links.json。
 */
(() => {
  'use strict';

  const CATALOG_ROOT = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/';
  const BASE = CATALOG_ROOT + 'dist/';
  const CACHE_MS = 5 * 60 * 1000;
  const PAGE_STEP = 20;
  const READ_KEY = 'kolaflow:updates:lastReadAt';

  const SECTION_LABELS = {
    Rule: '规则',
    'URL Rewrite': '重写',
    'Map Local': '映射',
    'Header Rewrite': '请求头',
    'Body Rewrite': '响应体',
    Script: '脚本',
    MITM: 'MITM',
    Panel: '面板',
    General: '常规',
    Host: '主机',
  };

  let state = {
    tab: 'modules', // 'modules' | 'following' | 'surge'
    loadedAt: 0,
    loading: false,
    error: false,
    status: null,
    events: [],
    deadUrls: new Set(),
    authorsBySource: new Map(),
    notesById: new Map(),
    filter: 'all', // 'all' | 'hide-dead' | 'only-dead'
    limit: PAGE_STEP,
  };

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function safeUrl(value) {
    const s = String(value || '');
    return s.startsWith('https://') ? s : '';
  }

  function eventTimestamp(ev) {
    const raw = ev?.commitDate || ev?.updatedAt || ev?.detectedAt || '';
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  function fmtTime(iso) {
    if (!iso) return '暂无';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  }

  function fmtRelative(iso) {
    if (!iso) return '';
    const ms = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(ms) || ms < 0) return '';
    const min = Math.floor(ms / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return `${min} 分钟前`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} 小时前`;
    const day = Math.floor(hr / 24);
    return `${day} 天前`;
  }

  function fmtDayKey(iso) {
    const d = new Date(iso || '');
    if (Number.isNaN(d.getTime())) return '未知日期';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}.${pad(d.getUTCMonth() + 1)}.${pad(d.getUTCDate())}`;
  }

  function getLastReadAt() {
    try {
      const v = Number(localStorage.getItem(READ_KEY) || 0);
      return Number.isFinite(v) ? v : 0;
    } catch (_) {
      return 0;
    }
  }

  function markAllRead() {
    try {
      localStorage.setItem(READ_KEY, String(Date.now()));
    } catch (_) { /* ignore quota */ }
    render();
  }

  function getFollowedIDs() {
    const ids = new Set();
    try {
      if (window.KolaFlowShelf && typeof window.KolaFlowShelf.ids === 'function') {
        for (const id of window.KolaFlowShelf.ids('following') || []) {
          if (id) ids.add(String(id));
        }
      }
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i) || '';
        if (!key.includes('shelf') && !key.includes('follow')) continue;
        const raw = localStorage.getItem(key);
        if (!raw || raw[0] !== '{') continue;
        const parsed = JSON.parse(raw);
        for (const listKey of ['following', 'follows', 'subscribed']) {
          if (Array.isArray(parsed?.[listKey])) {
            for (const it of parsed[listKey]) {
              const id = typeof it === 'string' ? it : it?.id;
              if (id) ids.add(String(id));
            }
          }
        }
      }
    } catch (_) { /* ignore storage errors */ }
    return ids;
  }

  function isDeadEvent(ev) {
    return Boolean(ev && ev.rawUrl && state.deadUrls.has(ev.rawUrl));
  }

  function toggleSurgeLogVisibility() {
    const surge = document.getElementById('surge');
    if (!surge) return;
    const showSurge = state.tab === 'surge';
    const tabs = surge.querySelector('.surge-tabs');
    const body = document.getElementById('surge-body');
    if (tabs) tabs.hidden = !showSurge;
    if (body) body.hidden = !showSurge;
  }

  function renderStatusCards(status) {
    const cat = status?.catalog;
    const link = status?.linkCheck;
    const rs = status?.ruleset;
    const cards = [];

    if (cat) {
      const fb = Number(cat.fallbackSources || 0);
      const dotClass = fb > 0 ? 'cu-dot is-warn' : 'cu-dot';
      cards.push(`
        <article class="cu-card">
          <div class="cu-card-head">
            <span>目录同步</span>
            <span class="${dotClass}" aria-hidden="true"></span>
          </div>
          <p class="cu-meta">${esc(fmtTime(cat.lastSuccessAt))}</p>
          <p class="cu-meta">+${Number(cat.added || 0)} · ~${Number(cat.updated || 0)} · -${Number(cat.removed || 0)}</p>
          <p class="cu-meta">${Number(cat.totalModules || 0)} 模块 · ${Number(cat.totalSources || 0)} 源${fb ? ` · 回退 ${fb}` : ''}</p>
        </article>
      `);
    }

    if (link) {
      const dead = Number(link.dead || 0);
      const dotClass = dead > 0 ? 'cu-dot is-warn' : 'cu-dot';
      cards.push(`
        <article class="cu-card">
          <div class="cu-card-head">
            <span>脚本链接检查</span>
            <span class="${dotClass}" aria-hidden="true"></span>
          </div>
          <p class="cu-meta">${esc(fmtTime(link.lastSuccessAt))}</p>
          <p class="cu-meta">探测 ${Number(link.probed || 0)} · 可达 ${Number(link.ok || 0)}</p>
          <p class="cu-meta">失联 ${dead} · 未定 ${Number(link.unknown || 0)}</p>
        </article>
      `);
    }

    if (rs) {
      cards.push(`
        <article class="cu-card">
          <div class="cu-card-head">
            <span>规则集索引</span>
            <span class="cu-dot" aria-hidden="true"></span>
          </div>
          <p class="cu-meta">${esc(fmtTime(rs.lastSuccessAt))}</p>
          <p class="cu-meta">${Number(rs.totalRulesets || 0)} 条 · ${Number(rs.totalSources || 0)} 源</p>
        </article>
      `);
    }

    if (!cards.length) return '';
    return `
      <div class="cu-section-head"><p class="cu-section-title">同步与链接检查</p></div>
      <div class="cu-grid">${cards.join('')}</div>
      ${link?.note ? `<p class="cu-note">${esc(link.note)}</p>` : ''}
    `;
  }

  function renderEventCard(ev, lastReadAt) {
    const kind = ev.kind === 'added' ? 'added' : ev.kind === 'removed' ? 'removed' : 'updated';
    const kindLabel = kind === 'added' ? '新增' : kind === 'removed' ? '移除' : '更新';
    const url = safeUrl(ev.sourceUrl || ev.rawUrl);
    const nameHtml = url
      ? `<a class="cu-event-name" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(ev.name || ev.id)}</a>`
      : `<span class="cu-event-name">${esc(ev.name || ev.id)}</span>`;
    const ver = ev.version ? `<span class="cu-badge">v${esc(String(ev.version).replace(/^v/i, ''))}</span>` : '';
    const author = ev.sourceId ? state.authorsBySource.get(ev.sourceId) : null;
    const authorHtml = author
      ? (() => {
        const avatar = safeUrl(author.avatar);
        const home = safeUrl(author.homepage);
        const inner = `${avatar ? `<img class="cu-author-avatar" src="${esc(avatar)}" alt="" loading="lazy">` : ''}<span>${esc(author.displayName || author.github)}</span>`;
        return home
          ? `<a class="cu-author" href="${esc(home)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
          : `<span class="cu-author">${inner}</span>`;
      })()
      : (ev.sourceName ? `<span class="cu-badge">${esc(ev.sourceName)}</span>` : '');
    const note = ev.id ? state.notesById.get(ev.id) : null;
    const scopesHtml = note?.scopes?.length
      ? `<div class="cu-scopes">${note.scopes.map((sc) => `<span class="cu-scope-chip">${esc(sc)}</span>`).join('')}</div>`
      : '';
    const bulletsHtml = note?.bullets?.length > 1
      ? `<details class="cu-notes"><summary>逐页说明（${note.bullets.length} 项）</summary><ul>${note.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></details>`
      : '';
    const deadBadge = isDeadEvent(ev) ? '<span class="cu-badge is-dead">失联</span>' : '';
    const commitUrl = safeUrl(ev.commitUrl);
    const commitLink = commitUrl
      ? `<a class="cu-diff-chip" href="${esc(commitUrl)}" target="_blank" rel="noopener noreferrer">查看提交</a>`
      : '';
    const diffs = ev.sectionDiff && typeof ev.sectionDiff === 'object'
      ? Object.entries(ev.sectionDiff).map(([sec, d]) => {
        const label = SECTION_LABELS[sec] || sec;
        return `<span class="cu-diff-chip">${esc(label)} +${Number(d?.added || 0)} -${Number(d?.removed || 0)}</span>`;
      }).join('')
      : '';
    const ts = eventTimestamp(ev);
    const timeIso = ev.commitDate || ev.updatedAt || ev.detectedAt || '';
    const rel = fmtRelative(timeIso);
    const unread = lastReadAt > 0 && ts > lastReadAt ? ' is-unread' : '';
    const msg = ev.commitMessage && ev.commitMessage !== ev.changeSummary
      ? `<p class="cu-event-summary">${esc(ev.commitMessage)}</p>`
      : '';
    return `
      <article class="cu-event${unread}">
        <div class="cu-event-top">
          ${nameHtml}
          ${ver}
          <span class="cu-badge is-${kind}">${kindLabel}</span>
          ${deadBadge}
          ${authorHtml}
        </div>
        ${rel ? `<p class="cu-event-meta">${esc(rel)}${ev.commitDate ? ' · 作者提交' : ' · 同步检测'}</p>` : ''}
        ${msg}
        ${ev.changeSummary ? `<p class="cu-event-summary">${esc(ev.changeSummary)}</p>` : ''}
        ${scopesHtml}
        ${bulletsHtml}
        ${(diffs || commitLink) ? `<div class="cu-diffs">${diffs}${commitLink}</div>` : ''}
      </article>
    `;
  }

  function renderEventList(events, limit, options = {}) {
    if (!events.length) {
      return options.emptyHtml || '<p class="cu-empty">暂无近期模块变动记录。</p>';
    }
    const visible = events.slice(0, limit);
    const groups = new Map();
    for (const ev of visible) {
      const key = fmtDayKey(ev.commitDate || ev.updatedAt || ev.detectedAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ev);
    }

    const blocks = [];
    for (const [day, items] of groups.entries()) {
      blocks.push(`<div class="cu-day-head"><span>${esc(day)}</span><span>${items.length} 条</span></div>${items.map((ev) => renderEventCard(ev, options.lastReadAt || 0)).join('')}`);
    }

    const rest = events.length - visible.length;
    const moreBtn = rest > 0
      ? `<button class="btn btn-sm btn-outline-secondary cu-more" type="button" data-cu-more>展开其余 ${rest} 条变动</button>`
      : '';

    return `<div class="cu-timeline">${blocks.join('')}${moreBtn}</div>`;
  }

  function renderModulesTab() {
    const events = state.events;
    const deadCount = events.filter(isDeadEvent).length;
    const filtered = state.filter === 'hide-dead'
      ? events.filter((ev) => !isDeadEvent(ev))
      : state.filter === 'only-dead'
        ? events.filter(isDeadEvent)
        : events;
    const filterBar = state.deadUrls.size > 0
      ? `<div class="cu-filters" role="group" aria-label="按链接状态筛选">
          <button class="cu-filter-chip" type="button" data-cu-filter="all" aria-pressed="${state.filter === 'all'}">全部 (${events.length})</button>
          <button class="cu-filter-chip" type="button" data-cu-filter="hide-dead" aria-pressed="${state.filter === 'hide-dead'}">隐藏失联 (${events.length - deadCount})</button>
          <button class="cu-filter-chip" type="button" data-cu-filter="only-dead" aria-pressed="${state.filter === 'only-dead'}">仅看失联 (${deadCount})</button>
        </div>`
      : '';
    return `
      ${renderStatusCards(state.status)}
      <div class="cu-section-head">
        <p class="cu-section-title">模块更新 · 共 ${events.length} 条</p>
      </div>
      ${filterBar}
      ${renderEventList(filtered, state.limit, { emptyHtml: '<p class="cu-empty">当前筛选条件下没有记录。</p>' })}
    `;
  }

  function renderFollowingTab() {
    const followed = getFollowedIDs();
    const lastReadAt = getLastReadAt();
    const mine = state.events.filter((ev) => followed.has(ev.id));
    const unreadCount = mine.filter((ev) => eventTimestamp(ev) > lastReadAt).length;
    const head = `
      <div class="cu-section-head">
        <p class="cu-section-title">关注更新 · ${mine.length} 条${unreadCount ? `（${unreadCount} 条未读）` : ''}</p>
        ${unreadCount ? '<button class="cu-link-btn" type="button" data-cu-read-all>全部标为已读</button>' : ''}
      </div>
    `;
    const empty = followed.size === 0
      ? '<p class="cu-empty">你还没有关注任何模块。在模块详情点「关注更新」后，这里会汇总它的最新变动。</p>'
      : '<p class="cu-empty">你关注的模块近期暂无变动。</p>';
    return `${head}${renderEventList(mine, state.limit, { emptyHtml: empty, lastReadAt })}`;
  }

  function render() {
    const host = document.getElementById('catalog-updates-panel');
    if (!host) return;
    toggleSurgeLogVisibility();

    const followed = getFollowedIDs();
    const lastReadAt = getLastReadAt();
    const unreadCount = state.events.filter((ev) => followed.has(ev.id) && eventTimestamp(ev) > lastReadAt).length;
    const badge = unreadCount > 0 ? `<span class="cu-seg-badge">${unreadCount > 99 ? '99+' : unreadCount}</span>` : '';

    const seg = `
      <div class="cu-segmented" role="tablist" aria-label="更新分类">
        <button class="cu-seg-btn" type="button" role="tab" data-cu-tab="modules" aria-selected="${state.tab === 'modules'}">模块</button>
        <button class="cu-seg-btn" type="button" role="tab" data-cu-tab="following" aria-selected="${state.tab === 'following'}">关注${badge}</button>
        <button class="cu-seg-btn" type="button" role="tab" data-cu-tab="surge" aria-selected="${state.tab === 'surge'}">Surge</button>
      </div>
    `;

    let body = '';
    if (state.tab === 'surge') {
      body = '';
    } else if (state.loading && !state.status && !state.events.length) {
      body = '<p class="cu-empty">正在读取目录同步状态…</p>';
    } else if (state.error && !state.status && !state.events.length) {
      body = '<p class="cu-empty">暂未获取到目录更新数据，稍后重试。</p>';
    } else if (state.tab === 'following') {
      body = renderFollowingTab();
    } else {
      body = renderModulesTab();
    }

    host.innerHTML = seg + body;

    for (const btn of host.querySelectorAll('[data-cu-tab]')) {
      btn.addEventListener('click', () => {
        state.tab = btn.getAttribute('data-cu-tab') || 'modules';
        state.limit = PAGE_STEP;
        render();
      });
    }
    for (const chip of host.querySelectorAll('[data-cu-filter]')) {
      chip.addEventListener('click', () => {
        state.filter = chip.getAttribute('data-cu-filter') || 'all';
        state.limit = PAGE_STEP;
        render();
      });
    }
    const readAll = host.querySelector('[data-cu-read-all]');
    if (readAll) readAll.addEventListener('click', markAllRead);
    const more = host.querySelector('[data-cu-more]');
    if (more) {
      more.addEventListener('click', () => {
        state.limit += PAGE_STEP;
        render();
      });
    }
  }

  async function loadIfNeeded(force = false) {
    const host = document.getElementById('catalog-updates-panel');
    if (!host || state.loading) return;
    if (!force && state.loadedAt && Date.now() - state.loadedAt < CACHE_MS) {
      render();
      return;
    }

    state.loading = true;
    state.error = false;
    render();
    try {
      const [stResp, clResp, deadResp, authorsResp, notesResp] = await Promise.all([
        fetch(BASE + 'status.json', { cache: 'no-cache' }),
        fetch(BASE + 'changelog.json', { cache: 'no-cache' }),
        fetch(BASE + 'dead-links.json', { cache: 'no-cache' }).catch(() => null),
        fetch(CATALOG_ROOT + 'authors.json', { cache: 'no-cache' }).catch(() => null),
        fetch(BASE + 'module-notes.json', { cache: 'no-cache' }).catch(() => null),
      ]);
      if (stResp.ok) state.status = await stResp.json();
      if (clResp.ok) {
        const cl = await clResp.json();
        const rawEvents = Array.isArray(cl?.events) ? cl.events : [];
        // 严格按作者提交时间（缺失时回退检测时间）降序排列
        state.events = [...rawEvents].sort((a, b) => eventTimestamp(b) - eventTimestamp(a));
      }
      if (deadResp && deadResp.ok) {
        const dl = await deadResp.json();
        state.deadUrls = new Set(Array.isArray(dl?.deadUrls) ? dl.deadUrls : []);
      }
      if (authorsResp && authorsResp.ok) {
        const ad = await authorsResp.json();
        const bySource = new Map();
        for (const prof of Object.values(ad?.authors || {})) {
          for (const sid of prof?.sources || []) bySource.set(sid, prof);
        }
        state.authorsBySource = bySource;
      }
      if (notesResp && notesResp.ok) {
        const nd = await notesResp.json();
        state.notesById = new Map(Object.entries(nd?.notes || {}));
      }
      if (!stResp.ok && !clResp.ok) state.error = true;
      else state.loadedAt = Date.now();
    } catch (_) {
      state.error = true;
    } finally {
      state.loading = false;
      render();
      renderHomeRecentFromFeed();
    }
  }

  function movePanelAboveSurgeBody() {
    const panel = document.getElementById('catalog-updates-panel');
    const tabs = document.querySelector('#surge .surge-tabs');
    if (panel && tabs && panel.nextElementSibling !== tabs) {
      tabs.parentNode.insertBefore(panel, tabs);
    }
  }

  function renderHomeRecentFromFeed() {
    const list = document.getElementById('home-recent-list');
    if (!list || !state.events.length) return;
    const seen = new Set();
    const picks = [];
    for (const ev of state.events) {
      if (!ev || ev.kind === 'removed' || isDeadEvent(ev) || !ev.id || seen.has(ev.id)) continue;
      seen.add(ev.id);
      picks.push(ev);
      if (picks.length >= 6) break;
    }
    if (!picks.length) return;
    list.innerHTML = picks.map((ev) => {
      const url = safeUrl(ev.commitUrl || ev.sourceUrl || ev.rawUrl);
      const author = ev.sourceId ? state.authorsBySource.get(ev.sourceId) : null;
      const authorName = author ? (author.displayName || author.github) : (ev.sourceName || '');
      const rel = fmtRelative(ev.commitDate || ev.updatedAt || ev.detectedAt);
      const sub = [ev.changeSummary || (ev.kind === 'added' ? '新增收录' : '模块更新'), authorName, rel].filter(Boolean).join(' · ');
      const inner = `
        <span class="tide-home-row-copy">
          <strong>${esc(ev.name || ev.id)}</strong>
          <span class="tide-home-row-sub">${esc(sub)}</span>
        </span>
      `;
      return url
        ? `<a class="tide-home-row" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
        : `<div class="tide-home-row">${inner}</div>`;
    }).join('');
  }

  window.KolaFlowHomeFeed = {
    mount() {
      if (state.events.length) renderHomeRecentFromFeed();
      else void loadIfNeeded();
    },
  };

  function watchSurgeTab() {
    const surge = document.getElementById('surge');
    if (!surge) return;
    movePanelAboveSurgeBody();
    render();
    // 后台轻拉一次目录变动日志，供发现页「最近更新」跨全源展示
    void loadIfNeeded();
    const obs = new MutationObserver(() => {
      if (!surge.hidden) void loadIfNeeded();
    });
    obs.observe(surge, { attributes: true, attributeFilter: ['hidden'] });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watchSurgeTab, { once: true });
  } else {
    watchSurgeTab();
  }
})();
