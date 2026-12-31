/* 「更新」页分段控制器：将 模块变动 / 关注收件箱 / Surge 官方日志 清晰分层，
 * 避免单屏堆叠。消费 KolaFlow/catalog/catalog/dist/ 的 status.json、changelog.json、dead-links.json。
 */
(() => {
  'use strict';

  const CATALOG_ROOT = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/';
  const BASE = CATALOG_ROOT + 'dist/';
  const RULESETS_URL = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/rulesets/dist/ruleset-index.json';
  const CACHE_MS = 5 * 60 * 1000;
  const PAGE_STEP = 20;
  const READ_KEY_PREFIX = 'kolaflow:updates:lastReadAt:';
  const UID_RE = /^[A-Za-z0-9_-]{1,64}$/;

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
    rulesets: [],
    rulesetCategory: 'all',
    rulesetPolicy: '',
    rulesetsLoadedAt: 0,
    rulesetsLoading: false,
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

  function eventTimeIso(ev) {
    if (!ev) return '';
    if (ev.kind === 'added' || ev.kind === 'removed') {
      return ev.detectedAt || ev.commitDate || ev.updatedAt || '';
    }
    return ev.commitDate || ev.updatedAt || ev.detectedAt || '';
  }

  function eventTimestamp(ev) {
    const ms = new Date(eventTimeIso(ev)).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  function eventVariantLabel(ev) {
    const url = String(ev?.rawUrl || '');
    const m = url.match(/\/([^/?#]+)\.sgmodule(?:[?#]|$)/i);
    if (m && m[1]) {
      try { return decodeURIComponent(m[1]); } catch (_) { return m[1]; }
    }
    const id = String(ev?.id || '');
    const idx = id.indexOf(':');
    return idx >= 0 ? id.slice(idx + 1) : '';
  }

  function fmtTime(iso) {
    if (!iso) return '暂无';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function latestCatalogEventDetectedAt() {
    let best = '';
    let bestMs = 0;
    for (const ev of state.events) {
      const iso = ev?.detectedAt || '';
      if (!iso) continue;
      const ms = Date.parse(iso);
      if (Number.isFinite(ms) && ms > bestMs) {
        bestMs = ms;
        best = iso;
      }
    }
    return { iso: best, ms: bestMs };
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

  function currentVerifiedUid() {
    try {
      const api = window.KolaFlowShelf;
      if (!api || typeof api.uid !== 'function') return null;
      const uid = api.uid();
      return (window.KolaShelf?.isValidUid(uid) ?? (typeof uid === 'string' && UID_RE.test(uid))) ? uid : null;
    } catch (_) {
      return null;
    }
  }

  function readKeyForCurrentUser() {
    const uid = currentVerifiedUid();
    return uid ? READ_KEY_PREFIX + uid : null;
  }

  function getLastReadAt() {
    const key = readKeyForCurrentUser();
    if (!key) return 0;
    try {
      const v = Number(localStorage.getItem(key) || 0);
      return Number.isFinite(v) ? v : 0;
    } catch (_) {
      return 0;
    }
  }

  function markAllRead() {
    const key = readKeyForCurrentUser();
    if (!key) return;
    try {
      localStorage.setItem(key, String(Date.now()));
    } catch (_) { /* ignore quota */ }
    render();
  }

  function getFollowedIDs() {
    const ids = new Set();
    if (!currentVerifiedUid()) return ids;
    try {
      if (window.KolaFlowShelf && typeof window.KolaFlowShelf.ids === 'function') {
        for (const id of window.KolaFlowShelf.ids('following') || []) {
          if (id) ids.add(String(id));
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
    const syncBar = document.getElementById('sync-status-bar');
    const shelfUpdates = document.getElementById('shelf-updates');
    if (tabs) tabs.hidden = !showSurge;
    if (body) body.hidden = !showSurge;
    if (syncBar) syncBar.hidden = state.tab === 'rulesets' || state.tab === 'following';
    if (shelfUpdates) shelfUpdates.hidden = state.tab !== 'following';
  }

  function renderModuleStatusCards(status) {
    const cat = status?.catalog;
    const link = status?.linkCheck;
    const cards = [];

    if (cat) {
      const fb = Number(cat.fallbackSources || 0);
      const dotClass = fb > 0 ? 'cu-dot is-warn' : 'cu-dot';
      const catMs = Date.parse(cat.lastSuccessAt || '') || 0;
      const latestEv = latestCatalogEventDetectedAt();
      const displayIso = latestEv.ms > catMs ? latestEv.iso : cat.lastSuccessAt;
      const rel = fmtRelative(displayIso);
      cards.push(`
        <article class="cu-card cu-card-compact">
          <div class="cu-card-head">
            <span>目录同步</span>
            <span class="${dotClass}" aria-hidden="true"></span>
          </div>
          <p class="cu-meta cu-meta-time">${esc(fmtTime(displayIso))}${rel ? ` · ${esc(rel)}` : ''}</p>
          <p class="cu-meta">${Number(cat.totalModules || 0)} 模块 · ${Number(cat.totalSources || 0)} 源${fb ? ` · 回退 ${fb}` : ''}</p>
        </article>
      `);
    }

    if (link) {
      const dead = Number(link.dead || 0);
      const ok = Number(link.ok || 0);
      const probed = Number(link.probed || 0);
      const lastMs = Date.parse(link.lastSuccessAt || '');
      const stale = !Number.isFinite(lastMs) || (Date.now() - lastMs) > 7 * 24 * 3600 * 1000;
      const dotClass = (stale || probed <= 0 || ok <= 0) ? 'cu-dot is-warn' : 'cu-dot';
      const rel = fmtRelative(link.lastSuccessAt);
      cards.push(`
        <article class="cu-card cu-card-compact">
          <div class="cu-card-head">
            <span>链接检查</span>
            <span class="${dotClass}" aria-hidden="true"></span>
          </div>
          <p class="cu-meta cu-meta-time">${esc(fmtTime(link.lastSuccessAt))}${rel ? ` · ${esc(rel)}` : ''}</p>
          <p class="cu-meta">可达 ${ok} · 失联 ${dead}${Number(link.unknown || 0) ? ` · 未定 ${Number(link.unknown || 0)}` : ''}</p>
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

  function renderRulesetStatusCard(status) {
    const rs = status?.ruleset;
    if (!rs) return '';
    const lastMs = Date.parse(rs.lastSuccessAt || '');
    const stale = !Number.isFinite(lastMs) || (Date.now() - lastMs) > 14 * 24 * 3600 * 1000;
    const dotClass = stale ? 'cu-dot is-warn' : 'cu-dot';
    return `
      <div class="cu-grid" style="margin-bottom:12px">
        <article class="cu-card">
          <div class="cu-card-head">
            <span>规则集索引</span>
            <span class="${dotClass}" aria-hidden="true"></span>
          </div>
          <p class="cu-meta">${esc(fmtTime(rs.lastSuccessAt))}</p>
          <p class="cu-meta">${Number(rs.totalRulesets || 0)} 条 · ${Number(rs.totalSources || 0)} 源</p>
        </article>
      </div>
    `;
  }

  function renderEventCard(ev, lastReadAt, duplicateNames) {
    const kind = ev.kind === 'added' ? 'added' : ev.kind === 'removed' ? 'removed' : 'updated';
    const kindLabel = kind === 'added' ? '新增' : kind === 'removed' ? '移除' : '更新';
    const url = safeUrl(ev.sourceUrl || ev.rawUrl);
    const nameHtml = (ev.id || url)
      ? `<button class="cu-event-name" type="button" data-cu-open-event="${esc(ev.id || '')}" data-cu-ext-url="${esc(url)}"${url ? ' title="优先打开模块详情；无详情时确认后外跳"' : ''}>${esc(ev.name || ev.id)}${url ? '<span class="cu-ext-mark" aria-hidden="true"> ↗</span>' : ''}</button>`
      : `<span class="cu-event-name">${esc(ev.name || ev.id)}</span>`;
    const ver = ev.version ? `<span class="cu-badge">v${esc(String(ev.version).replace(/^v/i, ''))}</span>` : '';
    const baseName = String(ev.name || ev.id || '').trim();
    const variant = duplicateNames && duplicateNames.get(baseName) > 1 ? eventVariantLabel(ev) : '';
    const variantBadge = variant && variant !== baseName ? `<span class="cu-badge">${esc(variant)}</span>` : '';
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
    const timeIso = eventTimeIso(ev);
    const rel = fmtRelative(timeIso);
    const timeSourceLabel = kind === 'added'
      ? (timeIso === ev.detectedAt ? '同步收录' : (ev.commitDate ? '作者提交' : '同步检测'))
      : (kind === 'removed' ? '同步检测' : (ev.commitDate ? '作者提交' : '同步检测'));
    const unread = lastReadAt > 0 && ts > lastReadAt ? ' is-unread' : '';
    const msg = ev.commitMessage && ev.commitMessage !== ev.changeSummary
      ? `<p class="cu-event-summary">${esc(ev.commitMessage)}</p>`
      : '';
    return `
      <article class="cu-event${unread}">
        <div class="cu-event-top">
          ${nameHtml}
          ${variantBadge}
          ${ver}
          <span class="cu-badge is-${kind}">${kindLabel}</span>
          ${deadBadge}
          ${authorHtml}
        </div>
        ${rel ? `<p class="cu-event-meta">${esc(rel)} · ${timeSourceLabel}</p>` : ''}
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
    const duplicateNames = new Map();
    for (const ev of visible) {
      const k = String(ev?.name || ev?.id || '').trim();
      if (k) duplicateNames.set(k, (duplicateNames.get(k) || 0) + 1);
    }
    const groups = new Map();
    for (const ev of visible) {
      const key = fmtDayKey(eventTimeIso(ev));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ev);
    }

    const blocks = [];
    for (const [day, items] of groups.entries()) {
      blocks.push(`<div class="cu-day-head"><span>${esc(day)}</span><span>${items.length} 条</span></div>${items.map((ev) => renderEventCard(ev, options.lastReadAt || 0, duplicateNames)).join('')}`);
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
    if (deadCount === 0 && state.filter !== 'all') state.filter = 'all';
    const filtered = state.filter === 'hide-dead'
      ? events.filter((ev) => !isDeadEvent(ev))
      : state.filter === 'only-dead'
        ? events.filter(isDeadEvent)
        : events;
    const filterBar = deadCount > 0
      ? `<div class="cu-filters" role="group" aria-label="按链接状态筛选">
          <button class="cu-filter-chip" type="button" data-cu-filter="all" aria-pressed="${state.filter === 'all'}">全部 (${events.length})</button>
          <button class="cu-filter-chip" type="button" data-cu-filter="hide-dead" aria-pressed="${state.filter === 'hide-dead'}">隐藏失联 (${events.length - deadCount})</button>
          <button class="cu-filter-chip" type="button" data-cu-filter="only-dead" aria-pressed="${state.filter === 'only-dead'}">仅看失联 (${deadCount})</button>
        </div>`
      : '';
    return `
      ${renderModuleStatusCards(state.status)}
      <div class="cu-section-head">
        <p class="cu-section-title">模块更新 · 共 ${events.length} 条</p>
      </div>
      ${filterBar}
      ${renderEventList(filtered, state.limit, { emptyHtml: '<p class="cu-empty">当前筛选条件下没有记录。</p>' })}
    `;
  }

  function renderFollowingTab() {
    const uid = currentVerifiedUid();
    if (!uid) {
      return `
        <div class="cu-section-head">
          <p class="cu-section-title">关注更新</p>
        </div>
        <p class="cu-empty">验证身份后可查看你的关注更新，不同账号的数据严格隔离。</p>
      `;
    }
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

  function defaultPolicyFor(cat) {
    if (cat === 'adblock') return 'REJECT';
    if (cat === 'direct') return 'DIRECT';
    return 'PROXY';
  }

  function buildRulesetLine(rs) {
    const custom = state.rulesetPolicy.trim();
    const policy = custom || defaultPolicyFor(rs.category);
    const fmt = rs.format === 'DOMAIN-SET' ? 'DOMAIN-SET' : 'RULE-SET';
    const extra = rs.category === 'ip' ? ',no-resolve' : '';
    return `${fmt},${rs.url},${policy}${extra}`;
  }

  function copyText(text, btn, okLabel) {
    const flash = (label, ok) => {
      if (!btn) return;
      const prev = btn.dataset.cuPrevLabel || btn.textContent;
      btn.dataset.cuPrevLabel = prev;
      btn.textContent = label;
      btn.classList.toggle('is-copy-failed', !ok);
      btn.setAttribute('aria-live', 'polite');
      clearTimeout(btn._cuCopyTimer);
      btn._cuCopyTimer = setTimeout(() => {
        btn.textContent = prev;
        btn.classList.remove('is-copy-failed');
      }, ok ? 1200 : 1800);
    };
    const fallbackCopy = () => {
      let ta = null;
      try {
        ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const copied = typeof document.execCommand === 'function' && document.execCommand('copy') === true;
        ta.remove();
        ta = null;
        if (copied) flash(okLabel, true);
        else flash('复制失败', false);
      } catch (_) {
        if (ta) { try { ta.remove(); } catch { /* ignore */ } }
        flash('复制失败', false);
      }
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(() => flash(okLabel, true)).catch(fallbackCopy);
      return;
    }
    fallbackCopy();
  }

  function renderRulesetsTab() {
    const statusCard = renderRulesetStatusCard(state.status);
    if (state.rulesetsLoading && !state.rulesets.length) {
      return `${statusCard}<p class="cu-empty">正在读取规则集索引…</p>`;
    }
    if (!state.rulesets.length) {
      return `${statusCard}<p class="cu-empty">暂未获取到规则集索引，稍后重试。</p>`;
    }
    const cats = [
      ['all', '全部'],
      ['adblock', '广告拦截'],
      ['proxy', '代理'],
      ['direct', '直连'],
      ['ip', 'IP/CIDR'],
    ];
    const items = state.rulesetCategory === 'all'
      ? state.rulesets
      : state.rulesets.filter((r) => r.category === state.rulesetCategory);

    const chips = cats.map(([key, label]) =>
      `<button class="cu-filter-chip" type="button" data-cu-rs-cat="${key}" aria-pressed="${state.rulesetCategory === key}">${label}</button>`
    ).join('');

    const cards = items.map((rs, idx) => {
      const line = buildRulesetLine(rs);
      const countText = rs.lines ? `${Number(rs.lines).toLocaleString()} 条` : '未知条数';
      const meta = [rs.sourceName, countText, rs.license].filter(Boolean).join(' · ');
      return `
        <article class="cu-event">
          <div class="cu-event-top">
            <span class="cu-event-name">${esc(rs.name || rs.id)}</span>
            <span class="cu-badge">${esc(rs.format || 'RULE-SET')}</span>
          </div>
          <p class="cu-event-meta">${esc(meta)}</p>
          <p class="cu-rs-preview">${esc(line)}</p>
          <div class="cu-rs-actions">
            <button class="cu-rs-btn is-primary" type="button" data-cu-copy-line="${idx}">复制语句</button>
            <button class="cu-rs-btn" type="button" data-cu-copy-url="${idx}">复制地址</button>
          </div>
        </article>
      `;
    }).join('');

    return `
      ${statusCard}
      <div class="cu-rs-toolbar">
        <div class="cu-rs-chips" role="group" aria-label="按分类筛选规则集">${chips}</div>
        <label class="cu-rs-policy">
          <span>策略组</span>
          <input type="text" data-cu-rs-policy value="${esc(state.rulesetPolicy)}" placeholder="默认按分类：REJECT / PROXY / DIRECT" />
        </label>
      </div>
      <div class="cu-timeline">${cards}</div>
    `;
  }

  function render() {
    const host = document.getElementById('catalog-updates-panel');
    if (!host) return;
    toggleSurgeLogVisibility();

    const followed = getFollowedIDs();
    const lastReadAt = getLastReadAt();
    const unreadCount = state.events.filter((ev) => followed.has(ev.id) && eventTimestamp(ev) > lastReadAt).length;
    const badge = unreadCount > 0 ? `<span class="cu-seg-badge">${unreadCount > 99 ? '99+' : unreadCount}</span>` : '';

    if (state.tab === 'rulesets') state.tab = 'modules';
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
    } else if (state.tab === 'rulesets') {
      body = renderRulesetsTab();
    } else if (state.loading && !state.status && !state.events.length) {
      body = '<p class="cu-empty">正在读取目录同步状态…</p>';
    } else if (state.error && !state.status && !state.events.length) {
      body = '<div class="cu-empty" role="alert"><p>暂未获取到目录更新数据，稍后重试。</p><button class="cu-link-btn" type="button" data-cu-retry>重试</button></div>';
    } else if (state.tab === 'following') {
      body = renderFollowingTab();
    } else {
      body = renderModulesTab();
    }
    const staleNotice = state.error && body && (state.tab === 'modules' || state.tab === 'following') &&
      (state.status || state.events.length)
      ? '<p class="cu-note" role="status">目录更新数据暂未同步到最新版本，当前展示最近一次已验证内容。<button class="cu-link-btn" type="button" data-cu-retry>重试</button></p>'
      : '';

    host.innerHTML = seg + staleNotice + body;

    for (const retryBtn of host.querySelectorAll('[data-cu-retry]')) {
      retryBtn.addEventListener('click', () => { void loadIfNeeded(true); });
    }

    for (const btn of host.querySelectorAll('[data-cu-tab]')) {
      btn.addEventListener('click', () => {
        state.tab = btn.getAttribute('data-cu-tab') || 'modules';
        state.limit = PAGE_STEP;
        if (state.tab === 'rulesets') void loadRulesetsIfNeeded();
        render();
        try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (_) { /* ignore */ }
      });
    }
    for (const evBtn of host.querySelectorAll('[data-cu-open-event]')) {
      evBtn.addEventListener('click', () => {
        const id = evBtn.getAttribute('data-cu-open-event') || '';
        const extUrl = safeUrl(evBtn.getAttribute('data-cu-ext-url') || '');
        if (id && typeof window.KolaFlowOpenModule === 'function' && window.KolaFlowOpenModule(id)) return;
        if (extUrl) {
          const ok = typeof window.confirm !== 'function' || window.confirm('即将跳转到外部链接，是否继续？\n' + extUrl);
          if (ok) window.open(extUrl, '_blank', 'noopener,noreferrer');
        }
      });
    }
    for (const chip of host.querySelectorAll('[data-cu-rs-cat]')) {
      chip.addEventListener('click', () => {
        state.rulesetCategory = chip.getAttribute('data-cu-rs-cat') || 'all';
        render();
      });
    }
    const policyInput = host.querySelector('[data-cu-rs-policy]');
    if (policyInput) {
      policyInput.addEventListener('input', () => {
        state.rulesetPolicy = policyInput.value;
        const previews = host.querySelectorAll('.cu-rs-preview');
        const items = state.rulesetCategory === 'all'
          ? state.rulesets
          : state.rulesets.filter((r) => r.category === state.rulesetCategory);
        items.forEach((rs, idx) => {
          if (previews[idx]) previews[idx].textContent = buildRulesetLine(rs);
        });
      });
    }
    const visibleRulesets = state.rulesetCategory === 'all'
      ? state.rulesets
      : state.rulesets.filter((r) => r.category === state.rulesetCategory);
    for (const b of host.querySelectorAll('[data-cu-copy-line]')) {
      b.addEventListener('click', () => {
        const rs = visibleRulesets[Number(b.getAttribute('data-cu-copy-line'))];
        if (rs) copyText(buildRulesetLine(rs), b, '已复制');
      });
    }
    for (const b of host.querySelectorAll('[data-cu-copy-url]')) {
      b.addEventListener('click', () => {
        const rs = visibleRulesets[Number(b.getAttribute('data-cu-copy-url'))];
        if (rs) copyText(rs.url, b, '已复制');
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

  function remoteAllowed() {
    return typeof window === 'undefined' || window.__KOLAFLOW_REMOTE_FALLBACK__ !== false;
  }

  // Monitoring observations are not a business generation. Only merge explicit health fields.
  let observedHealth=null;
  let healthRequestId=0;
  let loadGeneration=0;
  async function refreshCatalogHealth(){
    if(!window.KolaCatalogFeed?.version?.manifestDigest)return;
    const requestId=++healthRequestId;
    try{
      const resp=await window.KolaFetchCatalogHealth?.();
      if(!resp?.ok)return;
      const h=await resp.json();
      if(requestId!==healthRequestId||!h.status?.catalog?.lastCheckedAt)return;
      if(observedHealth&&Date.parse(h.status.catalog.lastCheckedAt)<Date.parse(observedHealth.status.catalog.lastCheckedAt))return;
      observedHealth=h;
      if(window.KolaCatalogFeed)applyCatalogFeed(window.KolaCatalogFeed);
    }catch(_){}
  }
  function applyCatalogFeed(feed) {
    if(!feed?.files)return false;
    const f=feed.files,events=f['changelog.json']?.events;
    if(!f['status.json']||!Array.isArray(events)||!f['authors.json']||!f['module-notes.json'])return false;
    const bySource=new Map();
    for(const prof of Object.values(f['authors.json'].authors||{}))for(const sid of prof?.sources||[])bySource.set(sid,prof);
    const nextStatus={...state.status,...f['status.json'],catalog:{...state.status?.catalog,...f['status.json'].catalog}};
    for(const key of ['linkCheck','ruleset'])
      if(nextStatus[key]==null&&state.status?.[key])nextStatus[key]=state.status[key];
    state.status=nextStatus;
    state.events=[...events].sort((a,b)=>eventTimestamp(b)-eventTimestamp(a));
    state.authorsBySource=bySource;
    if(Array.isArray(f['dead-links.json']?.deadUrls))state.deadUrls=new Set(f['dead-links.json'].deadUrls);
    if(observedHealth){
      const health=observedHealth.status,cat=health.catalog;
      const obsMs=Date.parse(cat.lastCheckedAt||''),curMs=Date.parse(state.status.catalog?.lastCheckedAt||'');
      if(!Number.isFinite(curMs)||(Number.isFinite(obsMs)&&obsMs>=curMs)){
        state.status.catalog={...state.status.catalog};
        for(const key of ['lastCheckedAt','lastSuccessAt','fallbackSources','isolatedSources','degradedSources'])
          if(Object.hasOwn(cat,key))state.status.catalog[key]=cat[key];
        for(const key of ['linkCheck','ruleset'])if(health[key])state.status[key]=health[key];
        if(Array.isArray(observedHealth.deadUrls))state.deadUrls=new Set(observedHealth.deadUrls);
      }
    }
    const notes=f['module-notes.json'];
    state.notesById=new Map(Object.entries(notes.notes||{}));
    state.loadedAt=Date.now();state.error=Boolean(feed.stale);
    render();renderHomeRecentFromFeed();
    if (typeof window.KolaFlowSyncShelfUpdates === 'function') window.KolaFlowSyncShelfUpdates();
    return true;
  }
  async function loadIfNeeded(force = false) {
    const host = document.getElementById('catalog-updates-panel');
    if (!host || state.loading) return;
    const gen = loadGeneration;
    if(!force&&!window.KolaCatalogFeed?.stale&&applyCatalogFeed(window.KolaCatalogFeed)){ void refreshCatalogHealth();return;}
    if (!remoteAllowed() && !window.KolaPublicCatalogMode) {
      state.loading = false;
      state.error = false;
      state.loadedAt = Date.now();
      render();
      renderHomeRecentFromFeed();
      return;
    }
    if (!force && state.loadedAt && Date.now() - state.loadedAt < CACHE_MS && !window.KolaCatalogFeed?.stale) {
      render();
      renderHomeRecentFromFeed();
      return;
    }

    state.loading = true;
    state.error = false;
    render();
    let liveExpected = false;
    try {
      const version=typeof window.KolaFetchCatalogVersion==='function'
        ?await window.KolaFetchCatalogVersion({cache:'no-cache'})
        :(window.KolaPublicCatalogMode?null:await fetch('/catalog/version', { cache: 'no-cache' }));
      const current=version&&version.ok?await version.json():null;
      if(gen!==loadGeneration)return;
      if(current?.manifestDigest){
        liveExpected = true;
        void refreshCatalogHealth();
        if(window.KolaCatalogFeed?.version?.manifestDigest!==current.manifestDigest || window.KolaCatalogFeed?.stale)
          await window.KolaEnsureExternal?.();
        if(gen!==loadGeneration)return;
        if(window.KolaCatalogFeed?.version?.manifestDigest===current.manifestDigest && applyCatalogFeed(window.KolaCatalogFeed))return;
        if(window.KolaPublicCatalogMode && applyCatalogFeed(window.KolaCatalogFeed))return;
        throw Error('catalog feed unavailable');
      }
      if(window.KolaPublicCatalogMode){
        // 公开模式绝不回退读取未经 manifest 校验的静态 status.json/changelog.json。
        if(applyCatalogFeed(window.KolaCatalogFeed))return;
        throw Error('catalog version unavailable');
      }
      if(version && !version.ok && version.status!==404)throw Error('catalog version unavailable');
      const [stResp, clResp, deadResp, authorsResp, notesResp] = await Promise.all([
        fetch(BASE + 'status.json', { cache: 'no-cache' }),
        fetch(BASE + 'changelog.json', { cache: 'no-cache' }),
        fetch(BASE + 'dead-links.json', { cache: 'no-cache' }).catch(() => null),
        fetch(CATALOG_ROOT + 'authors.json', { cache: 'no-cache' }).catch(() => null),
        fetch(BASE + 'module-notes.json', { cache: 'no-cache' }).catch(() => null),
      ]);
      if(gen!==loadGeneration)return;
      if(!window.KolaCatalogFeed?.stale&&applyCatalogFeed(window.KolaCatalogFeed))return;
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
      if(gen!==loadGeneration)return;
      if (!stResp.ok && !clResp.ok) state.error = true;
      else state.loadedAt = Date.now();
    } catch (_) {
      if(gen===loadGeneration){
        state.error = true;
        // 公开模式离线/弱网时回退到已验证（标 stale）的 meta bundle feed，绝不回退未校验静态 JSON。
        if(window.KolaPublicCatalogMode && window.KolaCatalogFeed?.files) liveExpected = true;
      }
    } finally {
      if(gen===loadGeneration){
        state.loading = false;
        // Static requests may have started before a live version became available.
        const feed=window.KolaCatalogFeed;
        const canApplyFeed=feed&&(!feed.stale||liveExpected);
        if(!canApplyFeed||!applyCatalogFeed(feed)){
          render();
          renderHomeRecentFromFeed();
        }
      }
    }
  }

  function movePanelAboveSurgeBody() {
    const panel = document.getElementById('catalog-updates-panel');
    const tabs = document.querySelector('#surge .surge-tabs');
    if (panel && tabs && panel.nextElementSibling !== tabs) {
      tabs.parentNode.insertBefore(panel, tabs);
    }
  }

  async function loadRulesetsIfNeeded() {
    if (state.rulesetsLoading) return;
    if (!remoteAllowed()) {
      state.rulesetsLoadedAt = Date.now();
      render();
      renderHomeHeroFromStatus();
      return;
    }
    if (state.rulesetsLoadedAt && Date.now() - state.rulesetsLoadedAt < CACHE_MS) return;
    state.rulesetsLoading = true;
    try {
      const resp = await fetch(RULESETS_URL, { cache: 'no-cache' });
      if (resp.ok) {
        const doc = await resp.json();
        state.rulesets = Array.isArray(doc?.rulesets) ? doc.rulesets : [];
        state.rulesetsLoadedAt = Date.now();
      }
    } catch (_) { /* silent fallback */ }
    finally {
      state.rulesetsLoading = false;
      render();
      renderHomeHeroFromStatus();
    }
  }

  function renderHomeHeroFromStatus() {
    // 首页 Tips 图保持 Tide · 潮汐 Slogan，不再被模块/规则集数字覆盖
  }

  function renderHomeRecentFromFeed() {
    renderHomeHeroFromStatus();
    const list = document.getElementById('home-recent-list');
    if (!list) return;
    const seenIds = new Set();
    const seenSources = new Set();
    const picks = [];
    const pickPass = (strict) => {
      for (const ev of state.events) {
        if (!ev || ev.kind === 'removed' || isDeadEvent(ev) || !ev.id || seenIds.has(ev.id)) continue;
        const summary = String(ev.changeSummary || '').trim();
        if (strict && summary === '仅说明信息变化') continue;
        const sk = ev.sourceId || ev.sourceName || ev.id;
        if (strict && seenSources.has(sk)) continue;
        seenIds.add(ev.id);
        seenSources.add(sk);
        picks.push(ev);
        if (picks.length >= 5) return;
      }
    };
    pickPass(true);
    if (picks.length < 5) pickPass(false);
    if (!picks.length) {
      if (!state.loading && typeof window.KolaFlowRenderHomeRecentFallback === 'function') {
        window.KolaFlowRenderHomeRecentFallback();
      }
      return;
    }
    const recentIconMarkup = (ev) => {
      const api = typeof window !== 'undefined' ? window.KolaCatalog : null;
      const icons = window.__KolaFlowModuleIcons ||
        window.KolaCatalogFeed?.files?.['module-icons.json']?.icons || null;
      let resolved = { icon: '', iconId: 'package', iconTone: 'teal' };
      if (api && typeof api.resolveModuleIcon === 'function') {
        try { resolved = api.resolveModuleIcon(ev, icons); } catch { /* 忽略，走默认图标 */ }
      }
      const iconId = resolved.iconId || 'package';
      const tone = resolved.iconTone || 'teal';
      const allowRemote = typeof window === 'undefined' || window.__KOLAFLOW_REMOTE_FALLBACK__ !== false;
      const img = resolved.icon && allowRemote
        ? `<img src="${esc(resolved.icon)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-home-fallback-icon>`
        : '';
      return `<span class="pic tide-pic tide-extpic" data-tone="${esc(tone)}" aria-hidden="true"><svg class="tabler-icon tide-extpic-svg" aria-hidden="true" focusable="false"><use href="tabler-icons.svg#ti-${esc(iconId)}"></use></svg>${img}</span>`;
    };
    list.removeAttribute('aria-busy');
    const isFlat = list.classList.contains('is-flat');
    const ordered = [...picks].reverse();
    const total = ordered.length;
    list.innerHTML = ordered.map((ev, idx) => {
      const author = ev.sourceId ? state.authorsBySource.get(ev.sourceId) : null;
      const authorName = author ? (author.displayName || author.github) : (ev.sourceName || '');
      const rel = fmtRelative(eventTimeIso(ev));
      const summary = String(ev.changeSummary || '').trim();
      let badge = '更新';
      if (ev.kind === 'added') {
        badge = '新增';
      } else if (summary && summary !== '仅说明信息变化') {
        const inner = summary.match(/^仅说明信息变化[（(](.+)[）)]$/);
        if (inner && inner[1].trim()) {
          badge = inner[1].trim();
        } else if (summary.length > 18) {
          badge = summary.replace(/[（(][^）)]*[）)]/g, '').trim() || summary;
        } else {
          badge = summary;
        }
      }
      const isFront = idx === total - 1;
      const depth = total - 1 - idx;
      const kindClass = ev.kind === 'added' ? ' is-added' : ' is-updated';
      const summaryLine = ev.commitMessage && ev.commitMessage !== summary
        ? ev.commitMessage
        : (badge && badge !== '更新' && badge !== '新增' ? badge : `${authorName || '社区源'} 最新同步模块`);
      return `<article class="xstack-card${isFront ? ' is-front' : ''}" data-xstack-idx="${idx}" style="--xdepth:${depth}">
        <button class="xstack-hit" type="button" data-home-open-feed="${esc(ev.id)}" data-xstack-front="${isFront ? '1' : '0'}" aria-label="查看 ${esc(ev.name || ev.id)} 详情">
          <span class="xstack-head">
            ${recentIconMarkup(ev)}
            <span class="xstack-titles">
              <span class="xstack-name">${esc(ev.name || ev.id)}</span>
              ${authorName ? `<span class="xstack-author">${esc(authorName)}</span>` : ''}
            </span>
            <span class="xstack-right">
              <span class="xstack-badge${kindClass}">${esc(badge)}</span>
            </span>
          </span>
          <span class="xstack-body">
            <span class="xstack-summary">${esc(summaryLine)}</span>
            <span class="xstack-foot">
              <span class="xstack-time">${esc(rel || '刚刚同步')}</span>
              <span class="xstack-cta">查看详情 →</span>
            </span>
          </span>
        </button>
      </article>`;
    }).join('');
    if (!isFlat) list.classList.add('xstack');
    for (const img of list.querySelectorAll('img[data-home-fallback-icon]')) {
      if (img.complete && img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
    }
    const openOrPromote = (card, id) => {
      if (!list.classList.contains('is-flat') && card && !card.classList.contains('is-front')) {
        const cards = [...list.querySelectorAll('.xstack-card')];
        cards.forEach((c) => c.classList.remove('is-front'));
        list.appendChild(card);
        const reordered = [...list.querySelectorAll('.xstack-card')];
        reordered.forEach((c, i) => {
          const isLast = i === reordered.length - 1;
          c.classList.toggle('is-front', isLast);
          c.style.setProperty('--xdepth', String(reordered.length - 1 - i));
          const b = c.querySelector('[data-xstack-front]');
          if (b) b.setAttribute('data-xstack-front', isLast ? '1' : '0');
        });
        return;
      }
      if (typeof window.KolaFlowOpenModule === 'function' && window.KolaFlowOpenModule(id)) return;
      const ev = picks.find((x) => x.id === id);
      const fallback = safeUrl(ev?.sourceUrl || ev?.rawUrl);
      if (fallback) window.open(fallback, '_blank', 'noopener,noreferrer');
    };
    for (const btn of list.querySelectorAll('[data-home-open-feed]')) {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-home-open-feed') || '';
        openOrPromote(btn.closest('.xstack-card'), id);
      });
    }
    if (typeof window.KolaFlowSyncShelfUpdates === 'function') window.KolaFlowSyncShelfUpdates();
  }

  window.KolaFlowHomeFeed = {
    mount() {
      renderHomeHeroFromStatus();
      if (state.events.length) renderHomeRecentFromFeed();
      else void loadIfNeeded();
    },
    loadIfNeeded,
    applyCatalogFeed,
    refreshCatalogHealth,
    getState: () => state,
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

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('load', (e) => {
      const img = e.target;
      if (!img || !img.matches || !img.matches('img[data-home-fallback-icon]')) return;
      if (img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
    }, true);
    document.addEventListener('error', (e) => {
      const img = e.target;
      if (!img || !img.matches || !img.matches('img[data-home-fallback-icon]')) return;
      img.parentElement?.classList?.remove('has-icon-img');
      img.remove?.();
    }, true);
  }
  window.addEventListener('kolaflow:catalog-update',()=>{applyCatalogFeed(window.KolaCatalogFeed);void refreshCatalogHealth();});
  window.addEventListener('kolaflow:catalog-health-check',()=>{if(window.KolaCatalogFeed)void refreshCatalogHealth();});
  window.addEventListener('kolaflow:identity-change', (ev) => {
    if (ev?.detail?.initial) return;
    observedHealth=null;
    healthRequestId+=1;
    loadGeneration+=1;
    state.loading=false;
    state.error=false;
    const base=window.KolaCatalogFeed?.files?.['status.json'];
    state.status=base?{...base,catalog:{...(base.catalog||{})}}:null;
    const dead=window.KolaCatalogFeed?.files?.['dead-links.json']?.deadUrls;
    state.deadUrls=new Set(Array.isArray(dead)?dead:[]);
    render();
    void loadIfNeeded(true);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watchSurgeTab, { once: true });
  } else {
    watchSurgeTab();
  }
})();
