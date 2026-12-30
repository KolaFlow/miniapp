import { isValidIsoCalendarDate } from './es-compat';

export const LEGACY_ENTRY = 'https://kolaflow.github.io/miniapp/';

// 旧版冷启动深链参数键（基线 4256481190 app.js 盘点）：view/cat/sort/filter/status/q/
// category/tag/channel/cal 与 tgWebAppStartParam；命中任意一键即视为旧深链，回跳旧入口。
export const LEGACY_QUERY_KEYS = [
  'view',
  'cat',
  'sort',
  'filter',
  'status',
  'q',
  'category',
  'tag',
  'channel',
  'cal',
  'tgWebAppStartParam',
] as const;

export const DEEP_LINK_GENERATE_LIMIT = 64;
export const DEEP_LINK_PARSE_LIMIT = 512;

export type TideView = 'home' | 'explore' | 'updates' | 'me';
export type StatusFilter = 'all' | 'new' | 'updated' | 'beta' | 'favs';
export type Channel = 'stable' | 'beta';

// Old Pages receives its native view names. Only keys owned by the
// destination may be written back after changing views.
export const VIEW_TRANSITION_POLICY = {
  lib: ['cat', 'q', 'filter', 'status', 'sort'],
  external: ['category', 'tag', 'q', 'sort'],
  explore: ['kind', 'topic', 'app', 'author', 'q'],
  surge: ['channel', 'cal'],
  home: [],
  me: [],
} satisfies Record<string, string[]>;
const viewKeys: Record<string, readonly string[]> = VIEW_TRANSITION_POLICY;

// Rule 1: lib / external 参数映射表（无等价项明确提示丢弃）
export const LIB_EXTERNAL_PARAM_MAP: Record<string, string | null> = {
  lib: 'source',
  external: 'scope',
  source: 'source',
  module: 'module',
  legacyLayout: null,
  legacyTheme: null,
};

export interface ReplayDeepLinkResult {
  view: TideView;
  status: StatusFilter;
  channel: Channel;
  query: string;
  calendarDate: string | null;
  mappedParams: Record<string, string>;
  droppedNotices: string[];
  pendingTarget: {
    path: string;
    requiresReauthEntitlementCheck: true;
    action: 'open_detail';
  } | null;
  exceededParseLimit: boolean;
  exceededGenerateLimit: boolean;
  ignoredColdStartView: boolean;
}

const VALID_STATUSES: readonly StatusFilter[] = ['new', 'updated', 'beta', 'favs'];

export function sanitizeInternalPendingTarget(
  raw: string | null,
): ReplayDeepLinkResult['pendingTarget'] {
  if (!raw) return null;
  const trimmed = raw.trim();
  // Rule 7: 仅限内部相对路径；拒绝外链、协议相对 // 及 javascript: 等伪协议
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed, 'https://internal.invalid');
    if (parsed.origin !== 'https://internal.invalid') return null;
    return {
      path: `${parsed.pathname}${parsed.search}${parsed.hash}`,
      requiresReauthEntitlementCheck: true,
      action: 'open_detail',
    };
  } catch {
    return null;
  }
}

export function formatDeepLinkQuery(params: Record<string, string>): {
  query: string;
  truncatedNotice: string | null;
} {
  const full = new URLSearchParams(params).toString();
  if (full.length <= DEEP_LINK_GENERATE_LIMIT) {
    return { query: full, truncatedNotice: null };
  }
  const kept = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    const candidate = new URLSearchParams(kept);
    candidate.set(k, v);
    if (candidate.toString().length > DEEP_LINK_GENERATE_LIMIT) break;
    kept.set(k, v);
  }
  return {
    query: kept.toString(),
    truncatedNotice: `深链超过生成上限 ${DEEP_LINK_GENERATE_LIMIT} 字符，已按参数边界截断，不建短链服务`,
  };
}

