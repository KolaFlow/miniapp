/* 消费 KolaFlow/catalog/catalog/dist/ 的 status.json 与 changelog.json，
 * 在「更新」页渲染同步/链接健康状态卡与模块变动时间线。
 * 懒加载：仅在 #surge 可见时请求；失败时静默降级，不阻塞原有 Surge 日志。
 */
(() => {
  'use strict';

  const BASE = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/';
  const CACHE_MS = 5 * 60 * 1000;
  const PAGE_STEP = 20;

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
    loadedAt: 0,
    loading: false,
    error: false,
    status: null,
    events: [],
    deadUrls: new Set(),
    filter: 'all',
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

  function renderStatusCards(status) {
    const cat = status?.catalog;
    const link = status?.linkCheck;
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
          <p class="cu-meta">最近成功 · ${esc(fmtTime(cat.lastSuccessAt))}</p>
          <p class="cu-meta">新增 ${Number(cat.added || 0)} · 更新 ${Number(cat.updated || 0)} · 移除 ${Number(cat.removed || 0)}</p>
          <p class="cu-meta">共 ${Number(cat.totalModules || 0)} 个模块 · ${Number(cat.totalSources || 0)} 个来源${fb ? ` · 回退 ${fb}` : ''}</p>
        </article>
      `);
    }

    if (link) {
      const dead = Number(link.dead || 0);
      const dotClass = dead > 0 ? 'cu-dot is-warn' : 'cu-dot';
      cards.push(`
        <article class="cu-card">
          <div class="cu-card-head">
            <span>模块脚本检查</span>
            <span class="${dotClass}" aria-hidden="true"></span>
          </div>
          <p class="cu-meta">最近成功 · ${esc(fmtTime(link.lastSuccessAt))}</p>
          <p class="cu-meta">已探测 ${Number(link.probed || 0)} 条 · 可达 ${Number(link.ok || 0)}</p>
          <p class="cu-meta">失联 ${dead} 条 · 未定 ${Number(link.unknown || 0)} 条</p>
        </article>
      `);
    }

    if (!cards.length) return '';
    return `
      <p class="cu-section-title">同步与链接检查</p>
      <div class="cu-grid">${cards.join('')}</div>
      ${link?.note ? `<p class="cu-note">${esc(link.note)}</p>` : ''}
    `;
  }

  function isDeadEvent(ev) {
    return Boolean(ev && ev.rawUrl && state.deadUrls.has(ev.rawUrl));
  }

  function renderTimeline(events, limit) {
    if (!events.length) {
      return '<p class="cu-section-title">模块更新</p><p class="cu-meta">暂无近期模块变动记录。</p>';
    }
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
    if (!filtered.length) {
      return `<p class="cu-section-title">模块更新 · 共 ${events.length} 条</p>${filterBar}<p class="cu-meta">当前筛选条件下没有记录。</p>`;
    }
    const visible = filtered.slice(0, limit);
    const groups = new Map();
    for (const ev of visible) {
      const key = fmtDayKey(ev.commitDate || ev.updatedAt || ev.detectedAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ev);
    }

    const blocks = [];
    for (const [day, items] of groups.entries()) {
      const rows = items.map((ev) => {
        const kind = ev.kind === 'added' ? 'added' : ev.kind === 'removed' ? 'removed' : 'updated';
        const kindLabel = kind === 'added' ? '新增' : kind === 'removed' ? '移除' : '更新';
        const url = safeUrl(ev.sourceUrl || ev.rawUrl);
        const nameHtml = url
          ? `<a class="cu-event-name" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(ev.name || ev.id)}</a>`
          : `<span class="cu-event-name">${esc(ev.name || ev.id)}</span>`;
        const ver = ev.version ? `<span class="cu-badge">v${esc(String(ev.version).replace(/^v/i, ''))}</span>` : '';
        const src = ev.sourceName ? `<span class="cu-badge">${esc(ev.sourceName)}</span>` : '';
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
        const eventTime = ev.commitDate || ev.updatedAt || ev.detectedAt;
        const msg = ev.commitMessage ? `<p class="cu-event-summary">${esc(ev.commitMessage)}</p>` : '';
        return `
          <article class="cu-event">
            <div class="cu-event-top">
              ${nameHtml}
              ${ver}
              <span class="cu-badge is-${kind}">${kindLabel}</span>
              ${deadBadge}
              ${src}
              <span class="cu-event-time">${esc(fmtRelative(eventTime))}</span>
            </div>
            ${msg}
            ${ev.changeSummary ? `<p class="cu-event-summary">${esc(ev.changeSummary)}</p>` : ''}
            ${(diffs || commitLink) ? `<div class="cu-diffs">${diffs}${commitLink}</div>` : ''}
          </article>
        `;
      }).join('');
      blocks.push(`<div class="cu-day-head"><span>${esc(day)}</span><span>${items.length} 条</span></div>${rows}`);
    }

    const rest = filtered.length - visible.length;
    const moreBtn = rest > 0
      ? `<button class="btn btn-sm btn-outline-secondary cu-more" type="button" data-cu-more>展开其余 ${rest} 条变动</button>`
      : '';

    return `
      <p class="cu-section-title">模块更新 · 共 ${events.length} 条</p>
      ${filterBar}
      <div class="cu-timeline">${blocks.join('')}${moreBtn}</div>
    `;
  }

  function render() {
    const host = document.getElementById('catalog-updates-panel');
    if (!host) return;
    if (state.loading && !state.status) {
      host.innerHTML = '<p class="cu-meta">正在读取目录同步状态…</p>';
      return;
    }
    if (state.error && !state.status) {
      host.innerHTML = '';
      return;
    }
    host.innerHTML = renderStatusCards(state.status) + renderTimeline(state.events, state.limit);
    for (const chip of host.querySelectorAll('[data-cu-filter]')) {
      chip.addEventListener('click', () => {
        state.filter = chip.getAttribute('data-cu-filter') || 'all';
        state.limit = PAGE_STEP;
        render();
      });
    }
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
    if (!host) return;
    if (state.loading) return;
    if (!force && state.loadedAt && Date.now() - state.loadedAt < CACHE_MS) return;

    state.loading = true;
    state.error = false;
    render();
    try {
      const [stResp, clResp, deadResp] = await Promise.all([
        fetch(BASE + 'status.json', { cache: 'no-cache' }),
        fetch(BASE + 'changelog.json', { cache: 'no-cache' }),
        fetch(BASE + 'dead-links.json', { cache: 'no-cache' }).catch(() => null),
      ]);
      if (stResp.ok) {
        state.status = await stResp.json();
      }
      if (clResp.ok) {
        const cl = await clResp.json();
        state.events = Array.isArray(cl?.events) ? cl.events : [];
      }
      if (deadResp && deadResp.ok) {
        const dl = await deadResp.json();
        state.deadUrls = new Set(Array.isArray(dl?.deadUrls) ? dl.deadUrls : []);
      }
      if (!stResp.ok && !clResp.ok) {
        state.error = true;
      } else {
        state.loadedAt = Date.now();
      }
    } catch (_) {
      state.error = true;
    } finally {
      state.loading = false;
      render();
    }
  }

  function watchSurgeTab() {
    const surge = document.getElementById('surge');
    if (!surge) return;
    if (!surge.hidden) void loadIfNeeded();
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
