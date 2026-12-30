import { describe, expect, it } from 'vitest';
import {
  DEEP_LINK_GENERATE_LIMIT,
  DEEP_LINK_PARSE_LIMIT,
  formatDeepLinkQuery,
  LEGACY_ENTRY,
  legacyBounceUrl,
  replayDeepLink,
  resolveEntry,
  VIEW_TRANSITION_POLICY,
} from './legacy';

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

  it('发现视图删除不属于该视图的分类', () => {
    expect(
      legacyBounceUrl('http://127.0.0.1:4173/?view=explore&q=test&cat=%E5%B7%A5%E5%85%B7'),
    ).toBe(`${LEGACY_ENTRY}?view=explore&q=test`);
  });

  it('startapp 查询参数回跳', () => {
    expect(legacyBounceUrl('http://127.0.0.1:4173/?tgWebAppStartParam=surge-s-2026-01-01')).toBe(
      `${LEGACY_ENTRY}?tgWebAppStartParam=surge-s-2026-01-01`,
    );
  });

  it('startapp 位于 TG hash 时只携带业务参数', () => {
    const href =
      'http://127.0.0.1:4173/#tgWebAppData=user%3Dsynth&tgWebAppStartParam=ext_aGVsbG8&tgWebAppPlatform=ios';
    expect(legacyBounceUrl(href)).toBe(
      `https://kolaflow.github.io/miniapp/?tgWebAppStartParam=ext_aGVsbG8`,
    );
  });

  it('旧查询不携带授权或启动参数', () => {
    expect(
      legacyBounceUrl('https://r1.invalid/?q=abc&code=private&tgWebAppData=test#tgWebAppData=test'),
    ).toBe(LEGACY_ENTRY + '?q=abc');
  });

  it('非法 URL 返回 null', () => {
    expect(legacyBounceUrl('not a url')).toBeNull();
  });
});

describe('replayDeepLink (R1-S5 八项裁决回放)', () => {
  it('① lib/external 逐参数映射并明确提示无等价项丢弃', () => {
    const res = replayDeepLink('https://r1.invalid/?lib=kolaflow&external=1&legacyLayout=grid');
    expect(res.mappedParams).toEqual({ source: 'kolaflow', scope: '1' });
    expect(res.droppedNotices.some((n) => n.includes('legacyLayout'))).toBe(true);
  });

  it('② cat=收藏 映射 favs，合法 status 优先', () => {
    expect(replayDeepLink('https://r1.invalid/?cat=%E6%94%B6%E8%97%8F').status).toBe('favs');
    expect(replayDeepLink('https://r1.invalid/?cat=%E6%94%B6%E8%97%8F&status=beta').status).toBe(
      'beta',
    );
  });

  it('③ view=me 冷启动忽略，历史返回保留', () => {
    const cold = replayDeepLink('https://r1.invalid/?view=me', { navigationKind: 'cold' });
    expect(cold.view).toBe('home');
    expect(cold.ignoredColdStartView).toBe(true);

    const hist = replayDeepLink('https://r1.invalid/?view=me', { navigationKind: 'history' });
    expect(hist.view).toBe('me');
    expect(hist.ignoredColdStartView).toBe(false);
  });

  it('④ channel 保持启动语义，startapp 优先', () => {
    expect(replayDeepLink('https://r1.invalid/?channel=beta').channel).toBe('beta');
    expect(
      replayDeepLink('https://r1.invalid/?channel=stable#tgWebAppStartParam=surge-b-2026-12-01')
        .channel,
    ).toBe('beta');
    expect(
      replayDeepLink('https://r1.invalid/?channel=beta#tgWebAppStartParam=surge-s-2026-12-01')
        .channel,
    ).toBe('stable');
  });

  it('⑤ cal 仅 Beta 有效，不存在日期明确提示', () => {
    expect(replayDeepLink('https://r1.invalid/?channel=beta&cal=2026-12-29').calendarDate).toBe(
      '2026-12-29',
    );
    const badDate = replayDeepLink('https://r1.invalid/?channel=beta&cal=2026-02-30');
    expect(badDate.calendarDate).toBeNull();
    expect(badDate.droppedNotices.some((n) => n.includes('2026-02-30'))).toBe(true);

    const stableCal = replayDeepLink('https://r1.invalid/?channel=stable&cal=2026-12-29');
    expect(stableCal.calendarDate).toBeNull();
    expect(stableCal.droppedNotices.some((n) => n.includes('Beta'))).toBe(true);
  });

  it('⑥ 生成限 64、解析保留 512，超长按参数边界截断并提示且不建短链服务', () => {
    const gen = formatDeepLinkQuery({ q: 'a'.repeat(DEEP_LINK_GENERATE_LIMIT + 10) });
    expect(gen.query).toBe('');
    expect(gen.truncatedNotice).toContain('64');

    const partial = formatDeepLinkQuery({
      view: 'explore',
      cat: '工具',
      q: 'a'.repeat(DEEP_LINK_GENERATE_LIMIT),
    });
    expect(partial.query).toBe('view=explore&cat=%E5%B7%A5%E5%85%B7');
    expect(partial.truncatedNotice).toContain('参数边界');

    const overParse = replayDeepLink(`https://r1.invalid/?q=${'x'.repeat(DEEP_LINK_PARSE_LIMIT)}`);
    expect(overParse.exceededParseLimit).toBe(true);
    expect(overParse.droppedNotices.some((n) => n.includes('512'))).toBe(true);
  });

  it('⑦ pending 仅限内部目标，登录后重新核权，只开详情不自动安装', () => {
    const ok = replayDeepLink('https://r1.invalid/?pending=%2Fdetail%2Fdemo%3Ftab%3Dinfo');
    expect(ok.pendingTarget).toEqual({
      path: '/detail/demo?tab=info',
      requiresReauthEntitlementCheck: true,
      action: 'open_detail',
    });

    for (const evil of [
      'https://evil.example/install',
      '//evil.example/install',
      'javascript:alert(1)',
    ]) {
      const res = replayDeepLink(`https://r1.invalid/?pending=${encodeURIComponent(evil)}`);
      expect(res.pendingTarget).toBeNull();
      expect(res.droppedNotices.length).toBeGreaterThan(0);
    }
  });

  it('⑧ 跨视图切换策略固化进入删除键与状态回写键', () => {
    expect(VIEW_TRANSITION_POLICY.explore).not.toContain('cal');
    expect(VIEW_TRANSITION_POLICY.lib).toContain('status');
    expect(VIEW_TRANSITION_POLICY.surge).toContain('channel');
    expect(VIEW_TRANSITION_POLICY.me).not.toContain('q');
    expect(resolveEntry('https://r1.invalid/?view=me&q=x', true).target).toBe(
      LEGACY_ENTRY + '?view=me',
    );
    expect(
      resolveEntry('https://r1.invalid/?tgWebAppStartParam=' + 'a'.repeat(512)).target,
    ).not.toBeNull();
  });
});
