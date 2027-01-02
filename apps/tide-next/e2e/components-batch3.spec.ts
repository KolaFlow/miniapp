import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, recordNetwork, recordRepro, test } from './fixtures';

const DIST = 'https://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/';
const sampleIndex = {
  schemaVersion: 1,
  snapshotVersion: 'snap-batch3',
  generatedAt: '2026-12-31T00:00:00Z',
  taxonomyVersion: 'v1',
  taxonomySha256: 'a'.repeat(64),
  categories: [],
  sourceTypes: [],
  shards: [],
  summary: {
    totalModules: 1715,
    totalSources: 88,
    unmappedCount: 0,
    excludedByReview: 0,
    fallbackSources: [],
  },
};

async function mockGuestApis(page: Page) {
  await page.route('**/v1/**session', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
  await page.route('**/catalog/**', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
}

async function mockRawCatalogIndex(page: Page) {
  const indexBytes = Buffer.from(JSON.stringify(sampleIndex));
  const manifestBytes = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      snapshotVersion: 'snap-batch3',
      files: {
        'catalog-index.json': {
          sha256: createHash('sha256').update(indexBytes).digest('hex'),
          bytes: indexBytes.byteLength,
        },
      },
    }),
  );
  const pointer = {
    schemaVersion: 1,
    snapshotVersion: 'snap-batch3',
    producerManifestBytes: manifestBytes.byteLength,
    producerManifestSha256: createHash('sha256').update(manifestBytes).digest('hex'),
  };
  await page.route('https://raw.githubusercontent.com/KolaFlow/**', async (route) => {
    const url = route.request().url();
    if (url === `${DIST}public-release.json`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(pointer),
      });
    } else if (url === `${DIST}producer-manifest.json`) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: manifestBytes });
    } else if (url === `${DIST}catalog-index.json`) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: indexBytes });
    } else {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

async function measureContrast(page: Page, fgSelector: string, bgSelector: string) {
  return page.evaluate(
    ({ fgSel, bgSel }) => {
      function parseRgb(value: string): [number, number, number] {
        const nums = value.match(/[\d.]+/g)?.map(Number) ?? [];
        if (nums.length < 3) throw new Error(`无法解析颜色：${value}`);
        return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
      }
      function luminance([r, g, b]: [number, number, number]): number {
        const ch = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
      }
      const fgEl = document.querySelector(fgSel);
      const bgEl = document.querySelector(bgSel);
      if (!fgEl || !bgEl) throw new Error(`找不到元素：${fgSel} / ${bgSel}`);
      const fg = parseRgb(getComputedStyle(fgEl).color);
      const bg = parseRgb(getComputedStyle(bgEl).backgroundColor);
      const l1 = luminance(fg);
      const l2 = luminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    },
    { fgSel: fgSelector, bgSel: bgSelector },
  );
}

async function resolveBrandColor(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--tide-brand)';
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
}

