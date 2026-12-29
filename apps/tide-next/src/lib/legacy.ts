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
