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

// Rule 8: 跨视图切换时按「进入删除键 + 状态回写」逐键固化
export const VIEW_TRANSITION_POLICY: Record<
  TideView,
  { deleteOnEnter: readonly string[]; writeback: readonly string[] }
> = {
  home: { deleteOnEnter: ['q', 'tag', 'cal'], writeback: ['view'] },
  explore: { deleteOnEnter: ['cal', 'channel'], writeback: ['view', 'cat', 'status', 'q', 'sort'] },
  updates: { deleteOnEnter: ['q', 'cat', 'tag'], writeback: ['view', 'channel', 'cal'] },
  me: { deleteOnEnter: ['q', 'cat', 'tag', 'cal'], writeback: ['view'] },
};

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

function isValidCalendarDate(raw: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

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
  const rawPayload = `${url.search}${url.hash}`;
  if (rawPayload.length > DEEP_LINK_PARSE_LIMIT) {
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
    if (k in LIB_EXTERNAL_PARAM_MAP) {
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
    } else if (!isValidCalendarDate(calRaw)) {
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

export function legacyBounceUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
  const isLegacy =
    LEGACY_QUERY_KEYS.some((key) => url.searchParams.has(key)) ||
    hashParams.has('tgWebAppStartParam');
  if (!isLegacy) {
    return null;
  }
  const target = new URL(LEGACY_ENTRY);
  target.search = url.search;
  target.hash = url.hash;
  return target.toString();
}