test.describe('批 3 Tailwind v4 布局与 CSS Modules 退场回归', () => {
  for (const routePath of ['/', '/explore', '/about'] as const) {
    for (const width of [320, 390, 1280] as const) {
      for (const scheme of ['light', 'dark'] as const) {
        test(`${routePath} 在 ${scheme} ${width}px 下无横溢且保留桌面宽度与 view-transition`, async ({
          page,
        }, testInfo) => {
          recordNetwork(testInfo, '本地静态预览；访客会话合成 401，目录索引使用校验通过的合成响应');
          recordRepro(
            testInfo,
            `以 ${scheme} 主题打开 ${width}px 视窗的 ${routePath}，核对无横溢、壳容器 max-width 与 main 的 view-transition-name。`,
          );
          await page.setViewportSize({ width, height: 844 });
          await page.emulateMedia({ colorScheme: scheme });
          await mockGuestApis(page);
          if (routePath === '/explore') {
            await mockRawCatalogIndex(page);
          }
          await page.goto(routePath);
          await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);
          if (routePath === '/explore') {
            await expect(page.getByText('模块总数：1715')).toBeVisible();
          }

          const metrics = await page.evaluate(() => {
            const main = document.querySelector('main');
            const shell = main?.parentElement;
            if (!main || !shell) throw new Error('找不到布局壳或 main 容器');
            const mainStyle = getComputedStyle(main);
            const shellStyle = getComputedStyle(shell);
            return {
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
              shellMaxWidth: shellStyle.maxWidth,
              viewTransitionName: mainStyle.viewTransitionName,
            };
          });

          expect(metrics.scrollWidth, '整页无横溢').toBeLessThanOrEqual(metrics.clientWidth);
          expect(metrics.shellMaxWidth).toBe(width >= 768 ? '960px' : '720px');
          expect(metrics.viewTransitionName).toBe('tide-page');
        });
      }
    }
  }

  test('顶部导航高亮态、焦点环与安全区 inset 适配', async ({ page, browserName }, testInfo) => {
    recordNetwork(testInfo, '本地静态预览；访客会话合成 401');
    recordRepro(
      testInfo,
      '打开 /，核对主导航 aria-current=page 激活颜色与字重、键盘 Tab 焦点环，以及 Chromium 安全区 top/bottom inset 叠加。',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await mockGuestApis(page);
    await page.goto('/');

    let safeAreaApplied = false;
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {
          insets: { top: 47, bottom: 34, left: 0, right: 0 },
        });
        safeAreaApplied = await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
          probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
          document.body.appendChild(probe);
          const cs = getComputedStyle(probe);
          const ok = parseFloat(cs.paddingTop) === 47 && parseFloat(cs.paddingBottom) === 34;
          probe.remove();
          return ok;
        });
      } catch {
        safeAreaApplied = false;
      }
    }

    const brandColor = await resolveBrandColor(page);
    const activeLink = page.getByRole('navigation', { name: '主导航' }).getByRole('link', {
      name: '首页',
    });
    await expect(activeLink).toHaveAttribute('aria-current', 'page');

    const navMetrics = await activeLink.evaluate((el) => {
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        color: cs.color,
        fontWeight: parseInt(cs.fontWeight, 10),
        width: rect.width,
        height: rect.height,
      };
    });
    expect(navMetrics.color).toBe(brandColor);
    expect(navMetrics.fontWeight).toBeGreaterThanOrEqual(600);
    expect(navMetrics.width).toBeGreaterThanOrEqual(44);
    expect(navMetrics.height).toBeGreaterThanOrEqual(44);

    // 通过键盘 Tab 聚焦导航链接，确保触发 :focus-visible
    const exploreLink = page.getByRole('navigation', { name: '主导航' }).getByRole('link', {
      name: '发现',
    });
    await activeLink.focus();
    await page.keyboard.press('Tab');
    await expect(exploreLink).toBeFocused();
    const outline = await exploreLink.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        style: cs.outlineStyle,
        width: parseFloat(cs.outlineWidth),
      };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);

    const shellPadding = await page.evaluate(() => {
      const shell = document.querySelector('main')?.parentElement;
      if (!shell) throw new Error('找不到布局壳');
      const cs = getComputedStyle(shell);
      return {
        top: parseFloat(cs.paddingTop),
        bottom: parseFloat(cs.paddingBottom),
      };
    });
    if (safeAreaApplied) {
      expect(shellPadding.top, '顶部 padding 须叠加 47px 安全区').toBeGreaterThanOrEqual(63);
      expect(shellPadding.bottom, '底部 padding 须叠加 34px 安全区').toBeGreaterThanOrEqual(50);
    } else {
      expect(shellPadding.top).toBeGreaterThanOrEqual(16);
      expect(shellPadding.bottom).toBeGreaterThanOrEqual(16);
    }
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`/explore 筛选胶囊（${scheme}）：44px 命中高度、对比度 ≥4.5 与桌面双列摘要`, async ({
      page,
    }, testInfo) => {
      recordNetwork(testInfo, '本地静态预览；访客会话合成 401，目录索引使用校验通过的合成响应');
      recordRepro(
        testInfo,
        `以 ${scheme} 主题打开 1280px 视窗的 /explore，核对筛选胶囊高度、激活态对比度及目录摘要双列 grid。`,
      );
      await page.setViewportSize({ width: 1280, height: 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await mockGuestApis(page);
      await mockRawCatalogIndex(page);
      await page.goto('/explore?s=updated');
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);
      await expect(page.getByText('模块总数：1715')).toBeVisible();

      const filterNav = page.getByRole('navigation', { name: '筛选状态' });
      const activePill = filterNav.getByRole('link', { name: '更新' });
      await expect(activePill).toHaveAttribute('aria-current', 'page');

      const pillHeights = await filterNav
        .locator('a')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      expect(pillHeights.length).toBeGreaterThan(0);
      for (const h of pillHeights) {
        expect(h, '筛选胶囊高度应 ≥44px').toBeGreaterThanOrEqual(44);
      }

      const contrast = await measureContrast(
        page,
        'nav[aria-label="筛选状态"] a[aria-current="page"]',
        'nav[aria-label="筛选状态"] a[aria-current="page"]',
      );
      expect(contrast, `${scheme} 激活筛选胶囊对比度`).toBeGreaterThanOrEqual(4.5);

      const summaryGrid = await page
        .getByText('模块总数：1715')
        .locator('..')
        .evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            display: cs.display,
            columns: cs.gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length,
          };
        });
      expect(summaryGrid.display).toBe('grid');
      expect(summaryGrid.columns).toBe(2);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`/ SyncPanel（${scheme}）：aria-pressed=true 切换边框与文字为品牌色`, async ({
      page,
    }, testInfo) => {
      recordNetwork(testInfo, '本地静态预览；访客会话合成 401');
      recordRepro(
        testInfo,
        `以 ${scheme} 主题打开 /，点击「晨光」的收藏按钮并移开指针，验证 aria-pressed=true 时边框与文字均为 --tide-brand。`,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      await mockGuestApis(page);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);

      const brandColor = await resolveBrandColor(page);
      const article = page.getByRole('article', { name: '晨光' });
      const favBtn = article.getByRole('button', { name: '收藏', exact: true });
      await expect(favBtn).toHaveAttribute('aria-pressed', 'false');
      const unpressedColor = await favBtn.evaluate((el) => getComputedStyle(el).color);

      await favBtn.click();
      await page.mouse.move(0, 0);

      const unfavBtn = article.getByRole('button', { name: '取消收藏' });
      await expect(unfavBtn).toHaveAttribute('aria-pressed', 'true');
      const pressedStyles = await unfavBtn.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          color: cs.color,
          borderTopColor: cs.borderTopColor,
          borderRightColor: cs.borderRightColor,
          borderBottomColor: cs.borderBottomColor,
          borderLeftColor: cs.borderLeftColor,
        };
      });
      expect(pressedStyles.color).toBe(brandColor);
      expect(pressedStyles.color).not.toBe(unpressedColor);
      expect(pressedStyles.borderTopColor).toBe(brandColor);
      expect(pressedStyles.borderRightColor).toBe(brandColor);
      expect(pressedStyles.borderBottomColor).toBe(brandColor);
      expect(pressedStyles.borderLeftColor).toBe(brandColor);
    });
  }

  for (const routePath of ['/explore', '/about'] as const) {
    test(`${routePath} 在 320px + 200% 根字号下无横向溢出`, async ({ page }, testInfo) => {
      recordNetwork(testInfo, '本地静态预览；访客会话合成 401，目录索引使用校验通过的合成响应');
      recordRepro(
        testInfo,
        `在 320px 视窗打开 ${routePath}，将根字号放大到 200% 后验证 documentElement 无横向溢出。`,
      );
      await page.setViewportSize({ width: 320, height: 844 });
      await mockGuestApis(page);
      if (routePath === '/explore') {
        await mockRawCatalogIndex(page);
      }
      await page.goto(routePath);
      if (routePath === '/explore') {
        await expect(page.getByText('模块总数：1715')).toBeVisible();
      }
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth, `${routePath} 200% 放大无横溢`).toBeLessThanOrEqual(
        overflow.clientWidth,
      );
    });
  }
});
