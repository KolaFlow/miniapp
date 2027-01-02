import type { Page } from '@playwright/test';
import { expect, recordNetwork, recordRepro, test } from './fixtures';

async function mockGuestApis(page: Page) {
  await page.route('**/v1/**session', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
  await page.route('**/catalog/**', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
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

test.describe('批 2 Base UI Dialog 与 Card 迁移回归', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`/about Sheet（${scheme}）：打开、高对比度、Esc/按钮/蒙层关闭与焦点恢复`, async ({
      page,
    }, testInfo) => {
      recordNetwork(testInfo, '本地静态预览；访客会话合成 401');
      recordRepro(
        testInfo,
        `以 ${scheme} 主题打开 /about，依次测试 Sheet 的关闭按钮、Esc 与点击蒙层关闭，并核对标题/描述对比度与焦点恢复。`,
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: scheme });
      await mockGuestApis(page);
      await page.goto('/about');
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);

      const trigger = page.getByRole('button', { name: '关于本 PoC' });
      await expect(trigger).toBeVisible();

      // 1. 打开并校验深浅主题对比度（防止深色模式黑字深底）
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: '隔离 PoC 边界' });
      await expect(dialog).toBeVisible();
      const titleContrast = await measureContrast(page, '[role="dialog"] h2', '[role="dialog"]');
      const descContrast = await measureContrast(page, '[role="dialog"] p', '[role="dialog"]');
      expect(titleContrast, `${scheme} 标题对比度`).toBeGreaterThanOrEqual(4.5);
      expect(descContrast, `${scheme} 描述对比度`).toBeGreaterThanOrEqual(4.5);
      const durations = await dialog.evaluate((el) =>
        getComputedStyle(el)
          .transitionDuration.split(',')
          .map((d) => parseFloat(d.trim()) || 0),
      );
      expect(durations, '常态下 duration-tide 应生成 180ms 过渡时长').toContain(0.18);

      // 关闭按钮退出 + 焦点恢复
      await page.getByRole('button', { name: '关闭' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();

      // 2. Esc 退出 + 焦点恢复
      await trigger.click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();

      // 3. 点击顶部蒙层（light dismiss）退出 + 焦点恢复
      await trigger.click();
      await expect(dialog).toBeVisible();
      await page.mouse.click(16, 16);
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });
  }

  test('Sheet 响应底部安全区 inset 与 prefers-reduced-motion', async ({
    page,
    browserName,
  }, testInfo) => {
    recordNetwork(testInfo, '本地静态预览；访客会话合成 401');
    recordRepro(
      testInfo,
      '启用 prefers-reduced-motion 打开 /about Sheet，验证 transitionDuration 为 0s；Chromium 注入底部安全区 34px 并验证 paddingBottom ≥ 54px。',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockGuestApis(page);
    await page.goto('/about');

    let safeBottomApplied = false;
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {
          insets: { top: 47, bottom: 34, left: 0, right: 0 },
        });
        safeBottomApplied = await page.evaluate(() => {
          const probe = document.createElement('div');
          probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
          document.body.appendChild(probe);
          const v = parseFloat(getComputedStyle(probe).paddingBottom);
          probe.remove();
          return v === 34;
        });
      } catch {
        safeBottomApplied = false;
      }
    }

    await page.getByRole('button', { name: '关于本 PoC' }).click();
    const dialog = page.getByRole('dialog', { name: '隔离 PoC 边界' });
    await expect(dialog).toBeVisible();

    const metrics = await dialog.evaluate((el) => {
      const cs = getComputedStyle(el);
      const durations = cs.transitionDuration.split(',').map((d) => parseFloat(d.trim()) || 0);
      return {
        paddingBottom: parseFloat(cs.paddingBottom),
        maxDuration: Math.max(...durations),
      };
    });
    expect(metrics.maxDuration, '减少动效模式下 transitionDuration 必须为 0s').toBe(0);
    if (safeBottomApplied) {
      expect(metrics.paddingBottom, 'Sheet 底部 padding 须叠加 34px 安全区').toBeGreaterThanOrEqual(
        54,
      );
    } else {
      expect(metrics.paddingBottom).toBeGreaterThanOrEqual(20);
    }
  });

  for (const width of [320, 390, 1280] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`Card 在 ${scheme} ${width}px 视窗下无横向溢出`, async ({ page }, testInfo) => {
        recordNetwork(testInfo, '本地静态预览；访客会话合成 401');
        recordRepro(testInfo, `打开 ${scheme} ${width}px 首页并核对 Card 容器无横溢且背景非透明。`);
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme: scheme });
        await mockGuestApis(page);
        await page.goto('/');
        await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);

        for (const label of ['账户', '同步测试目录'] as const) {
          const card = page.getByRole('region', { name: label });
          await expect(card).toBeVisible();
          const metrics = await card.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return {
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
              cardRight: rect.right,
              innerWidth: window.innerWidth,
              bg: getComputedStyle(el).backgroundColor,
            };
          });
          expect(metrics.scrollWidth, `${label} 整页无横溢`).toBeLessThanOrEqual(
            metrics.clientWidth,
          );
          expect(metrics.cardRight, `${label} 卡片不超视口右侧`).toBeLessThanOrEqual(
            metrics.innerWidth + 1,
          );
          expect(metrics.bg, `${label} 背景非透明`).not.toBe('rgba(0, 0, 0, 0)');
        }
      });
    }
  }
});
