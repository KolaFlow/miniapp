(() => {
  'use strict';

  // 探索页：全局搜索、对象分组、专题/应用/作者详情与个人筛选。
  // 只通过约定的 KolaCatalog / 宿主桥读取数据，不复制身份、权限或数据源逻辑。
  const PAGE_SIZE = 24;
  const APP_CHILD_LIMIT = 6;
  const PUBLIC_KINDS = ['all', 'apps', 'modules', 'authors', 'topics'];
  const KINDS = new Set([...PUBLIC_KINDS, 'favs', 'following', 'authorsFollowed', 'history', 'updates']);
  const KIND_LABELS = {
    all: '全部', apps: '应用', modules: '模块', authors: '作者', topics: '专题',
    favs: '我的收藏', following: '关注的模块', authorsFollowed: '关注的作者',
    history: '最近查看', updates: '有更新的关注模块',
  };
  const KIND_TAB_LABELS = [
    ['all', '全部'], ['apps', '应用'], ['authors', '作者'],
  ];

  const exploreEl = document.getElementById('explore');
  const searchEl = document.getElementById('explore-search');
  const searchClearEl = document.getElementById('explore-search-clear');
  const kindsEl = document.getElementById('explore-kinds');
  const resultsEl = document.getElementById('explore-results');

  const state = {
    kind: 'all',
    q: '',
    cat: '',
    topic: '',
    app: '',
    author: '',
    limit: PAGE_SIZE,
    showAll: false,
    sortMode: 'latest', // 'latest' | 'az'
    searchFocused: false,
    expandedGroups: new Set(),
    expandedApps: new Set(),
    stack: [],
  };
  let composing = false;
  let inputTimer = 0;
  let scrollTimer = 0;
  let listenersBound = false;
  let extCounter = 0;
  const extKeys = new WeakMap();
  let extVisible = new Map();

  function clampLimit(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= PAGE_SIZE ? Math.min(n, 100000) : PAGE_SIZE;
  }

  function clampScroll(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n >= 0 ? Math.min(n, 10000000) : 0;
  }

  function currentScroll() {
    try { return clampScroll(window.scrollY); } catch { return 0; }
  }

  function isExploreActive() {
    const host = getHost();
    if (host && typeof host.getView === 'function') return host.getView() === 'explore';
    return !exploreEl || !exploreEl.hidden;
  }

  function hasHistory() {
    return typeof history !== 'undefined' && typeof location !== 'undefined';
  }

  function existingInternalBack() {
    if (!hasHistory()) return false;
    const cur = history.state;
    return Boolean(cur && typeof cur === 'object' && cur.view === 'explore' && cur.internalBack === true);
  }

  // 历史状态只保存安全的短标识、分页数与滚动位置，不序列化用户或模块数据。
  function buildHistoryState(internalBack) {
    const entry = {
      view: 'explore',
      kind: state.kind,
      q: state.q,
      topic: state.topic,
      app: state.app,
      author: state.author,
      limit: clampLimit(state.limit),
      scroll: currentScroll(),
    };
    if (internalBack) entry.internalBack = true;
    return entry;
  }

  function cancelPendingSearch() {
    clearTimeout(inputTimer);
    inputTimer = 0;
  }

  function saveCurrentEntry() {
    if (!hasHistory() || !isExploreActive()) return;
    const cur = history.state;
    if (cur && typeof cur === 'object' && cur.view && cur.view !== 'explore') return;
    if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = 0; }
    try { history.replaceState(buildHistoryState(existingInternalBack()), '', location.href); } catch { /* 忽略 */ }
  }

  function persistScroll() {
    if (!hasHistory() || !isExploreActive()) return;
    const cur = history.state;
    if (!cur || typeof cur !== 'object' || cur.view !== 'explore') return;
    if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = 0; }
    try { history.replaceState(buildHistoryState(cur.internalBack === true), '', location.href); } catch { /* 忽略 */ }
  }

  function scheduleScrollSave() {
    if (scrollTimer) return;
    scrollTimer = setTimeout(() => { scrollTimer = 0; persistScroll(); }, 260);
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function icon(name, cls = '') {
    return `<svg class="tabler-icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="tabler-icons.svg#ti-${esc(name)}"></use></svg>`;
  }

  function normalize(value) {
    return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  }

  function getHost() {
    return typeof window !== 'undefined' ? window.__tideHost || null : null;
  }

  function getIndex() {
    const host = getHost();
    if (host && typeof host.getCatalogIndex === 'function') return host.getCatalogIndex();
    return typeof window !== 'undefined' && typeof window.getCatalogIndex === 'function'
      ? window.getCatalogIndex()
      : null;
  }

  function externalStatus() {
    const host = getHost();
    if (host && typeof host.externalState === 'function') {
      try { return host.externalState() || {}; } catch { /* 忽略 */ }
    }
    return { loaded: true, failed: false, stale: false, pending: false };
  }

  function getShelf() {
    const host = getHost();
    if (host && typeof host.shelf === 'function') {
      try { return host.shelf(); } catch { /* 忽略 */ }
    }
    return null;
  }

  function shelfIds(kind) {
    const host = getHost();
    if (host && typeof host.shelfIds === 'function') {
      try { return host.shelfIds(kind); } catch { /* 忽略 */ }
      return [];
    }
    const shelf = getShelf();
    try {
      if (!shelf || typeof shelf.ids !== 'function') return [];
      const list = shelf.ids(kind);
      return Array.isArray(list) ? list.filter((item) => typeof item === 'string' && item) : [];
    } catch { return []; }
  }

  function shelfHas(id) {
    if (!id) return false;
    const host = getHost();
    if (host && typeof host.shelfHasExternal === 'function') {
      try { return host.shelfHasExternal(id); } catch { return false; }
    }
    const shelf = getShelf();
    try { return Boolean(shelf && typeof shelf.has === 'function' && shelf.has(id)); } catch { return false; }
  }

  function shelfFollows(id) {
    if (!id) return false;
    const host = getHost();
    if (host && typeof host.shelfFollows === 'function') {
      try { return host.shelfFollows(id); } catch { return false; }
    }
    const shelf = getShelf();
    try { return Boolean(shelf && typeof shelf.follows === 'function' && shelf.follows(id)); } catch { return false; }
  }

  function shelfFollowsAuthor(name) {
    if (!name) return false;
    const host = getHost();
    if (host && typeof host.shelfFollowsAuthor === 'function') {
      try { return host.shelfFollowsAuthor(name); } catch { return false; }
    }
    const shelf = getShelf();
    try { return Boolean(shelf && typeof shelf.followsAuthor === 'function' && shelf.followsAuthor(name)); } catch { return false; }
  }

  function isOwnFav(key) {
    const host = getHost();
    if (host && typeof host.isOwnFav === 'function') {
      try { return Boolean(host.isOwnFav(key)); } catch { /* 忽略 */ }
    }
    return false;
  }

  function ownFavKeys() {
    const host = getHost();
    if (host && typeof host.ownFavIds === 'function') {
      try { return host.ownFavIds(); } catch { /* 忽略 */ }
    }
    return [];
  }

  function factsText(m) {
    const host = getHost();
    if (host && typeof host.facts === 'function') {
      try {
        const text = host.facts(m);
        if (text) return String(text);
      } catch { /* 忽略 */ }
    }
    return '';
  }

  function ownKey(m) {
    if (!m || typeof m !== 'object') return '';
    const id = typeof m.id === 'string' ? m.id.trim() : '';
    return id || String(m.name ?? '');
  }

  const EXT_ID_RE = /^(?!kolaflow:)[a-z0-9][a-z0-9-]*:[A-Za-z0-9._~-]+$/;

  function isExternalModule(m) {
    if (!m || typeof m !== 'object') return false;
    if (m.ext === true || m.sourceType === 'third_party' || m.sourceType === 'community') return true;
    if (typeof m.source === 'string' && m.source && m.source !== 'kolaflow') return true;
    return typeof m.id === 'string' && EXT_ID_RE.test(m.id);
  }

  function isStableId(value) {
    return typeof value === 'string' && /^[a-z][a-z0-9._-]*:[^\s]+$/i.test(value);
  }

  function stableExtId(x) {
    const id = typeof x?.id === 'string' ? x.id.trim() : '';
    return EXT_ID_RE.test(id) ? id : '';
  }

  function stableOwnId(m) {
    const id = typeof m?.id === 'string' ? m.id.trim() : '';
    return isStableId(id) ? id : '';
  }

  // 直接命中只按稳定来源 ID 去重；缺少稳定 ID 的弱身份条目不按标题合并，同名不同作者也各自保留。
  function uniqueDirectHits(own, external) {
    const seenOwn = new Set();
    const ownOut = [];
    for (const m of Array.isArray(own) ? own : []) {
      const id = stableOwnId(m);
      if (id) {
        if (seenOwn.has(id)) continue;
        seenOwn.add(id);
      }
      ownOut.push(m);
    }
    const seenExt = new Set();
    const extOut = [];
    for (const x of Array.isArray(external) ? external : []) {
      const id = stableExtId(x);
      if (id) {
        if (seenExt.has(id)) continue;
        seenExt.add(id);
      }
      extOut.push(x);
    }
    return { own: ownOut, external: extOut };
  }

  function extCategory(x) {
    if (typeof x?.category === 'string') return x.category || '其它';
    return x?.category?.name ?? '其它';
  }

  function ownSearchText(m) {
    const tags = Array.isArray(m?.tags) ? m.tags : (m?.tag ? [m.tag] : []);
    return normalize([m?.name, m?.category, m?.author, m?.desc, ...tags].join(' '));
  }

  function extSearchText(x) {
    const tags = Array.isArray(x?.tags) ? x.tags : [];
    return normalize([x?.name, x?.description, x?.desc, x?.author, extCategory(x), ...tags].join(' '));
  }

  function isLightAdFree(m) {
    if (!m || m.status === 'removed') return false;
    const abilities = Array.isArray(m.abilities) ? m.abilities : [];
    return m.mitm === '不需要' && abilities.includes('Rule') && !abilities.includes('Script') && !m.script;
  }

  function makeTopic(id, name, dek, iconName, own, external) {
    return { id, name, dek, icon: iconName, own, external };
  }

  const TOPICS = [
    makeTopic('轻量去广告', '轻量去广告', '无需 MITM，也不运行脚本', 'sparkles',
      isLightAdFree, () => false),
    makeTopic('实用面板', '实用面板', '流量、余额与状态面板', 'chart-bar',
      (m) => m?.category === '面板' || /面板|流量|余额|监控|统计/.test(ownSearchText(m)),
      (x) => /面板|流量|余额|监控|统计/.test(extSearchText(x))),
    makeTopic('网络工具', '网络工具', '代理、连通性与网络诊断', 'wifi',
      (m) => ['代理', '其它'].includes(m?.category) || /代理|网络|连通|测速|dns|ip/.test(ownSearchText(m)),
      (x) => extCategory(x) === '网络工具' || /代理|网络|连通|测速|dns/.test(extSearchText(x))),
  ];
  const TOPIC_ALIASES = {
    去广告: makeTopic('去广告', '去广告', '清净浏览，减少干扰', 'shield-lock',
      (m) => m?.category === '去广告' || /去广告|广告拦截|净化/.test(ownSearchText(m)),
      (x) => extCategory(x) === '广告拦截' || /去广告|广告拦截|净化/.test(extSearchText(x))),
    面板: null,
    network: null,
  };
  TOPIC_ALIASES['面板'] = TOPICS[1];
  TOPIC_ALIASES.network = TOPICS[2];

  function resolveTopic(id) {
    const key = String(id || '').trim();
    if (!key) return null;
    const alias = Object.prototype.hasOwnProperty.call(TOPIC_ALIASES, key) ? TOPIC_ALIASES[key] : null;
    return TOPICS.find((topic) => topic.id === key) || alias || null;
  }

  function safeSearch(index, query) {
    if (!index || typeof index.search !== 'function') {
      return { own: [], external: [], apps: [], authors: [] };
    }
    try {
      const result = index.search(query);
      if (!result || typeof result !== 'object') return { own: [], external: [], apps: [], authors: [] };
      return {
        own: Array.isArray(result.own) ? result.own : [],
        external: Array.isArray(result.external) ? result.external.filter((x) => x && x.status !== 'removed' && x.provenanceStatus !== 'converted-hold') : [],
        apps: Array.isArray(result.apps) ? result.apps : [],
        authors: Array.isArray(result.authors) ? result.authors : [],
      };
    } catch {
      return { own: [], external: [], apps: [], authors: [] };
    }
  }

  function directory(index) {
    const all = safeSearch(index, '');
    return {
      own: all.own.filter((m) => m && m.status !== 'removed'),
      external: all.external.filter((x) => x && x.status !== 'removed' && x.provenanceStatus !== 'converted-hold'),
      apps: all.apps,
      authors: all.authors,
    };
  }

  function indexExternalById(index, id) {
    if (!id) return null;
    const host = getHost();
    if (host && typeof host.externalById === 'function') {
      try {
        const found = host.externalById(id);
        if (found) return found;
      } catch { /* 忽略 */ }
    }
    if (index && index.externalById && typeof index.externalById.get === 'function') {
      return index.externalById.get(id) || null;
    }
    return null;
  }

  function extKeyFor(x) {
    if (!x || typeof x !== 'object') return '';
    let key = extKeys.get(x);
    if (!key) {
      key = 'x' + (++extCounter);
      extKeys.set(x, key);
    }
    extVisible.set(key, x);
    return key;
  }

  function versionLabel(value, addPrefix = false) {
    const text = String(value ?? '').trim();
    if (!text) return '';
    if (!addPrefix) return text;
    return /^v/i.test(text) ? text : 'v' + text;
  }

  const TONE_PALETTE = ['teal', 'blue', 'green', 'amber', 'plum'];

  function hashTone(seed) {
    const str = String(seed || 'kolaflow');
    let h = 0;
    for (let i = 0; i < str.length; i += 1) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return TONE_PALETTE[h % TONE_PALETTE.length];
  }

  function ownTone(m) {
    const cat = String(m?.category || '');
    if (cat === '去广告' || cat === '广告拦截') return 'teal';
    if (cat === '面板') return 'blue';
    if (cat === '代理' || cat === '网络工具') return 'plum';
    if (m?.mitm === '需要') return 'amber';
    if (m?.mitm === '不需要') return 'green';
    return 'teal';
  }

  function ownPic(m) {
    const iconId = typeof m?.iconId === 'string' && m.iconId ? m.iconId : 'i-box';
    const fallback = `<svg aria-hidden="true" viewBox="0 0 48 48"><use href="icons.svg#${esc(iconId)}"></use></svg>`;
    const img = typeof m?.icon === 'string' && m.icon
      ? `<img src="${esc(m.icon)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-explore-fallback-icon>`
      : '';
    return `<span class="pic tide-pic" data-tone="${ownTone(m)}" aria-hidden="true">${fallback}${img}</span>`;
  }

  function extModuleIcon(x) {
    const api = typeof window !== 'undefined' ? window.KolaCatalog : null;
    if (api && typeof api.resolveModuleIcon === 'function') {
      try {
        return api.resolveModuleIcon(x, typeof window !== 'undefined' ? window.__KolaFlowModuleIcons : null);
      } catch { /* 忽略，走默认图标 */ }
    }
    return { icon: '', iconId: 'package', iconTone: 'teal' };
  }

  function extPic(x) {
    const resolved = extModuleIcon(x);
    const iconId = resolved.iconId || 'package';
    const tone = resolved.iconTone || 'teal';
    const allowRemote = typeof window === 'undefined' || window.__KOLAFLOW_REMOTE_FALLBACK__ !== false;
    const img = resolved.icon && allowRemote
      ? `<img src="${esc(resolved.icon)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-explore-fallback-icon>`
      : '';
    return `<span class="pic extpic tide-pic tide-extpic" data-tone="${esc(tone)}" aria-hidden="true"><svg class="tabler-icon tide-extpic-svg" aria-hidden="true" focusable="false"><use href="tabler-icons.svg#ti-${esc(iconId)}"></use></svg>${img}</span>`;
  }

  function favButton(kind, id, name) {
    if (!id) return '';
    if (kind === 'own') {
      const on = isOwnFav(id);
      return `<button class="mark tide-mark" type="button" data-self-fav="${esc(id)}" aria-label="${on ? '取消收藏' : '收藏'} ${esc(name)}" aria-pressed="${on}">${icon('bookmark')}</button>`;
    }
    const on = shelfHas(id);
    return `<button class="mark tide-mark" type="button" data-shelf-fav="${esc(id)}" aria-label="${on ? '取消收藏' : '收藏'} ${esc(name)}" aria-pressed="${on}">${icon('bookmark')}</button>`;
  }

  function followButton(id, name) {
    if (!isStableId(id)) return '';
    const on = shelfFollows(id);
    return `<button class="mark tide-mark tide-follow" type="button" data-shelf-follow="${esc(id)}" aria-label="${on ? '取消关注' : '关注'} ${esc(name)}" aria-pressed="${on}">${icon('heart')}</button>`;
  }

  function authorFollowButton(name) {
    const on = shelfFollowsAuthor(name);
    return `<button class="tide-follow-author${on ? ' is-on' : ''}" type="button" data-shelf-author="${esc(name)}" aria-pressed="${on}">${icon('heart', 'tabler-icon-sm')}<span>${on ? '已关注' : '关注作者'}</span></button>`;
  }

  function ownFactsPills(m) {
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

  function ownRow(m) {
    const key = ownKey(m);
    const name = String(m?.name || '未命名模块');
    const version = versionLabel(m?.version);
    return `<article class="tide-item tide-item-own">
      <button class="hit tide-item-hit" type="button" data-explore-self="${esc(key)}" aria-label="查看 ${esc(name)} 详情" title="查看 ${esc(name)} 详情">
        ${ownPic(m)}
        <span class="content tide-item-copy">
          <span class="title tide-item-title"><span class="name">${esc(name)}</span>${version ? `<span class="ver">${esc(version)}</span>` : ''}</span>
          <span class="meta tide-pills">${ownFactsPills(m)}</span>
        </span>
      </button>
      <span class="tide-item-actions">${followButton(key, name)}${favButton('own', key, name)}</span>
    </article>`;
  }

  function ownNameGroupKey(name) {
    return normalize(name);
  }

  // 方案 B 统一排序：自研与外部模块均保留展示；同名（或显式 relation='same'）时自研强制排在前面。
  function mergeUnifiedModules(own, external, index) {
    const unique = uniqueDirectHits(own, external);
    const entries = [];
    const firstOwnIndex = new Map();
    const ownIdToGroup = new Map();

    unique.own.forEach((m) => {
      const key = ownNameGroupKey(m?.name);
      const groupKey = key || Symbol('own');
      if (!firstOwnIndex.has(groupKey)) firstOwnIndex.set(groupKey, entries.length);
      const oid = stableOwnId(m);
      if (oid) ownIdToGroup.set(oid, groupKey);
      entries.push({ type: 'own', item: m, groupKey, order: entries.length });
    });

    unique.external.forEach((x) => {
      let groupKey = ownNameGroupKey(x?.name);
      const eid = stableExtId(x);
      if (eid && index && typeof index.owners === 'function') {
        try {
          const owners = index.owners(eid) || [];
          const sameOwner = owners.find((o) => o && o.relation === 'same' && o.module);
          if (sameOwner) {
            const sameKey = ownNameGroupKey(sameOwner.module.name);
            const oid = stableOwnId(sameOwner.module);
            if (oid && ownIdToGroup.has(oid)) groupKey = ownIdToGroup.get(oid);
            else if (sameKey && firstOwnIndex.has(sameKey)) groupKey = sameKey;
          }
        } catch { /* 忽略 */ }
      }
      if (!groupKey) groupKey = Symbol('ext');
      entries.push({ type: 'ext', item: x, groupKey, order: entries.length });
    });

    entries.sort((a, b) => {
      const ga = firstOwnIndex.has(a.groupKey) ? firstOwnIndex.get(a.groupKey) : a.order;
      const gb = firstOwnIndex.has(b.groupKey) ? firstOwnIndex.get(b.groupKey) : b.order;
      if (ga !== gb) return ga - gb;
      if (a.type !== b.type) return a.type === 'own' ? -1 : 1;
      return a.order - b.order;
    });
    return entries;
  }

  function renderUnifiedRow(entry, index) {
    return entry.type === 'own' ? ownRow(entry.item) : extRow(entry.item, index);
  }

  const PINYIN_BOUNDS = [
    ['A', '阿'], ['B', '八'], ['C', '嚓'], ['D', '哒'], ['E', '妸'], ['F', '发'],
    ['G', '旮'], ['H', '哈'], ['J', '讥'], ['K', '咔'], ['L', '垃'], ['M', '妈'],
    ['N', '拿'], ['O', '噢'], ['P', '趴'], ['Q', '七'], ['R', '然'], ['S', '仨'],
    ['T', '他'], ['W', '挖'], ['X', '夕'], ['Y', '压'], ['Z', '匝'],
  ];

  function initialLetter(name) {
    const raw = String(name || '').trim().replace(/^[^\p{L}\p{N}]+/u, '');
    if (!raw) return '#';
    const ch = raw.charAt(0);
    if (/^[A-Za-z]$/.test(ch)) return ch.toUpperCase();
    if (/^[0-9]$/.test(ch)) return '#';
    if (/[\u4e00-\u9fff]/.test(ch)) {
      let best = '#';
      for (const [letter, bound] of PINYIN_BOUNDS) {
        if (ch.localeCompare(bound, 'zh-Hans-CN') >= 0) best = letter;
        else break;
      }
      return best;
    }
    return '#';
  }

  function foldKey(name) {
    let s = String(name || '').toLowerCase();
    s = s.replace(/\bv?\d+(?:\.\d+){0,3}\b/g, '');
    s = s.replace(/@(?:prod|dev|beta|\$\{[^}]+\})/g, '');
    s = s.replace(/(?:去广告|去廣告|去开屏|去開屏|广告拦截|廣告攔截|应用净化|界面净化|净化|解锁|解鎖|增强|增強|脚本|模块|rmad|adblock|removeads|remove\s*ads|unlock|enhance|pro|lite|plus)/g, '');
    s = s.replace(/[\s\-_·.,:;!?()\[\]{}【】（）「」『』|/\\]+/g, '');
    return s.length >= 2 ? s : '';
  }

  function moduleWeight(entry) {
    const item = entry.item || {};
    let score = 0;
    if (entry.type === 'own') score += 20;
    const upd = String(item.updated || item.updatedAt || '');
    if (upd) {
      const t = Date.parse(upd);
      if (Number.isFinite(t)) {
        const days = Math.max(0, (Date.now() - t) / 86400000);
        score += Math.max(0, Math.round(30 - Math.min(30, days / 3)));
      } else {
        score += 5;
      }
    }
    if (item.version) score += 10;
    if (item.mitm === '不需要') score += 8;
    if (item.author) score += 2;
    if (item.description) score += 2;
    return score;
  }

  function buildFeedFreshnessMap() {
    const map = new Map();
    try {
      const events = window.KolaFlowHomeFeed?.getState?.()?.events;
      if (!Array.isArray(events)) return map;
      for (const ev of events) {
        if (!ev || !ev.id) continue;
        const iso = ev.kind === 'added'
          ? (ev.detectedAt || ev.commitDate || ev.updatedAt || '')
          : (ev.commitDate || ev.updatedAt || ev.detectedAt || '');
        const ms = Date.parse(iso);
        if (Number.isFinite(ms) && ms > (map.get(ev.id) || 0)) map.set(ev.id, ms);
      }
    } catch { /* ignore */ }
    return map;
  }

  function moduleFreshnessMs(entry, feedMap) {
    const item = entry?.item || {};
    let best = 0;
    const id = entry?.type === 'own' ? stableOwnId(item) : stableExtId(item);
    if (id && feedMap && feedMap.has(id)) best = Math.max(best, feedMap.get(id));
    for (const raw of [item.detectedAt, item.updatedAt, item.commitDate, item.updated]) {
      if (!raw) continue;
      const ms = Date.parse(String(raw));
      if (Number.isFinite(ms) && ms > best) best = ms;
    }
    return best;
  }

  function formatShortDate(ms, fallbackItem) {
    if (ms > 0) {
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        const pad = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      }
    }
    const raw = String(fallbackItem?.updated || fallbackItem?.updatedAt || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
  }

  function foldModuleGroups(entries, sortMode = 'latest', feedMap = null) {
    const fmap = feedMap || buildFeedFreshnessMap();
    const buckets = new Map();
    const groups = [];
    for (const entry of entries) {
      const name = String(entry?.item?.name || '').trim();
      const k = foldKey(name);
      if (!k) {
        groups.push({ key: `solo:${entry.order}`, letter: initialLetter(name), name, primary: entry, rest: [], freshness: moduleFreshnessMs(entry, fmap) });
        continue;
      }
      if (!buckets.has(k)) {
        const g = { key: k, letter: initialLetter(name), name, items: [entry] };
        buckets.set(k, g);
        groups.push(g);
      } else {
        buckets.get(k).items.push(entry);
      }
    }
    for (const g of groups) {
      if (!g.items) continue;
      g.items.sort((a, b) => {
        const fa = moduleFreshnessMs(a, fmap);
        const fb = moduleFreshnessMs(b, fmap);
        if (fb !== fa) return fb - fa;
        const diff = moduleWeight(b) - moduleWeight(a);
        if (diff !== 0) return diff;
        if (a.type !== b.type) return a.type === 'own' ? -1 : 1;
        return a.order - b.order;
      });
      g.primary = g.items[0];
      g.rest = g.items.slice(1);
      g.freshness = moduleFreshnessMs(g.primary, fmap);
      g.name = String(g.primary?.item?.name || g.name || '');
      g.letter = initialLetter(g.name);
      delete g.items;
    }
    if (sortMode === 'az') {
      groups.sort((a, b) => {
        if (a.letter !== b.letter) {
          if (a.letter === '#') return 1;
          if (b.letter === '#') return -1;
          return a.letter.localeCompare(b.letter);
        }
        return a.name.localeCompare(b.name, 'zh-Hans-CN');
      });
    } else {
      groups.sort((a, b) => {
        if (b.freshness !== a.freshness) return b.freshness - a.freshness;
        const wdiff = moduleWeight(b.primary) - moduleWeight(a.primary);
        if (wdiff !== 0) return wdiff;
        return a.name.localeCompare(b.name, 'zh-Hans-CN');
      });
    }
    return groups;
  }

  function renderXingCard(entry, index, feedMap = null) {
    const item = entry?.item;
    if (!item || typeof item !== 'object') return '';
    const isOwn = entry.type === 'own';
    const key = isOwn ? '' : extKeyFor(item);
    const id = isOwn ? stableOwnId(item) : stableExtId(item);
    const name = String(item.name || '模块');
    const ver = versionLabel(item.version, true);
    const cat = isOwn ? String(item.category || 'KolaFlow') : extCategory(item);
    const author = String(item.author || item.sourceName || (isOwn ? 'KolaFlow' : '')).trim();
    const authorInitial = author ? Array.from(author.replace(/^@+/, ''))[0]?.toUpperCase() || 'K' : 'K';
    const rawDesc = String(item.description || item.summary || item.subtitle || `${cat}模块`);
    const desc = rawDesc.replace(/\\n|\\r/g, ' ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const dateStr = formatShortDate(moduleFreshnessMs(entry, feedMap), item);
    const dataAttr = isOwn ? `data-explore-own="${esc(id)}"` : `data-explore-ext="${esc(key)}"`;
    const pic = isOwn ? ownPic(item) : extPic(item);
    const actions = `${followButton(id, name)}${favButton(isOwn ? 'own' : 'ext', id, name)}`;
    const avatarFromFeed = item.sourceId
      ? (window.KolaFlowHomeFeed?.getState?.()?.authorsBySource?.get?.(item.sourceId)?.avatar || '')
      : '';
    const avatarUrl = avatarFromFeed || resolveAuthorAvatar({ name: author }, [item]);
    const avatarImg = avatarUrl
      ? `<img class="tide-xing-author-img" src="${esc(avatarUrl)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`
      : '';
    return `<article class="tide-xing-card">
      <div class="tide-xing-top">
        <button class="tide-xing-hit" type="button" ${dataAttr} aria-label="查看 ${esc(name)} 详情">
          ${pic}
          <span class="tide-xing-title-wrap">
            <span class="tide-xing-name">${esc(name)}</span>
            <span class="tide-xing-sub">${ver ? `<span class="ver">${esc(ver)}</span>` : ''}<span class="tide-pill">${esc(cat)}</span></span>
          </span>
        </button>
        <span class="tide-xing-actions">${actions}</span>
      </div>
      ${desc ? `<p class="tide-xing-desc">${esc(desc)}</p>` : ''}
      <div class="tide-xing-foot">
        <span class="tide-xing-author"><span class="tide-xing-author-dot" aria-hidden="true">${esc(authorInitial)}${avatarImg}</span><span>${esc(author || '社区作者')}</span></span>
        ${dateStr ? `<span class="tide-xing-date">${esc(dateStr)}</span>` : ''}
      </div>
    </article>`;
  }

  function renderFoldedGroup(g, index, xingStyle = false, feedMap = null) {
    const primaryHtml = xingStyle ? renderXingCard(g.primary, index, feedMap) : renderUnifiedRow(g.primary, index);
    if (!g.rest || !g.rest.length) return primaryHtml;
    const expanded = state.expandedGroups.has(g.key);
    const stackClass = g.rest.length === 1 ? 'tide-fold-stack is-single' : 'tide-fold-stack';
    const toggle = expanded
      ? `<button class="tide-fold-toggle" type="button" data-explore-toggle-group="${esc(g.key)}" aria-expanded="true">收起其他版本 ▴</button>`
      : `<div class="${stackClass}"><button class="tide-fold-toggle" type="button" data-explore-toggle-group="${esc(g.key)}" aria-expanded="false">另有 ${g.rest.length} 个版本 · 点击展开 ▾</button></div>`;
    const children = expanded ? `<div class="tide-fold-children">${g.rest.map((e) => (xingStyle ? renderXingCard(e, index, feedMap) : renderUnifiedRow(e, index))).join('')}</div>` : '';
    return `<div class="tide-fold-group">${primaryHtml}${children}${toggle}</div>`;
  }

  function ownersLabel(index, id) {
    if (!id || !index || typeof index.owners !== 'function') return '';
    let owners = [];
    try { owners = index.owners(id) || []; } catch { owners = []; }
    const names = owners.map((entry) => entry?.module?.name).filter(Boolean);
    if (!names.length) return '';
    return `<span class="tide-owner">相关版本：${esc([...new Set(names)].join('、'))}</span>`;
  }

  function extRow(x, index, opts = {}) {
    if (!x || typeof x !== 'object') return '';
    const key = extKeyFor(x);
    const id = stableExtId(x);
    const name = String(x.name || '模块');
    const author = String(x.author || '').trim();
    const category = extCategory(x);
    const version = versionLabel(x.version, true);
    const owners = opts.hideOwners ? '' : ownersLabel(index, id);
    return `<article class="tide-item">
      <button class="hit tide-item-hit" type="button" data-explore-ext="${esc(key)}" aria-label="查看 ${esc(name)} 详情" title="查看 ${esc(name)} 详情">
        ${extPic(x)}
        <span class="content tide-item-copy">
          <span class="title tide-item-title"><span class="name">${esc(name)}</span>${version ? `<span class="ver">${esc(version)}</span>` : ''}</span>
          <span class="meta tide-pills"><span class="tide-pill">${esc(category)}</span>${author ? `<span class="tide-meta-note">${esc(author)}</span>` : ''}</span>
          ${owners}
        </span>
      </button>
      <span class="tide-item-actions">${followButton(id, name)}${favButton('ext', id, name)}</span>
    </article>`;
  }

  function statusNote() {
    const st = externalStatus();
    if (!st.loaded && st.pending) {
      return `<div class="tide-skeleton tide-loading" role="status" aria-live="polite">
        <div class="tide-skeleton-row"><span class="tide-skeleton-bar tide-skeleton-icon" aria-hidden="true"></span><span class="tide-skeleton-lines" aria-hidden="true"><span class="tide-skeleton-bar is-title"></span><span class="tide-skeleton-bar is-sub"></span></span></div>
        <div class="tide-skeleton-row"><span class="tide-skeleton-bar tide-skeleton-icon" aria-hidden="true"></span><span class="tide-skeleton-lines" aria-hidden="true"><span class="tide-skeleton-bar is-title"></span><span class="tide-skeleton-bar is-sub"></span></span></div>
        <div class="tide-skeleton-status">${icon('loader-2', 'tabler-icon-sm')}<span>模块目录加载中…</span></div>
      </div>`;
    }
    if (!st.loaded && st.failed) {
      return `<div class="tide-error" role="alert"><span>模块索引加载失败，请检查网络后重试</span><button class="link tide-link" type="button" data-explore-retry>重试</button></div>`;
    }
    if (st.stale) {
      return `<div class="tide-note tide-stale" role="status"><span>索引刷新失败，当前显示离线缓存</span><button class="link tide-link" type="button" data-explore-retry>重试</button></div>`;
    }
    return '';
  }

  function ensureExternalIfNeeded() {
    const st = externalStatus();
    if (st.loaded || st.failed || !st.pending) return;
    const host = getHost();
    if (host && typeof host.ensureExternal === 'function') {
      try { host.ensureExternal(); } catch { /* 忽略 */ }
    }
  }

  function retryExternal() {
    const host = getHost();
    if (host && typeof host.retryExternal === 'function') {
      try { host.retryExternal(); } catch { /* 忽略 */ }
    } else if (host && typeof host.ensureExternal === 'function') {
      try { host.ensureExternal(); } catch { /* 忽略 */ }
    }
    render();
  }

  function moreButton(remaining) {
    if (remaining <= 0) return '';
    return `<button class="primary tide-more" type="button" data-explore-more>加载更多（还有 ${remaining} 条）</button>`;
  }

  function sectionHead(title, right = '') {
    return `<div class="line tide-line"><h2>${esc(title)}</h2>${right}</div>`;
  }

  function backMarkup(label = '返回') {
    return `<div class="top tide-top"><button class="link tide-link" type="button" data-explore-back>${icon('arrow-left')} ${esc(label)}</button></div>`;
  }

  function sourceSummary(result) {
    const st = externalStatus();
    const unique = uniqueDirectHits(result.own, result.external);
    const own = unique.own.length;
    if (!st.loaded && st.pending) return `已载入 ${own} · 更多模块加载中…`;
    if (!st.loaded && st.failed) return `已载入 ${own} 个模块`;
    const total = own + unique.external.length;
    return `共 ${total} 个模块${st.stale ? '（离线缓存）' : ''}`;
  }

  function tagOrClear(query) {
    if (!query && state.kind === 'all' && !state.topic && !state.app && !state.author) return '';
    return `<button class="link tide-link" type="button" data-explore-clear>清空条件</button>`;
  }

  function renderTopicsList(matchedTopics, all) {
    if (!matchedTopics.length) return '';
    const st = externalStatus();
    return `<section class="tide-section" aria-label="专题">
      ${sectionHead('专题')}
      <div class="tide-topic-list">
        ${matchedTopics.map((topic) => {
          const ownCount = all.own.filter((m) => topic.own(m)).length;
          const extCount = st.loaded ? all.external.filter((x) => topic.external(x)).length : 0;
          const countText = st.loaded
            ? `${ownCount + extCount} 个模块`
            : (!st.failed ? `${ownCount} 个模块 · 目录加载中` : `${ownCount} 个模块 · 目录暂不可用`);
          return `<button class="tide-topic-card" type="button" data-explore-topic="${esc(topic.id)}">
            <span class="tile">${icon(topic.icon)}</span>
            <span class="tide-topic-card-copy"><strong>${esc(topic.name)}</strong><span class="meta">${esc(topic.dek)}</span><span class="meta">${esc(countText)}</span></span>
            ${icon('chevron-right')}
          </button>`;
        }).join('')}
      </div>
    </section>`;
  }

  function renderAppsList(list, index, limit, options = {}) {
    if (!list.length) return '';
    const visible = list.slice(0, limit);
    return `<section class="tide-section" aria-label="应用">
      ${sectionHead('应用')}
      <div class="tide-app-list">${visible.map((app) => renderAppCard(app, index, options)).join('')}</div>
      ${moreButton(list.length - visible.length)}
    </section>`;
  }

  function appCountsText(own, same, related) {
    return [
      own.length ? `KolaFlow ${own.length}` : '',
      same.length ? `同类 ${same.length}` : '',
      related.length ? `相关功能（非替代） ${related.length}` : '',
    ].filter(Boolean).join(' · ');
  }

  function renderAppCard(app, index, options = {}) {
    if (!app || typeof app !== 'object') return '';
    const appId = String(app.id || app.name || '').trim();
    const name = String(app.name || '未命名应用');
    const modules = Array.isArray(app.modules) ? app.modules : [];
    const own = modules.filter((m) => m && !isExternalModule(m));
    const same = Array.isArray(app.same) ? app.same.filter(Boolean) : [];
    const related = Array.isArray(app.related) ? app.related.filter(Boolean) : [];
    const counts = appCountsText(own, same, related);
    if (options.summaryOnly) {
      const result = options.result || {};
      const directOwn = new Set(Array.isArray(result.own) ? result.own : []);
      const directExt = new Set(Array.isArray(result.external) ? result.external : []);
      const ownHits = own.filter((m) => directOwn.has(m)).length;
      const extHits = [...same, ...related].filter((x) => directExt.has(x)).length;
      const directText = `直接命中 ${ownHits + extHits} 项`;
      const collectedText = `应用收录：${counts || '暂无已核定模块'}`;
      return `<article class="tide-app-card tide-app-summary">
        <button class="tide-app-head" type="button" data-explore-app="${esc(appId)}" aria-label="查看应用 ${esc(name)}：${esc(directText)}；${esc(collectedText)}">
          <span class="tide-app-name">${esc(name)}</span>
          <span class="meta">${esc(directText)}</span>
          ${icon('chevron-right')}
        </button>
        <p class="tide-app-scope">${esc(collectedText)} · 完整同类与相关功能请进入应用查看</p>
      </article>`;
    }
    const feedMap = buildFeedFreshnessMap();
    const combined = [
      ...own.map((item, i) => ({ type: 'own', item, order: i })),
      ...same.map((item, i) => ({ type: 'ext', item, order: own.length + i })),
      ...related.map((item, i) => ({ type: 'ext', item, order: own.length + same.length + i })),
    ];
    combined.sort((a, b) => {
      const fa = moduleFreshnessMs(a, feedMap);
      const fb = moduleFreshnessMs(b, feedMap);
      if (fb !== fa) return fb - fa;
      if (a.type !== b.type) return a.type === 'own' ? -1 : 1;
      return a.order - b.order;
    });
    const primary = combined[0];
    const rest = combined.slice(1);
    const expanded = state.expandedApps.has(appId);
    const renderEntry = (e) => (e.type === 'own' ? ownRow(e.item) : extRow(e.item, index, { hideOwners: true }));
    const stackClass = rest.length === 1 ? 'tide-fold-stack is-single' : 'tide-fold-stack';
    const restHtml = rest.length
      ? (expanded
        ? `<div class="tide-fold-children">${rest.map(renderEntry).join('')}</div>
           <button class="tide-fold-toggle" type="button" data-explore-toggle-app="${esc(appId)}" aria-expanded="true">收起其他 ${rest.length} 个模块 ▴</button>`
        : `<div class="${stackClass}"><button class="tide-fold-toggle" type="button" data-explore-toggle-app="${esc(appId)}" aria-expanded="false">其余 ${rest.length} 个同类/相关模块 · 点击展开 ▾</button></div>`)
      : '';
    return `<article class="tide-app-card tide-app-compact">
      <button class="tide-app-head" type="button" data-explore-app="${esc(appId)}" aria-label="查看应用 ${esc(name)}">
        <span class="tide-app-name">${esc(name)}</span>
        <span class="meta">${esc(counts || '暂无已核定模块')}</span>
        ${icon('chevron-right')}
      </button>
      ${primary ? `<div class="tide-items">${renderEntry(primary)}</div>` : ''}
      ${restHtml}
    </article>`;
  }

  function renderAuthorsList(list, limit) {
    if (!list.length) return '';
    const visible = list.slice(0, limit);
    return `<section class="tide-section" aria-label="作者">
      ${sectionHead('作者')}
      <div class="tide-author-list">${visible.map(authorCard).join('')}</div>
      ${moreButton(list.length - visible.length)}
    </section>`;
  }

  const BROWSE_CATS = [
    { id: 'adblock', label: '广告拦截', match: (x) => /广告|去广|adblock|ad\b/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'purify', label: '应用净化', match: (x) => /净化|精简|purify|clean/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'unlock', label: '应用解锁', match: (x) => /解锁|会员|vip|unlock/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'streaming', label: '流媒体', match: (x) => /流媒体|youtube|netflix|spotify|bilibili|emby|disney|tiktok|音乐|视频/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'script', label: '脚本增强', match: (x) => /脚本|签到|增强|script|enhance|task/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'apple', label: 'Apple 服务', match: (x) => /apple|siri|icloud|testflight|weatherkit|mapkit|iringo|定位|天气/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'subtitle', label: '字幕翻译', match: (x) => /字幕|翻译|dualsubs|translate|subtitle/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'routing', label: '规则分流', match: (x) => /分流|规则|重定向|redirect|rewrite/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
    { id: 'network', label: '网络工具', match: (x) => /网络|代理|节点|面板|流量|dns|proxy|panel|mtproto/i.test(`${x.category || ''} ${x.rawCategory || ''} ${x.name || ''}`) },
  ];

  function renderCategoryGrid(all) {
    const pool = [...(all.own || []), ...(all.external || [])];
    if (!pool.length) return '';
    const st = externalStatus();
    const loading = Boolean(st.pending && !st.loaded);
    const allBtn = `<button class="tide-cat-pill${!state.cat ? ' is-active' : ''}" type="button" data-explore-cat-clear aria-pressed="${!state.cat}"${loading ? ' disabled' : ''}>
      <span class="tide-cat-label">全部</span>
      <span class="tide-cat-count">${pool.length}</span>
    </button>`;
    return `<section class="tide-cat-grid" aria-label="快捷分类"${loading ? ' aria-busy="true"' : ''}>
      ${allBtn}
      ${BROWSE_CATS.map((cat) => {
        const count = pool.filter((x) => cat.match(x)).length;
        const active = state.cat === cat.id;
        return `<button class="tide-cat-pill${active ? ' is-active' : ''}" type="button" data-explore-cat="${esc(cat.id)}" aria-pressed="${active}"${loading ? ' disabled' : ''}>
          <span class="tide-cat-label">${esc(cat.label)}</span>
          <span class="tide-cat-count">${count}</span>
        </button>`;
      }).join('')}
    </section>`;
  }

  function resolveAuthorAvatar(author, modules) {
    if (typeof window !== 'undefined' && window.__KOLAFLOW_REMOTE_FALLBACK__ === false) return '';
    const name = String(author?.name || '').trim();
    if (!name || /未注明|综合优化/.test(name)) return '';
    for (const m of modules) {
      const owner = String(m?.avatarOwner || '').trim();
      if (owner && /^[A-Za-z0-9-]+$/.test(owner)) {
        return `https://github.com/${encodeURIComponent(owner)}.png?size=80`;
      }
    }
    if (/^[A-Za-z0-9-]+$/.test(name) && name.length <= 39) {
      return `https://github.com/${encodeURIComponent(name)}.png?size=80`;
    }
    return '';
  }

  function authorCard(author) {
    if (!author || typeof author !== 'object') return '';
    const name = String(author.name || '').trim();
    if (!name) return '';
    const modules = Array.isArray(author.modules) ? author.modules : [];
    const st = externalStatus();
    const summary = modules.length
      ? `${modules.length} 个模块`
      : (!st.loaded && st.pending ? '模块目录加载中…' : (!st.loaded && st.failed ? '模块目录暂不可用' : '0 个模块'));
    const initialRaw = name.replace(/^@+/, '').trim();
    const initial = (Array.from(initialRaw)[0] || '?').toUpperCase();
    let hash = 0;
    for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
    const tone = hash % 5;
    const avatarUrl = resolveAuthorAvatar(author, modules);
    const imgHtml = avatarUrl
      ? `<img class="tide-author-avatar-img" src="${esc(avatarUrl)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`
      : '';
    return `<article class="tide-author-card">
      <button class="tide-author-hit" type="button" data-explore-author="${esc(name)}" aria-label="查看作者 ${esc(name)}">
        <span class="tide-author-avatar tone-${tone}" aria-hidden="true"><span class="tide-author-initial">${esc(initial)}</span>${imgHtml}</span>
        <span class="tide-author-body">
          <span class="tide-author-name">${esc(name)}</span>
          <span class="meta">${esc(summary)}</span>
        </span>
      </button>
      ${authorFollowButton(name)}
    </article>`;
  }

  function renderModulesSection(own, external, index, limit, title = '模块') {
    const merged = mergeUnifiedModules(own, external, index);
    if (!merged.length) return '';
    const visible = merged.slice(0, limit);
    const remaining = merged.length - visible.length;
    return `<section class="tide-section" aria-label="${esc(title)}">
      ${sectionHead(title)}
      <div class="tide-items">${visible.map((entry) => renderUnifiedRow(entry, index)).join('')}</div>
      ${moreButton(remaining)}
    </section>`;
  }

  const RECENT_SEARCH_KEY = 'kolaflow_recent_searches';
  const MAX_RECENT_SEARCHES = 6;

  function loadRecentSearches() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_SEARCH_KEY) : null;
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string' && s.trim()).slice(0, MAX_RECENT_SEARCHES) : [];
    } catch { return []; }
  }

  function saveRecentSearch(term) {
    const clean = String(term || '').trim();
    if (!clean || clean.length > 60) return;
    try {
      const list = [clean, ...loadRecentSearches().filter((s) => s !== clean)].slice(0, MAX_RECENT_SEARCHES);
      if (typeof localStorage !== 'undefined') localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(list));
    } catch { /* 存储不可用时静默忽略 */ }
  }

  function clearRecentSearches() {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(RECENT_SEARCH_KEY);
    } catch { /* 忽略 */ }
  }

  function renderSuggestions(all, index, limit) {
    const recent = loadRecentSearches();
    const recentHtml = recent.length
      ? `<section class="tide-suggest" aria-label="最近搜索">
          <div class="line tide-line"><h2>最近搜索</h2><button class="link tide-link" type="button" data-explore-clear-recent>清除</button></div>
          <div class="tide-chips">${recent.map((q) => `<button class="tide-chip tide-chip-query" type="button" data-explore-suggest="${esc(q)}">${esc(q)}</button>`).join('')}</div>
        </section>`
      : '';
    const topicButtons = TOPICS.map((topic) => `<button class="tide-chip" type="button" data-explore-topic="${esc(topic.id)}">${esc(topic.name)}</button>`);
    const topApps = [...(all.apps || [])]
      .sort((a, b) => (b?.modules?.length || 0) - (a?.modules?.length || 0))
      .slice(0, 3);
    const appButtons = topApps
      .filter((app) => app && app.name)
      .map((app) => `<button class="tide-chip" type="button" data-explore-app="${esc(app.id || app.name)}">${esc(app.name)}</button>`);
    const topAuthors = [...(all.authors || [])]
      .sort((a, b) => (b?.modules?.length || 0) - (a?.modules?.length || 0))
      .slice(0, 3);
    const authorButtons = topAuthors
      .filter((author) => author && author.name)
      .map((author) => `<button class="tide-chip" type="button" data-explore-author="${esc(author.name)}">${esc(author.name)}</button>`);
    const recentOwn = [...(all.own || [])]
      .sort((a, b) => String(b?.updated || '').localeCompare(String(a?.updated || '')))
      .slice(0, 4);
    const queryButtons = recentOwn
      .filter((m) => m && m.name)
      .map((m) => `<button class="tide-chip tide-chip-query" type="button" data-explore-suggest="${esc(m.name)}">${esc(m.name)}</button>`);
    const chips = [...topicButtons, ...appButtons, ...authorButtons, ...queryButtons];
    if (!chips.length) return recentHtml;
    return `${recentHtml}<section class="tide-suggest" aria-label="搜索建议">
      <div class="line tide-line"><h2>试试这些</h2><span class="meta">来自当前目录的真实条目</span></div>
      <div class="tide-chips">${chips.join('')}</div>
    </section>`;
  }

  function renderNoQuery(index) {
    const all = directory(index);
    const st = externalStatus();
    if (state.kind === 'apps') {
      const apps = buildMergedApps(all, index);
      if (!apps.length) {
        return statusNote() + `<div class="empty tide-empty">${icon('search')}<h3>还没有可浏览的应用</h3><p class="intro">${st.pending && !st.loaded ? '模块目录加载中，稍候会自动出现。' : '目录中暂无已核定的应用分组。'}</p></div>`;
      }
      return statusNote() + renderAppsList(apps, index, state.limit);
    }
    if (state.kind === 'authors') {
      const authors = all.authors;
      if (!authors.length) {
        return statusNote() + `<div class="empty tide-empty">${icon('users')}<h3>还没有作者条目</h3><p class="intro">${st.pending && !st.loaded ? '模块目录加载中，稍候会自动出现。' : '目录中暂无署名作者。'}</p></div>`;
      }
      return statusNote() + renderAuthorsList(authors, state.limit);
    }
    if (state.kind === 'topics') {
      return statusNote() + renderTopicsList(TOPICS, all);
    }
    if (state.kind === 'modules') state.kind = 'all';
    // 全部视图：点击搜索框后展示独立搜索建议面板；默认按最新收录/最近更新排序，支持一键切换杏九风格 A-Z 索引。
    if (state.searchFocused && !state.q.trim()) {
      return `<div class="tide-search-panel">
        <div class="tide-search-panel-head"><button class="link tide-link" type="button" data-explore-close-search>完成</button></div>
        ${renderSuggestions(all, index, state.limit)}
      </div>`;
    }
    const activeCat = state.cat ? BROWSE_CATS.find((c) => c.id === state.cat) : null;
    const filteredOwn = activeCat ? (all.own || []).filter((x) => activeCat.match(x)) : (all.own || []);
    const filteredExternal = activeCat ? (all.external || []).filter((x) => activeCat.match(x)) : (all.external || []);
    const merged = mergeUnifiedModules(filteredOwn, filteredExternal, index);
    const feedMap = buildFeedFreshnessMap();
    const xingMode = state.showAll || state.sortMode === 'az';
    const effectiveSort = xingMode ? (state.sortMode === 'az' ? 'az' : 'az') : 'latest';
    const groups = foldModuleGroups(merged, state.sortMode, feedMap);
    const showAll = state.showAll;
    const visible = showAll ? groups : groups.slice(0, state.limit);
    const remaining = showAll ? 0 : groups.length - visible.length;
    const summaryText = `${groups.length} 组`;
    const sectionTitle = activeCat ? `${activeCat.label}` : '全部模块';
    const sortLabel = state.sortMode === 'az' ? 'A–Z' : '按最新';
    const sectionExtra = `<div class="tide-head-right"><span class="meta">${esc(summaryText)}</span><button class="tide-sort-pill${state.sortMode === 'az' ? ' is-az' : ''}" type="button" data-explore-sort aria-pressed="${state.sortMode === 'az'}">${sortLabel}</button></div>`;
    let bodyHtml = '';
    if (xingMode && state.sortMode === 'az' && visible.length) {
      const letters = [];
      const letterSeen = new Set();
      const chunks = [];
      for (const g of visible) {
        if (!letterSeen.has(g.letter)) {
          letterSeen.add(g.letter);
          letters.push(g.letter);
          chunks.push(`<div class="tide-az-head" id="tide-az-${esc(g.letter === '#' ? 'num' : g.letter)}">${esc(g.letter)}</div>`);
        }
        chunks.push(renderFoldedGroup(g, index, true, feedMap));
      }
      syncAzRail(new Set(letters));
      bodyHtml = `<div class="tide-xing-list tide-has-rail">${chunks.join('')}</div>`;
    } else {
      syncAzRail(null);
      bodyHtml = `<div class="tide-xing-list">${visible.map((g) => renderFoldedGroup(g, index, true, feedMap)).join('')}</div>`;
    }
    const expandBtn = remaining > 0
      ? `<button class="primary tide-more" type="button" data-explore-more>展开全部（共 ${groups.length} 组）</button>`
      : '';
    return `${statusNote()}
      ${renderCategoryGrid(all)}
      ${visible.length ? `<section class="tide-section" aria-label="${esc(sectionTitle)}">
        ${sectionHead(sectionTitle, sectionExtra)}
        ${bodyHtml}
      </section>` : ''}
      ${expandBtn}
      ${!visible.length && !(!st.loaded && st.pending) ? emptyMarkup(activeCat ? `「${activeCat.label}」下暂无可展示的模块` : '目录中暂时没有可展示的模块') : ''}`;
  }

  function emptyMarkup(title, text = '') {
    return `<div class="empty tide-empty">${icon('search')}<h3>${esc(title)}</h3>${text ? `<p class="intro">${esc(text)}</p>` : ''}<button class="link tide-link" type="button" data-explore-clear>浏览全部模块</button></div>`;
  }

  function renderQuery(index, result) {
    const q = state.q.trim();
    const all = directory(index);
    if (state.kind === 'apps') {
      if (!result.apps.length) return noMatchMarkup(q, all);
      return statusNote() + renderAppsList(result.apps, index, state.limit);
    }
    if (state.kind === 'authors') {
      if (!result.authors.length) return noMatchMarkup(q, all);
      return statusNote() + renderAuthorsList(result.authors, state.limit);
    }
    if (state.kind === 'topics') {
      const nq = normalize(q);
      const matched = TOPICS.filter((topic) => normalize(topic.name + ' ' + topic.dek).includes(nq));
      if (!matched.length) return noMatchMarkup(q, all);
      return statusNote() + renderTopicsList(matched, all);
    }
    if (state.kind === 'modules') {
      if (!uniqueDirectHits(result.own, result.external).own.length && !uniqueDirectHits(result.own, result.external).external.length) return noMatchMarkup(q, all);
      return statusNote() + `<div class="line tide-line tide-result-meta"><span class="meta" role="status">${esc(sourceSummary(result))}</span>${tagOrClear(q)}</div>` +
        renderModulesSection(result.own, result.external, index, state.limit, '模块');
    }
    // 全部：应用只保留可下钻摘要；直接命中按稳定 ID 去重后完整列出，避免同一对象重复入口。
    const nq = normalize(q);
    const matchedTopics = TOPICS.filter((topic) => normalize(topic.name + ' ' + topic.dek).includes(nq));
    const unique = uniqueDirectHits(result.own, result.external);
    const hasAny = result.apps.length || unique.own.length || unique.external.length || result.authors.length || matchedTopics.length;
    if (!hasAny) return noMatchMarkup(q, all);
    return `${statusNote()}
      <div class="line tide-line tide-result-meta"><span class="meta" role="status">${esc(sourceSummary(result))}</span>${tagOrClear(q)}</div>
      ${renderAppsList(result.apps, index, state.limit, { summaryOnly: true, result })}
      ${renderModulesSection(result.own, result.external, index, state.limit, '模块')}
      ${renderAuthorsList(result.authors, state.limit)}
      ${renderTopicsList(matchedTopics, all)}`;
  }

  function noMatchMarkup(q, all) {
    const st = externalStatus();
    const suggestions = renderSuggestions(all, getIndex(), state.limit);
    if (!st.loaded && st.pending) {
      return `<div class="empty tide-empty" role="status">${icon('loader-2')}<h3>正在搜索「${esc(q)}」…</h3><p class="intro">正在补全目录检索结果，请稍候。</p></div>${suggestions}`;
    }
    if (!st.loaded && st.failed) {
      return `<div class="empty error-state tide-empty" role="alert">${icon('alert-circle')}<h3>模块索引加载失败，搜索暂不完整</h3><p class="intro">无法读取模块索引，请检查网络后重试；暂时不能确认「${esc(q)}」是否有更多匹配结果。</p><button class="link tide-link" type="button" data-explore-retry>重试</button></div>${suggestions}`;
    }
    if (st.stale) {
      return `<div class="empty tide-empty tide-stale" role="status">${icon('search')}<h3>离线缓存未找到「${esc(q)}」的匹配结果</h3><p class="intro">外部索引刷新失败，当前只检索已缓存的条目；重试后可补全最新结果。</p><button class="link tide-link" type="button" data-explore-retry>重试</button></div>${suggestions}`;
    }
    return emptySearch(q, all);
  }

  function emptySearch(q, all) {
    const suggestions = renderSuggestions(all, getIndex(), state.limit);
    return `<div class="empty tide-empty">${icon('search')}<h3>没有匹配「${esc(q)}」的结果</h3><p class="intro">试试更短的关键词，或换一个对象分类。</p><button class="link tide-link" type="button" data-explore-clear>浏览全部模块</button></div>${suggestions}`;
  }

  function renderTopicDetail(index, topic) {
    const all = directory(index);
    const st = externalStatus();
    const own = all.own.filter((m) => topic.own(m));
    const external = all.external.filter((x) => topic.external(x));
    const merged = mergeUnifiedModules(own, external, index);
    const visible = merged.slice(0, state.limit);
    const remaining = merged.length - visible.length;
    const countText = st.loaded
      ? `共 ${merged.length} 个模块`
      : (!st.failed ? `已载入 ${own.length} · 更多加载中…` : `共 ${own.length} 个模块`);
    return `${backMarkup('返回')}
      <header class="tide-detail-head">
        <span class="tile">${icon(topic.icon)}</span>
        <div><h1>${esc(topic.name)}</h1><p class="meta">${esc(topic.dek)}</p></div>
      </header>
      <div class="line tide-line"><span class="meta" role="status">${esc(countText)}</span></div>
      ${statusNote()}
      ${visible.length ? `<div class="tide-items">${visible.map((entry) => renderUnifiedRow(entry, index)).join('')}</div>` : ''}
      ${moreButton(remaining)}
      ${!merged.length && !(!st.loaded && st.pending) ? emptyMarkup('这个专题暂时没有模块', '筛选规则保持真实，不会用占位条目凑数。') : ''}`;
  }

  function findApp(index, key) {
    const target = String(key || '').trim();
    if (!target) return null;
    const apps = directory(index).apps;
    return apps.find((app) => {
      if (!app) return false;
      const aliases = Array.isArray(app.aliases) ? app.aliases : [];
      return String(app.id || '') === target || app.name === target || aliases.includes(target);
    }) || null;
  }

  function cleanExternalAppLabel(rawName) {
    let s = String(rawName || '').trim();
    s = s.replace(/\s*\bv?\d+(?:\.\d+){0,3}\b/g, '');
    s = s.replace(/[\s\-_·]*(?:去广告|去廣告|去开屏|去開屏|广告拦截|廣告攔截|应用净化|界面净化|净化|解锁|解鎖|增强|增強|脚本|模块|rmad|adblock|removeads|remove\s*ads)\s*$/ig, '');
    s = s.replace(/[\s\-_·【】\[\]()（）]+$/g, '').trim();
    return s || String(rawName || '').trim();
  }

  function buildMergedApps(all, index) {
    const curated = Array.isArray(all?.apps) ? all.apps : [];
    const seenExtIds = new Set();
    const curatedKeys = new Set();
    for (const app of curated) {
      if (app?.name) {
        const k = foldKey(app.name);
        if (k) curatedKeys.add(k);
      }
      for (const list of [app?.same, app?.related]) {
        if (!Array.isArray(list)) continue;
        for (const x of list) {
          const eid = stableExtId(x);
          if (eid) seenExtIds.add(eid);
        }
      }
    }
    const extBuckets = new Map();
    for (const x of (all?.external || [])) {
      if (!x || typeof x !== 'object') continue;
      const eid = stableExtId(x);
      if (eid && seenExtIds.has(eid)) continue;
      const k = foldKey(x.name);
      if (!k || curatedKeys.has(k)) continue;
      if (!extBuckets.has(k)) {
        extBuckets.set(k, {
          id: `extapp:${k}`,
          name: cleanExternalAppLabel(x.name),
          modules: [],
          same: [],
          related: [],
          isExternalOnly: true,
        });
      }
      extBuckets.get(k).same.push(x);
    }
    const feedMap = buildFeedFreshnessMap();
    const extApps = [...extBuckets.values()].sort((a, b) => {
      if (b.same.length !== a.same.length) return b.same.length - a.same.length;
      const fa = Math.max(0, ...a.same.map((x) => moduleFreshnessMs({ type: 'ext', item: x }, feedMap)));
      const fb = Math.max(0, ...b.same.map((x) => moduleFreshnessMs({ type: 'ext', item: x }, feedMap)));
      if (fb !== fa) return fb - fa;
      return a.name.localeCompare(b.name, 'zh-Hans-CN');
    });
    return [...curated, ...extApps];
  }

  function renderAppDetail(index, key) {
    const app = findApp(index, key) || buildMergedApps(directory(index), index).find((a) => a && (String(a.id || '') === String(key || '') || a.name === key)) || null;
    const st = externalStatus();
    if (!app) {
      if (!st.loaded && st.pending) return backMarkup('返回') + statusNote();
      return backMarkup('返回') + emptyMarkup('没有找到这个应用', '应用分组由人工核定，不会按名称猜测。');
    }
    const modules = Array.isArray(app.modules) ? app.modules : [];
    const own = modules.filter((m) => m && !isExternalModule(m));
    const same = Array.isArray(app.same) ? app.same.filter(Boolean) : [];
    const related = Array.isArray(app.related) ? app.related.filter(Boolean) : [];
    const counts = appCountsText(own, same, related);
    return `${backMarkup('返回')}
      <header class="tide-detail-head">
        <div><h1>${esc(app.name || key)}</h1><p class="meta">${esc(counts || '暂无已核定模块')}</p></div>
      </header>
      <p class="tide-app-scope">应用收录范围：同类模块与相关功能（非替代）分组展示；相关功能只是功能相关，不是替代品。</p>
      ${statusNote()}
      ${own.length ? `<div class="tide-subgroup"><h3>KolaFlow <span>${own.length}</span></h3><div class="tide-items">${own.slice(0, state.limit).map(ownRow).join('')}</div>${own.length > state.limit ? moreButton(own.length - state.limit) : ''}</div>` : ''}
      ${same.length ? `<div class="tide-subgroup"><h3>同类模块 <span>${same.length}</span></h3><p class="tide-subgroup-note">同 App、同主要功能；仅作对照。</p><div class="tide-items">${same.slice(0, state.limit).map((x) => extRow(x, index, { hideOwners: true })).join('')}</div>${same.length > state.limit ? moreButton(same.length - state.limit) : ''}</div>` : ''}
      ${related.length ? `<div class="tide-subgroup"><h3>相关功能（非替代） <span>${related.length}</span></h3><p class="tide-subgroup-note">功能相关但不是直接替代品。</p><div class="tide-items">${related.slice(0, state.limit).map((x) => extRow(x, index, { hideOwners: true })).join('')}</div>${related.length > state.limit ? moreButton(related.length - state.limit) : ''}</div>` : ''}
      ${!own.length && !same.length && !related.length ? emptyMarkup('这个应用暂无可展示模块') : ''}`;
  }

  function modulesForAuthor(index, authorName) {
    const all = directory(index);
    const own = all.own.filter((m) => String(m?.author || '').trim() === authorName);
    const external = all.external.filter((x) => String(x?.author || '').trim() === authorName);
    return { own, external, all };
  }

  function renderAuthorDetail(index, authorName) {
    const name = String(authorName || '').trim();
    const st = externalStatus();
    const { own, external } = modulesForAuthor(index, name);
    const merged = mergeUnifiedModules(own, external, index);
    const visible = merged.slice(0, state.limit);
    const remaining = merged.length - visible.length;
    const countText = st.loaded
      ? `共 ${merged.length} 个模块`
      : (!st.failed ? `已载入 ${own.length} · 更多加载中…` : `共 ${own.length} 个模块`);
    const hasAny = merged.length > 0;
    return `${backMarkup('返回')}
      <header class="tide-detail-head tide-author-head">
        <div><h1>${esc(name || '作者')}</h1><p class="meta">${esc(countText)}</p></div>
        ${name ? authorFollowButton(name) : ''}
      </header>
      ${statusNote()}
      ${visible.length ? `<div class="tide-items">${visible.map((entry) => renderUnifiedRow(entry, index)).join('')}</div>` : ''}
      ${moreButton(remaining)}
      ${!hasAny && !(!st.loaded && st.pending) ? emptyMarkup('没有找到这位作者的模块', '署名来自模块原始作者字段，不按显示名推断。') : ''}`;
  }

  function resolveShelfItems(index, ids, all) {
    const ownByKey = new Map();
    for (const m of all.own) {
      const key = ownKey(m);
      if (key) ownByKey.set(key, m);
      if (m && typeof m.id === 'string') ownByKey.set(m.id.trim(), m);
    }
    const resolved = [];
    const missingExternal = [];
    for (const id of ids) {
      const own = ownByKey.get(id);
      if (own) {
        resolved.push({ type: 'own', item: own, id });
        continue;
      }
      const ext = indexExternalById(index, id) || all.external.find((x) => stableExtId(x) === id || x.id === id);
      if (ext) resolved.push({ type: 'ext', item: ext, id });
      else if (EXT_ID_RE.test(id)) missingExternal.push(id);
    }
    return { resolved, missingExternal };
  }

  function renderShelfList(index, kind) {
    const all = directory(index);
    const st = externalStatus();
    const label = KIND_LABELS[kind];
    let ids = [];
    if (kind === 'favs') {
      ids = [...new Set([...ownFavKeys(), ...shelfIds('externalFavs')])];
    } else if (kind === 'following') {
      ids = shelfIds('following');
    } else if (kind === 'history') {
      ids = shelfIds('history');
    } else if (kind === 'updates') {
      ids = shelfIds('updates');
    }
    const { resolved, missingExternal } = resolveShelfItems(index, ids, all);
    const visible = resolved.slice(0, state.limit);
    const remaining = resolved.length - visible.length;
    const ownRows = visible.filter((entry) => entry.type === 'own');
    const extRows = visible.filter((entry) => entry.type === 'ext');
    const shelfSnapshot = getShelf();
    const pendingTag = (id) => {
      if (!shelfSnapshot || typeof shelfSnapshot.pendingUpdate !== 'function') return '';
      try {
        const pending = shelfSnapshot.pendingUpdate(id);
        return pending ? `<span class="tide-update-tag">${esc(`${pending.from || '新'} → ${pending.to}`)}</span>` : '';
      } catch { return ''; }
    };
    let pendingExt = missingExternal.length > 0 && !st.loaded && st.pending;
    if (!pendingExt && kind === 'updates' && !st.loaded && st.pending) {
      // 更新列表在外部索引未就绪时算不出外部版本差，不能提前显示“暂无更新”。
      const following = shelfIds('following');
      if (following.some((id) => typeof id === 'string' && EXT_ID_RE.test(id))) pendingExt = true;
    }
    const failedExt = missingExternal.length > 0 && !st.loaded && st.failed;
    let body = '';
    if (kind === 'history') {
      body = `<div class="tide-items">${visible.map(({ item, type }) => (type === 'own' ? ownRow(item) : extRow(item, index))).join('')}</div>`;
    } else if (kind === 'updates') {
      body = visible.length
        ? `<div class="tide-items">${visible.map(({ item, type, id }) => `<div class="tide-update-wrap" data-update-id="${esc(id)}">${pendingTag(id)}${type === 'own' ? ownRow(item) : extRow(item, index)}</div>`).join('')}</div>`
        : '';
    } else {
      body = visible.length
        ? `<div class="tide-items">${visible.map(({ item, type }) => (type === 'own' ? ownRow(item) : extRow(item, index))).join('')}</div>`
        : '';
    }
    return `${backMarkup('返回')}
      <header class="tide-detail-head"><div><h1>${esc(label)}</h1><p class="meta">${esc(kind === 'favs' ? '收藏的模块统一在此查看' : '按书架记录展示，不伪造数量')}</p></div></header>
      ${statusNote()}
      ${pendingExt ? `<div class="tide-note tide-loading" role="status">${icon('loader-2', 'tabler-icon-sm')}<span>模块目录加载中，部分条目稍后出现…</span></div>` : ''}
      ${failedExt ? `<div class="tide-error" role="alert"><span>模块索引加载失败，部分条目暂时无法显示</span><button class="link tide-link" type="button" data-explore-retry>重试</button></div>` : ''}
      ${st.loaded && missingExternal.length ? `<div class="tide-note" role="status">${missingExternal.length} 条旧记录暂未匹配到可靠来源，已保留。</div>` : ''}
      ${body}
      ${moreButton(remaining)}
      ${!resolved.length && !missingExternal.length && !pendingExt ? emptyMarkup(kind === 'favs' ? '还没有收藏' : kind === 'history' ? '还没有查看记录' : kind === 'updates' ? '关注的模块暂时没有更新' : '这里还是空的', kind === 'favs' ? '用书签按钮收藏模块，收藏的模块会汇总在这里。' : kind === 'updates' ? '关注模块出现新版本后，这里会提示版本变化。' : kind === 'history' ? '成功打开模块详情后，最近浏览会记录在这里。' : '浏览模块或关注作者后，记录会出现在这里。') : ''}`;
  }

  function renderAuthorsFollowed(index) {
    const names = shelfIds('authors');
    const all = directory(index);
    const authorMap = new Map((all.authors || []).map((author) => [String(author?.name || ''), author]));
    const cards = names.map((name) => authorMap.get(name) || { name, modules: [] });
    const visible = cards.slice(0, state.limit);
    return `${backMarkup('返回')}
      <header class="tide-detail-head"><div><h1>${esc(KIND_LABELS.authorsFollowed)}</h1><p class="meta">${esc(`共 ${names.length} 位作者`)}</p></div></header>
      ${statusNote()}
      ${visible.length ? `<div class="tide-author-list">${visible.map(authorCard).join('')}</div>` : emptyMarkup('还没有关注作者', '在作者页或使用关注按钮关注署名作者。')}
      ${moreButton(cards.length - visible.length)}`;
  }

  function renderPersonal(index, kind) {
    if (kind === 'authorsFollowed') return renderAuthorsFollowed(index);
    return renderShelfList(index, kind);
  }

  function renderResults() {
    extVisible = new Map();
    const index = getIndex();
    if (!index) {
      return `<div class="empty error-state tide-empty" role="alert"><span>目录索引尚未就绪，请稍后重试。</span></div>`;
    }
    const st = externalStatus();
    if (state.kind === 'favs' || state.kind === 'following' || state.kind === 'history' || state.kind === 'updates' || state.kind === 'authorsFollowed') {
      return renderPersonal(index, state.kind);
    }
    if (state.topic) {
      const topic = resolveTopic(state.topic);
      if (!topic) return `${backMarkup('返回')}${emptyMarkup('没有找到这个专题')}`;
      return renderTopicDetail(index, topic);
    }
    if (state.author) return renderAuthorDetail(index, state.author);
    if (state.app) return renderAppDetail(index, state.app);
    const q = state.q.trim();
    if (!q) return renderNoQuery(index);
    const result = safeSearch(index, q);
    return renderQuery(index, result);
  }

  function syncTabs() {
    if (!kindsEl) return;
    kindsEl.setAttribute('data-active-kind', state.kind);
    const buttons = kindsEl.querySelectorAll('[data-explore-kind]');
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-explore-kind') === state.kind));
    }
  }

  const azRailEl = document.getElementById('tide-az-rail');
  const FULL_AZ = ['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z','#'];
  let azRailBound = false;

  function updateAzRailActive() {
    if (!azRailEl || azRailEl.hidden) return;
    const heads = [...document.querySelectorAll('.tide-az-head')];
    if (!heads.length) return;
    let activeId = heads[0].id;
    for (const h of heads) {
      if (h.getBoundingClientRect().top <= 140) activeId = h.id;
      else break;
    }
    const activeKey = activeId.replace(/^tide-az-/, '');
    for (const btn of azRailEl.querySelectorAll('.tide-az-rail-btn')) {
      btn.classList.toggle('is-active', btn.getAttribute('data-explore-az') === activeKey);
    }
  }

  function bindAzRailOnce() {
    if (azRailBound || !azRailEl) return;
    azRailBound = true;
    const jumpToBtn = (btn) => {
      if (!btn || btn.disabled) return;
      if (btn.hasAttribute('data-az-search')) {
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ }
        setTimeout(() => { searchEl?.focus?.(); }, 180);
        return;
      }
      const key = btn.getAttribute('data-explore-az');
      if (!key) return;
      for (const b of azRailEl.querySelectorAll('.tide-az-rail-btn')) b.classList.remove('is-active');
      btn.classList.add('is-active');
      const target = document.getElementById(`tide-az-${key}`);
      if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
    };
    azRailEl.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('.tide-az-rail-btn');
      if (btn) { e.preventDefault?.(); jumpToBtn(btn); }
    });
    azRailEl.addEventListener('touchmove', (e) => {
      const t = e.touches?.[0];
      if (!t || typeof document.elementFromPoint !== 'function') return;
      const el = document.elementFromPoint(t.clientX, t.clientY);
      const btn = el?.closest?.('.tide-az-rail-btn');
      if (btn && !btn.disabled) jumpToBtn(btn);
    }, { passive: true });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('scroll', () => {
        if (!azRailEl.hidden && isExploreActive()) updateAzRailActive();
      }, { passive: true });
    }
  }

  function syncAzRail(availableSet) {
    if (!azRailEl) return;
    bindAzRailOnce();
    if (!availableSet || !availableSet.size || !isExploreActive()) {
      azRailEl.hidden = true;
      return;
    }
    const searchBtn = `<button class="tide-az-rail-btn is-search" type="button" data-az-search aria-label="回到顶部搜索">${icon('search', 'tabler-icon-sm')}</button>`;
    const lettersHtml = FULL_AZ.map((l) => {
      const key = l === '#' ? 'num' : l;
      const has = availableSet.has(l);
      return `<button class="tide-az-rail-btn${has ? '' : ' is-disabled'}" type="button" data-explore-az="${esc(key)}"${has ? '' : ' disabled'}>${esc(l)}</button>`;
    }).join('');
    azRailEl.innerHTML = searchBtn + lettersHtml;
    azRailEl.hidden = false;
    updateAzRailActive();
  }

  function render() {
    ensureExternalIfNeeded();
    syncAzRail(null);
    if (searchEl && !composing && !inputTimer && document.activeElement !== searchEl && searchEl.value !== state.q) {
      searchEl.value = state.q;
    }
    syncTabs();
    if (!resultsEl) return;
    resultsEl.innerHTML = renderResults();
    for (const img of resultsEl.querySelectorAll('img[data-explore-fallback-icon]')) {
      if (img.complete && img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
    }
    const host = getHost();
    if (host && typeof host.onExploreRoute === 'function') {
      try { host.onExploreRoute(); } catch { /* 忽略 */ }
    }
  }

  function syncURL(replace = false) {
    if (!hasHistory()) return;
    if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = 0; }
    const url = new URL(location.href);
    url.searchParams.set('view', 'explore');
    for (const key of ['cat', 'filter', 'status', 'category', 'tag', 'sort']) url.searchParams.delete(key);
    if (state.q) url.searchParams.set('q', state.q); else url.searchParams.delete('q');
    if (state.kind && state.kind !== 'all') url.searchParams.set('kind', state.kind); else url.searchParams.delete('kind');
    if (state.topic) url.searchParams.set('topic', state.topic); else url.searchParams.delete('topic');
    if (state.app) url.searchParams.set('app', state.app); else url.searchParams.delete('app');
    if (state.author) url.searchParams.set('author', state.author); else url.searchParams.delete('author');
    try {
      if (replace) history.replaceState(buildHistoryState(existingInternalBack()), '', url);
      else history.pushState(buildHistoryState(true), '', url);
    } catch { /* 忽略 */ }
  }

  function normalizeKind(value) {
    const key = String(value || '').trim();
    if (KINDS.has(key)) return key;
    if (key === 'topic') return 'topics';
    if (key === 'app') return 'apps';
    if (key === 'module') return 'modules';
    if (key === 'author') return 'authors';
    return '';
  }

  function open(options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    cancelPendingSearch();
    saveCurrentEntry();
    composing = false;
    let kind = normalizeKind(opts.kind);
    if (!kind) {
      if (opts.topic) kind = 'topics';
      else if (opts.app) kind = 'apps';
      else if (opts.author) kind = 'authors';
      else kind = 'all';
    }
    state.kind = kind;
    state.q = typeof opts.q === 'string' ? opts.q : '';
    state.topic = typeof opts.topic === 'string' ? opts.topic : '';
    state.app = typeof opts.app === 'string' ? opts.app : '';
    state.author = typeof opts.author === 'string' ? opts.author : '';
    state.limit = PAGE_SIZE;
    state.stack = [];
    if (searchEl) searchEl.value = state.q;
  }

  function applyParams(params, saved) {
    const p = params || new URLSearchParams();
    cancelPendingSearch();
    composing = false;
    let kind = normalizeKind(p.get('kind'));
    if (!kind) {
      if (p.get('topic')) kind = 'topics';
      else if (p.get('app')) kind = 'apps';
      else if (p.get('author')) kind = 'authors';
      else kind = 'all';
    }
    const next = {
      kind,
      q: p.get('q') || '',
      topic: p.get('topic') || '',
      app: p.get('app') || '',
      author: p.get('author') || '',
    };
    const savedState = saved && typeof saved === 'object' && saved.view === 'explore' ? saved : null;
    const sameRoute = Boolean(savedState &&
      savedState.kind === next.kind &&
      (savedState.q || '') === next.q &&
      (savedState.topic || '') === next.topic &&
      (savedState.app || '') === next.app &&
      (savedState.author || '') === next.author);
    state.kind = next.kind;
    state.q = next.q;
    state.topic = next.topic;
    state.app = next.app;
    state.author = next.author;
    state.limit = sameRoute ? clampLimit(savedState.limit) : PAGE_SIZE;
    state.stack = [];
    if (searchEl) searchEl.value = state.q;
    return sameRoute ? clampScroll(savedState.scroll) : null;
  }

  function setQuery(value, opts = {}) {
    cancelPendingSearch();
    const next = typeof value === 'string' ? value : '';
    const changed = next !== state.q;
    state.q = next;
    if (searchEl) searchEl.value = next;
    if (!changed) return;
    state.limit = PAGE_SIZE;
    if (state.topic || state.app || state.author || !PUBLIC_KINDS.includes(state.kind)) {
      state.kind = 'all';
      state.topic = '';
      state.app = '';
      state.author = '';
      state.stack = [];
    }
    if (!opts.silent) {
      if (next.trim()) saveRecentSearch(next);
      render();
      scrollTop();
      syncURL(true);
    }
  }

  function scrollTop() {
    try { window.scrollTo(0, 0); } catch { /* 忽略 */ }
  }

  function restoreScrollTo(y) {
    const target = clampScroll(y);
    try { window.scrollTo(0, target); } catch { /* 忽略 */ }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        try { window.scrollTo(0, target); } catch { /* 忽略 */ }
      });
    }
  }

  function navigate(next) {
    commitLiveQuery();
    saveCurrentEntry();
    cancelPendingSearch();
    state.stack.push({
      kind: state.kind, q: state.q, topic: state.topic, app: state.app, author: state.author,
      limit: state.limit, scroll: currentScroll(),
    });
    state.kind = next.kind || 'all';
    state.topic = next.topic || '';
    state.app = next.app || '';
    state.author = next.author || '';
    state.limit = PAGE_SIZE;
    render();
    scrollTop();
    syncURL(false);
  }

  function resetToAll() {
    cancelPendingSearch();
    composing = false;
    state.kind = 'all';
    state.q = '';
    state.cat = '';
    state.topic = '';
    state.app = '';
    state.author = '';
    state.limit = PAGE_SIZE;
    state.stack = [];
    if (searchEl) searchEl.value = '';
    render();
  }

  function hasBack() {
    return state.stack.length > 0 || Boolean(state.topic || state.app || state.author) ||
      ['favs', 'following', 'authorsFollowed', 'history', 'updates'].includes(state.kind);
  }

  function back() {
    if (!hasBack()) return false;
    cancelPendingSearch();
    if (hasHistory() && history.length > 1 && existingInternalBack()) {
      try { history.back(); return true; } catch { /* 回退到内存栈 */ }
    }
    const prev = state.stack.pop();
    if (prev) {
      state.kind = prev.kind || 'all';
      state.q = typeof prev.q === 'string' ? prev.q : '';
      state.topic = prev.topic || '';
      state.app = prev.app || '';
      state.author = prev.author || '';
      state.limit = clampLimit(prev.limit);
      if (searchEl) searchEl.value = state.q;
      render();
      const y = clampScroll(prev.scroll);
      restoreScrollTo(y);
      syncURL(true);
    } else {
      state.kind = 'all';
      state.topic = '';
      state.app = '';
      state.author = '';
      state.limit = PAGE_SIZE;
      render();
      scrollTop();
      syncURL(true);
    }
    return true;
  }

  function setKind(kind) {
    const next = normalizeKind(kind);
    if (!next) return;
    // 切换分类前先落定当前输入框中的查询词，避免旧定时器回写或查询与筛选错位。
    commitLiveQuery();
    saveCurrentEntry();
    cancelPendingSearch();
    if (state.kind === next && !state.topic && !state.app && !state.author) return;
    state.kind = next;
    state.topic = '';
    state.app = '';
    state.author = '';
    state.limit = PAGE_SIZE;
    state.stack = [];
    render();
    scrollTop();
    syncURL(false);
  }

  function syncSearchClear() {
    if (searchClearEl) searchClearEl.hidden = !(searchEl && searchEl.value);
  }

  function applySearchInput() {
    cancelPendingSearch();
    syncSearchClear();
    const next = searchEl ? searchEl.value || '' : '';
    if (next === state.q) return;
    state.q = next;
    state.limit = PAGE_SIZE;
    if (state.topic || state.app || state.author || !PUBLIC_KINDS.includes(state.kind)) {
      state.kind = 'all';
      state.topic = '';
      state.app = '';
      state.author = '';
      state.stack = [];
    }
    render();
    scrollTop();
    syncURL(true);
  }

  function commitLiveQuery() {
    if (!searchEl || composing || !isExploreActive()) return;
    const live = searchEl.value || '';
    if (live === state.q) return;
    applySearchInput();
  }

  function queueSearch() {
    cancelPendingSearch();
    if (!isExploreActive()) return;
    inputTimer = setTimeout(() => {
      inputTimer = 0;
      if (!isExploreActive()) return;
      applySearchInput();
    }, 120);
  }

  function bindListeners() {
    if (listenersBound) return;
    listenersBound = true;
    if (searchClearEl) {
      searchClearEl.addEventListener('click', (e) => {
        e.preventDefault?.();
        if (searchEl) {
          searchEl.value = '';
          searchEl.focus?.();
        }
        syncSearchClear();
        applySearchInput();
      });
    }
    if (searchEl) {
      searchEl.addEventListener('focus', () => {
        syncSearchClear();
        if (!state.searchFocused && !state.q.trim() && state.kind === 'all') {
          state.searchFocused = true;
          render();
        }
      });
      searchEl.addEventListener('compositionstart', () => {
        composing = true;
        cancelPendingSearch();
      });
      searchEl.addEventListener('compositionend', () => {
        composing = false;
        if (isExploreActive()) queueSearch();
        else cancelPendingSearch();
      });
      searchEl.addEventListener('input', (e) => {
        if (composing || e?.isComposing) return;
        if (!isExploreActive()) { cancelPendingSearch(); return; }
        queueSearch();
      });
      searchEl.addEventListener('keydown', (e) => {
        if (e?.key !== 'Enter') return;
        if (e?.isComposing || composing || e?.keyCode === 229) return;
        e.preventDefault?.();
        cancelPendingSearch();
        if (!isExploreActive()) return;
        applySearchInput();
      });
    }
    if (kindsEl) {
      kindsEl.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('[data-explore-kind]');
        if (!btn) return;
        e.preventDefault?.();
        setKind(btn.getAttribute('data-explore-kind'));
      });
    }
    if (resultsEl) {
      resultsEl.addEventListener('click', (e) => {
        // 个人空间统一代理的书签/关注按钮：这里只让事件继续冒泡，不重复处理。
        if (e.target?.closest?.('[data-shelf-fav], [data-shelf-follow], [data-shelf-author], [data-self-fav]')) return;
        const retry = e.target?.closest?.('[data-explore-retry]');
        if (retry) { e.preventDefault?.(); retryExternal(); return; }
        const more = e.target?.closest?.('[data-explore-more]');
        if (more) {
          e.preventDefault?.();
          const y = currentScroll();
          saveCurrentEntry();
          if (state.kind === 'all' && !state.q.trim()) {
            state.showAll = true;
          } else {
            state.limit = clampLimit(state.limit + PAGE_SIZE);
          }
          render();
          restoreScrollTo(y);
          syncURL(true);
          return;
        }
        const azBtn = e.target?.closest?.('[data-explore-az]');
        if (azBtn) {
          e.preventDefault?.();
          const key = azBtn.getAttribute('data-explore-az');
          for (const b of resultsEl.querySelectorAll('.tide-az-rail-btn')) b.classList.remove('is-active');
          azBtn.classList.add('is-active');
          const target = document.getElementById(`tide-az-${key}`);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        if (e.target?.closest?.('[data-explore-sort]')) {
          e.preventDefault?.();
          state.sortMode = state.sortMode === 'az' ? 'latest' : 'az';
          if (state.sortMode === 'az') state.showAll = true;
          const y = currentScroll();
          render();
          restoreScrollTo(y);
          return;
        }
        const foldAppBtn = e.target?.closest?.('[data-explore-toggle-app]');
        if (foldAppBtn) {
          e.preventDefault?.();
          const key = foldAppBtn.getAttribute('data-explore-toggle-app') || '';
          if (state.expandedApps.has(key)) state.expandedApps.delete(key);
          else state.expandedApps.add(key);
          const y = currentScroll();
          render();
          restoreScrollTo(y);
          return;
        }
        const foldBtn = e.target?.closest?.('[data-explore-toggle-group]');
        if (foldBtn) {
          e.preventDefault?.();
          const key = foldBtn.getAttribute('data-explore-toggle-group') || '';
          if (state.expandedGroups.has(key)) state.expandedGroups.delete(key);
          else state.expandedGroups.add(key);
          const y = currentScroll();
          render();
          restoreScrollTo(y);
          return;
        }
        if (e.target?.closest?.('[data-explore-close-search]')) {
          e.preventDefault?.();
          state.searchFocused = false;
          searchEl?.blur?.();
          render();
          return;
        }
        const backBtn = e.target?.closest?.('[data-explore-back]');
        if (backBtn) { e.preventDefault?.(); back(); return; }
        const clear = e.target?.closest?.('[data-explore-clear]');
        if (clear) {
          e.preventDefault?.();
          saveCurrentEntry();
          resetToAll();
          scrollTop();
          syncURL(false);
          return;
        }
        if (e.target?.closest?.('[data-explore-clear-recent]')) {
          e.preventDefault?.();
          clearRecentSearches();
          render();
          return;
        }
        const catBtn = e.target?.closest?.('[data-explore-cat]');
        if (catBtn) {
          e.preventDefault?.();
          if (catBtn.disabled) return;
          cancelPendingSearch();
          const catId = catBtn.getAttribute('data-explore-cat') || '';
          state.cat = state.cat === catId ? '' : catId;
          state.kind = 'all';
          state.topic = '';
          state.app = '';
          state.author = '';
          state.q = '';
          state.limit = PAGE_SIZE;
          state.showAll = false;
          state.searchFocused = false;
          if (searchEl) searchEl.value = '';
          render();
          syncURL(false);
          return;
        }
        if (e.target?.closest?.('[data-explore-cat-clear]')) {
          e.preventDefault?.();
          state.cat = '';
          state.limit = PAGE_SIZE;
          state.showAll = false;
          render();
          syncURL(false);
          return;
        }
        const suggest = e.target?.closest?.('[data-explore-suggest]');
        if (suggest) {
          e.preventDefault?.();
          saveCurrentEntry();
          cancelPendingSearch();
          const term = suggest.getAttribute('data-explore-suggest') || '';
          saveRecentSearch(term);
          state.kind = 'all';
          state.cat = '';
          state.topic = '';
          state.app = '';
          state.author = '';
          state.stack = [];
          state.limit = PAGE_SIZE;
          state.searchFocused = false;
          state.q = term;
          if (searchEl) searchEl.value = term;
          render();
          scrollTop();
          syncURL(false);
          return;
        }
        const topicBtn = e.target?.closest?.('[data-explore-topic]');
        if (topicBtn) { e.preventDefault?.(); navigate({ kind: 'topics', topic: topicBtn.getAttribute('data-explore-topic') }); return; }
        const appBtn = e.target?.closest?.('[data-explore-app]');
        if (appBtn) { e.preventDefault?.(); navigate({ kind: 'apps', app: appBtn.getAttribute('data-explore-app') }); return; }
        const authorBtn = e.target?.closest?.('[data-explore-author]');
        if (authorBtn) {
          e.preventDefault?.();
          e.stopPropagation?.();
          navigate({ kind: 'authors', author: authorBtn.getAttribute('data-explore-author') });
          return;
        }
        const selfBtn = e.target?.closest?.('[data-explore-self]');
        if (selfBtn) {
          e.preventDefault?.();
          const key = selfBtn.getAttribute('data-explore-self');
          const host = getHost();
          if (host && typeof host.openSelf === 'function') {
            try { host.haptic?.('light'); } catch { /* 忽略 */ }
            host.openSelf(key, selfBtn);
          }
          return;
        }
        const extBtn = e.target?.closest?.('[data-explore-ext]');
        if (extBtn) {
          e.preventDefault?.();
          const key = extBtn.getAttribute('data-explore-ext');
          const item = extVisible.get(key);
          const host = getHost();
          if (item && host && typeof host.openExternalItem === 'function') {
            try { host.haptic?.('light'); } catch { /* 忽略 */ }
            const shelfKind = { favs: 'externalFavs', updates: 'following', following: 'following', history: 'history' }[state.kind];
            host.openExternalItem(item, extBtn, shelfKind);
          }
          return;
        }
      });
      resultsEl.addEventListener('load', (e) => {
        const img = e.target;
        if (!img || !img.matches || !img.matches('img[data-explore-fallback-icon]')) return;
        if (img.naturalWidth > 0) img.parentElement?.classList?.add('has-icon-img');
      }, true);
      resultsEl.addEventListener('error', (e) => {
        const img = e.target;
        if (!img || !img.matches) return;
        if (img.matches('img[data-explore-ext-avatar]')) img.remove?.();
        else if (img.matches('img[data-explore-fallback-icon]')) {
          img.parentElement?.classList?.remove('has-icon-img');
          img.remove?.();
        }
      }, true);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', scheduleScrollSave, { passive: true });
      window.addEventListener('scrollend', persistScroll, { passive: true });
      window.addEventListener('pagehide', persistScroll);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') persistScroll();
        });
      }
    }
  }

  function topicSummary(id) {
    const topic = resolveTopic(id);
    if (!topic) return null;
    const all = directory(getIndex());
    const st = externalStatus();
    const ownCount = all.own.filter((m) => topic.own(m)).length;
    const extCount = st.loaded ? all.external.filter((x) => topic.external(x)).length : 0;
    return {
      id: topic.id,
      ownCount,
      extCount,
      total: ownCount + extCount,
      externalLoaded: Boolean(st.loaded),
    };
  }

  function onViewChange(v) {
    if (v === 'explore') { ensureExternalIfNeeded(); render(); return; }
    syncAzRail(null);
    cancelPendingSearch();
    if (scrollTimer) { clearTimeout(scrollTimer); scrollTimer = 0; }
  }

  bindListeners();

  window.__tideExplore = {
    open,
    render,
    refresh: render,
    reset: resetToAll,
    syncURL,
    applyParams,
    topicSummary,
    getQuery: () => state.q,
    getLiveQuery: () => (searchEl ? searchEl.value || '' : state.q),
    cancelPending: cancelPendingSearch,
    commitLiveQuery,
    saveScroll: persistScroll,
    restoreScroll: restoreScrollTo,
    setQuery,
    hasBack,
    handleBack: back,
    back,
    onViewChange,
    mergeUnifiedModules,
    currentState: () => ({ ...state, stack: state.stack.slice() }),
  };
})();