export function replayDeepLink(
  href: string,
  options: { navigationKind?: 'cold' | 'history' } = {},
): ReplayDeepLinkResult {
  const nav = options.navigationKind ?? 'cold';
  const droppedNotices: string[] = [];
  const mappedParams: Record<string, string> = {};
  const result: ReplayDeepLinkResult = {
    view: 'home',
    status: 'all',
    channel: 'stable',
    query: '',
    calendarDate: null,
    mappedParams,
    droppedNotices,
    pendingTarget: null,
    exceededParseLimit: false,
    exceededGenerateLimit: false,
    ignoredColdStartView: false,
  };

  let url: URL;
  try {
    url = new URL(href);
  } catch {
    droppedNotices.push('无效深链地址');
    return result;
  }

  // Rule 6: 解析长度保留 512，超长明确提示
  const rawPayload =
    new URLSearchParams(url.hash.slice(1)).get('tgWebAppStartParam') ??
    url.searchParams.get('tgWebAppStartParam');
  const other = new URLSearchParams(url.search);
  other.delete('tgWebAppStartParam');
  if (
    (rawPayload?.length ?? 0) > DEEP_LINK_PARSE_LIMIT ||
    other.toString().length > DEEP_LINK_PARSE_LIMIT
  ) {
    result.exceededParseLimit = true;
    droppedNotices.push(`深链参数超过解析上限 ${DEEP_LINK_PARSE_LIMIT} 字符，已拒绝超长部分`);
    return result;
  }

  if (url.search.replace(/^\?/, '').length > DEEP_LINK_GENERATE_LIMIT) {
    result.exceededGenerateLimit = true;
  }

  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
  const params = url.searchParams;

  // Rule 1: lib / external 逐参数映射，无等价项明确提示丢弃
  for (const [k, v] of params.entries()) {
    if (Object.hasOwn(LIB_EXTERNAL_PARAM_MAP, k)) {
      const target = LIB_EXTERNAL_PARAM_MAP[k];
      if (target) mappedParams[target] = v;
      else droppedNotices.push(`参数 ${k} 无等价项，已丢弃`);
    }
  }

  // Rule 3: view=me 冷启动忽略，历史返回保留
  const viewRaw = params.get('view');
  if (viewRaw === 'me') {
    if (nav === 'cold') {
      result.ignoredColdStartView = true;
      result.view = 'home';
      droppedNotices.push('view=me 冷启动忽略，已回到首页');
    } else {
      result.view = 'me';
    }
  } else if (viewRaw === 'explore' || viewRaw === 'updates' || viewRaw === 'home') {
    result.view = viewRaw;
  }

  // Rule 2: cat=收藏 映射 favs，合法 status 优先
  const statusRaw = params.get('status') as StatusFilter | null;
  const catRaw = params.get('cat');
  if (statusRaw && VALID_STATUSES.includes(statusRaw)) {
    result.status = statusRaw;
  } else if (catRaw === '收藏') {
    result.status = 'favs';
  } else if (statusRaw) {
    droppedNotices.push(`非法 status=${statusRaw}，已回退默认`);
  }

  // Rule 4: channel 保持启动语义，startapp 优先
  const startapp = hashParams.get('tgWebAppStartParam') ?? params.get('tgWebAppStartParam');
  const channelRaw = params.get('channel');
  if (startapp) {
    if (startapp.startsWith('surge-b-') || startapp.includes('beta')) {
      result.channel = 'beta';
    } else {
      result.channel = 'stable';
    }
  } else if (channelRaw === 'beta' || channelRaw === 'stable') {
    result.channel = channelRaw;
  }

  // Rule 5: cal 仅 Beta 有效，不存在日期明确提示
  const calRaw = params.get('cal');
  if (calRaw) {
    if (result.channel !== 'beta') {
      droppedNotices.push('cal 参数仅在 Beta 通道生效，已忽略');
    } else if (calRaw === '1') {
      result.calendarDate = null;
    } else if (!isValidIsoCalendarDate(calRaw)) {
      droppedNotices.push(`日期 ${calRaw} 不存在，已忽略`);
    } else {
      result.calendarDate = calRaw;
    }
  }

  // q 参数
  const q = params.get('q');
  if (q) result.query = q;

  // Rule 7: pending 回跳限内部目标、登录后重新核权、只开详情不自动安装
  const pendingRaw = params.get('pending');
  if (pendingRaw) {
    const safe = sanitizeInternalPendingTarget(pendingRaw);
    if (safe) {
      result.pendingTarget = safe;
    } else {
      droppedNotices.push('pending 仅允许内部相对目标，已拒绝外部或非法地址');
    }
  }

  return result;
}

const extraKeys = [
  'lib',
  'external',
  'source',
  'module',
  'legacyLayout',
  'legacyTheme',
  'kind',
  'topic',
  'app',
  'author',
  'pending',
];
const pendingKey = 'r1-pending-detail';

