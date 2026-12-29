import { describe, expect, it } from 'vitest';
import { LEGACY_ENTRY, legacyBounceUrl } from './legacy';

describe('legacyBounceUrl', () => {
  it('普通入口不回跳', () => {
    expect(legacyBounceUrl('http://127.0.0.1:4173/')).toBeNull();
    expect(legacyBounceUrl('http://127.0.0.1:4173/about')).toBeNull();
  });

  it('纯 TG 启动参数不回跳', () => {
    expect(
      legacyBounceUrl(
        'http://127.0.0.1:4173/#tgWebAppData=user%3Dsynth&tgWebAppPlatform=ios&tgWebAppVersion=8.0',
      ),
    ).toBeNull();
  });

  it('旧目录视图深链回跳并保留查询串', () => {
    expect(
      legacyBounceUrl('http://127.0.0.1:4173/?view=explore&q=test&cat=%E5%B7%A5%E5%85%B7'),
    ).toBe(`${LEGACY_ENTRY}?view=explore&q=test&cat=%E5%B7%A5%E5%85%B7`);
  });

  it('startapp 查询参数回跳', () => {
    expect(legacyBounceUrl('http://127.0.0.1:4173/?tgWebAppStartParam=surge-s-2026-01-01')).toBe(
      `${LEGACY_ENTRY}?tgWebAppStartParam=surge-s-2026-01-01`,
    );
  });

  it('startapp 位于 TG hash 时同样回跳并保留 hash', () => {
    const href =
      'http://127.0.0.1:4173/#tgWebAppData=user%3Dsynth&tgWebAppStartParam=ext_aGVsbG8&tgWebAppPlatform=ios';
    expect(legacyBounceUrl(href)).toBe(
      `https://kolaflow.github.io/miniapp/${href.slice(href.indexOf('#'))}`,
    );
  });

  it('非法 URL 返回 null', () => {
    expect(legacyBounceUrl('not a url')).toBeNull();
  });
});