export function pendingDetail() {
  try {
    const id = sessionStorage.getItem(pendingKey) ?? '';
    return /^r1-(alpha|beta|gamma)$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
export function clearPendingDetail() {
  try {
    sessionStorage.removeItem(pendingKey);
  } catch {
    /* storage disabled */
  }
}

export function resolveEntry(href: string, historyReturn = false) {
  const notices: string[] = [];
  const local = { target: null as string | null, notices, detail: null as string | null };
  let source: URL;
  try {
    source = new URL(href);
  } catch {
    return local;
  }
  // Strip credentials before parsing, measuring or forwarding the business payload.
  const clean = new URL(LEGACY_ENTRY);
  for (const [k, v] of source.searchParams) {
    if (
      (LEGACY_QUERY_KEYS.some((key) => key === k) || extraKeys.includes(k)) &&
      !clean.searchParams.has(k)
    )
      clean.searchParams.set(k, v);
  }
  const startKey = 'tgWebAppStartParam';
  const start = new URLSearchParams(source.hash.slice(1)).get(startKey);
  if (start) clean.searchParams.set(startKey, start);
  const q = clean.searchParams;
  if (!q.size) return local;
  const parsed = replayDeepLink(clean.href, { navigationKind: historyReturn ? 'history' : 'cold' });
  notices.push(...parsed.droppedNotices);
  if (parsed.exceededParseLimit) return local;
  if (q.has('pending')) {
    const path = parsed.pendingTarget?.path ?? '';
    const match = /^\/detail\/(r1-alpha|r1-beta|r1-gamma)$/.exec(path);
    if (match?.[1]) local.detail = match[1];
    else if (!notices.length) notices.push('此详情在测试目录中不可用。');
    return local;
  }
  const rawView = q.get('view');
  if (parsed.ignoredColdStartView) return local;
  let view = rawView;
  if (!view && q.get('cat')) view = 'lib';
  if (!view && parsed.mappedParams.source) view = 'lib';
  if (!view && parsed.mappedParams.scope) view = 'external';
  if (view === 'updates') view = 'surge';
  if (view && !Object.hasOwn(viewKeys, view)) {
    notices.push('不支持的视图，已回到首页。');
    return local;
  }
  const target = new URL(LEGACY_ENTRY);
  const out = target.searchParams;
  if (view) out.set('view', view);
  for (const [key, value] of q) {
    if (key === 'view' || key === startKey || key === 'channel' || key === 'cal') continue;
    if (Object.hasOwn(LIB_EXTERNAL_PARAM_MAP, key)) {
      if (key === 'module' && !q.has(startKey)) q.set(startKey, value);
      continue;
    }
    if (view && !viewKeys[view]?.includes(key)) continue;
    if (key === 'cat' && value === '收藏') continue;
    if (key === 'status' && parsed.status === 'all') continue;
    out.set(key, value);
  }
  if ((!view || view === 'lib') && parsed.status !== 'all') out.set('status', parsed.status);
  if (q.has('channel') && (!view || view === 'surge')) out.set('channel', parsed.channel);
  let slug = q.get(startKey);
  if (
    slug &&
    (!/^[A-Za-z0-9_-]+$/.test(slug) ||
      (slug.startsWith('surge-b-') && !isValidIsoCalendarDate(slug.slice(8))))
  ) {
    notices.push('启动参数或 Beta 日期无效，已忽略。');
    slug = null;
  }
  if (!view || view === 'surge') {
    if (parsed.channel === 'beta' && q.get('cal') === '1') out.set('cal', '1');
    if (parsed.calendarDate && !slug) slug = 'surge-b-' + parsed.calendarDate;
  }
  if (slug) out.set(startKey, slug);
  if (!out.size) return local;
  return { ...local, target: target.href };
}

export function legacyBounceUrl(href: string) {
  return resolveEntry(href).target;
}

export function startEntry() {
  const nav = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  const entry = resolveEntry(location.href, nav?.type === 'back_forward');
  if (new URL(location.href).searchParams.has('pending')) {
    clearPendingDetail();
    if (entry.detail) {
      try {
        sessionStorage.setItem(pendingKey, entry.detail);
      } catch {
        entry.notices.push('当前浏览器无法保存待查看详情。');
      }
    }
    history.replaceState(null, '', '/' + location.hash);
  }
  if (entry.notices.length) {
    const note = document.createElement('p');
    note.setAttribute('role', 'status');
    note.textContent = entry.notices.join(' ');
    document.body.prepend(note);
    if (entry.target) {
      const link = document.createElement('a');
      link.href = entry.target;
      link.rel = 'noreferrer';
      link.textContent = '继续前往旧入口';
      note.append(' ', link);
      return true;
    }
  } else if (entry.target) {
    location.replace(entry.target);
    return true;
  }
  return false;
}
