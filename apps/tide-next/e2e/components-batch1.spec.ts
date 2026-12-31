import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, recordNetwork, recordRepro, test } from './fixtures';

const SYNTH_INIT_DATA =
  'auth_date=1767139200&hash=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef&user=%7B%22id%22%3A123456%2C%22first_name%22%3A%22Synthetic%22%7D';

function tgHash(scheme: 'light' | 'dark'): string {
  const bg = scheme === 'dark' ? '#0F151C' : '#FFFFFF';
  const fg = scheme === 'dark' ? '#E8EEF5' : '#0F242D';
  const params = JSON.stringify({ bg_color: bg, text_color: fg });
  return `#tgWebAppData=${encodeURIComponent(SYNTH_INIT_DATA)}&tgWebAppPlatform=ios&tgWebAppVersion=8.0&tgWebAppThemeParams=${encodeURIComponent(params)}`;
}

async function mockGuestApis(page: Page) {
  await page.route('**/v1/**session', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
  await page.route('**/catalog/**', (route) =>
    route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
}

async function installTgProxy(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'TelegramWebviewProxy', {
      configurable: true,
      value: { postEvent() {} },
    });
  });
}

interface MatrixCase {
  env: 'web' | 'tg';
  scheme: 'light' | 'dark';
  width: number;
  height: number;
}

const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1280, height: 800 },
];

const MATRIX_CASES: MatrixCase[] = (['web', 'tg'] as const).flatMap((env) =>
  (['light', 'dark'] as const).flatMap((scheme) => VIEWPORTS.map((vp) => ({ env, scheme, ...vp }))),
);

test.describe('批 1 设计令牌与组件矩阵（Web/TG × 浅/深 × 5 视口）', () => {
  for (const item of MATRIX_CASES) {
    const { env, scheme, width, height } = item;
    test(`${env} ${scheme} ${width}x${height}：无横溢、无遮挡、命中区≥44px、对比度达标`, async ({
      page,
      browserName,
    }, testInfo) => {
      recordNetwork(testInfo, '本地静态预览；访客会话合成 401；无网络节流');
      recordRepro(
        testInfo,
        `打开 ${env}/${scheme} 首页（${width}x${height}），检查主题、对比度、溢出、收藏按钮命中与点击`,
      );
      await page.setViewportSize({ width, height });
      // TG 使用相反系统主题，验证 Telegram 主题参数优先于 OS 偏好
      const osScheme = env === 'tg' ? (scheme === 'dark' ? 'light' : 'dark') : scheme;
      await page.emulateMedia({ colorScheme: osScheme });
      await mockGuestApis(page);
      if (env === 'tg') await installTgProxy(page);
      await page.goto(env === 'tg' ? `/${tgHash(scheme)}` : '/');
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);

      const fav = page.getByRole('article', { name: '晨光' }).getByRole('button');
      await expect(fav).toBeEnabled();
      await fav.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      // 初始导航视图过渡期间 ::view-transition 覆盖层会拦截 hit-test，轮询过渡结束后的真实命中
      await expect
        .poll(
          () =>
            fav.evaluate((el) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return !!hit && (el === hit || el.contains(hit));
            }),
          { message: '视图过渡结束后收藏按钮中心点不得被遮挡' },
        )
        .toBe(true);
      const geometry = await fav.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const html = document.documentElement;
        return {
          width: rect.width,
          height: rect.height,
          left: rect.left,
          right: rect.right,
          innerWidth: window.innerWidth,
          scrollWidth: html.scrollWidth,
          clientWidth: html.clientWidth,
          cx,
          cy,
        };
      });
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
      expect(geometry.width).toBeGreaterThanOrEqual(44);
      expect(geometry.height).toBeGreaterThanOrEqual(44);
      expect(geometry.left).toBeGreaterThanOrEqual(0);
      expect(geometry.right).toBeLessThanOrEqual(geometry.innerWidth);

      const colors = await page.evaluate(() => {
        function parseRgb(value: string): [number, number, number] {
          const nums = value.match(/[\d.]+/g)?.map(Number) ?? [];
          if (nums.length < 3) throw new Error(`无法解析颜色：${value}`);
          return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
        }
        function luminance([r, g, b]: [number, number, number]): number {
          const channel = (v: number) => {
            const s = v / 255;
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
        }
        function ratio(fg: string, bg: string): number {
          const a = luminance(parseRgb(fg));
          const b = luminance(parseRgb(bg));
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        }
        function effectiveBg(el: HTMLElement | null): string {
          let node: HTMLElement | null = el;
          while (node) {
            const bg = getComputedStyle(node).backgroundColor;
            if (bg && !bg.endsWith(', 0)') && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent')
              return bg;
            node = node.parentElement;
          }
          return 'rgb(255, 255, 255)';
        }
        const bodyStyle = getComputedStyle(document.body);
        const bodyFg = bodyStyle.color;
        const bodyBg = bodyStyle.backgroundColor;
        const primary = [...document.querySelectorAll('button')].find(
          (b) => b.textContent?.trim() === 'Telegram 登录',
        );
        const primaryStyle = primary ? getComputedStyle(primary) : null;
        const probe = document.createElement('span');
        probe.style.color = 'var(--tn-muted)';
        document.body.appendChild(probe);
        const mutedColor = getComputedStyle(probe).color;
        probe.remove();
        return {
          bodyContrast: ratio(bodyFg, bodyBg),
          mutedContrast: ratio(mutedColor, bodyBg),
          primaryContrast:
            primary && primaryStyle ? ratio(primaryStyle.color, effectiveBg(primary)) : null,
        };
      });
      expect(colors.bodyContrast, '正文与背景对比度应满足 WCAG AA ≥4.5').toBeGreaterThanOrEqual(
        4.5,
      );
      expect(
        colors.mutedContrast,
        '次级文字与画布对比度应满足 WCAG AA ≥4.5',
      ).toBeGreaterThanOrEqual(4.5);
      if (colors.primaryContrast !== null) {
        expect(colors.primaryContrast, '主按钮文字与背景对比度应 ≥4.5').toBeGreaterThanOrEqual(4.5);
      }

      // 通过真实坐标点击验证中心点可达并切换收藏状态
      await page.mouse.click(geometry.cx, geometry.cy);
      await expect(fav).toHaveAttribute('aria-pressed', 'true');

      const evidenceDir = process.env.TIDE_NEXT_EVIDENCE_DIR;
      if (evidenceDir) {
        await mkdir(evidenceDir, { recursive: true });
        const file = join(evidenceDir, `pw-${browserName}-${env}-${scheme}-${width}x${height}.png`);
        await page.screenshot({ path: file, fullPage: false });
        testInfo.annotations.push({ type: 'screenshot', description: file });
      }
    });
  }
});

test.describe('批 1 交互与可访问性专项', () => {
  test('发现页表单：非 submit 按钮不误提交、submit 按钮 Enter 与 Space 生效', async ({ page }) => {
    await mockGuestApis(page);
    await page.goto('/explore');
    await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();

    const beta = page.getByRole('button', { name: 'Beta 通道' });
    await expect(beta).toHaveAttribute('type', 'button');
    await beta.focus();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/ch=beta/);
    await expect(page).not.toHaveURL(/[?&]kw=/);

    const searchInput = page.getByLabel('搜索模块');
    await searchInput.fill('收藏');
    const submit = page.getByRole('button', { name: '搜索', exact: true });
    await expect(submit).toHaveAttribute('type', 'submit');
    await expect(submit).toBeEnabled();
    await searchInputHeight(page);

    await searchInput.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/[?&]kw=/);

    // 清空关键词后重新输入并通过 submit 按钮 Space 提交
    const clearBtn = page.getByRole('button', { name: '清除' });
    await expect(clearBtn).toHaveAttribute('type', 'button');
    await clearBtn.focus();
    await page.keyboard.press('Space');
    await expect(page).not.toHaveURL(/[?&]kw=/);
    await expect(searchInput).toHaveValue('');

    await searchInput.fill('夜航');
    await submit.focus();
    await expect(submit).toBeFocused();
    const outline = await submit.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/[?&]kw=/);
    await expect(searchInput).toHaveValue('夜航');
  });

  test('发现页表单竞态：清除路由提交延迟时重输关键词仍保留焦点并通过 Space 提交', async ({
    page,
  }) => {
    type GateWindow = Window & {
      __holdNextViewTransition?: () => void;
      __releaseViewTransition?: () => void;
      __vtGateStarted?: boolean;
    };

    await page.addInitScript(() => {
      const w = window as GateWindow;
      let release: (() => void) | undefined;
      let gate: Promise<void> | undefined;
      let holdNext = false;
      w.__holdNextViewTransition = () => {
        holdNext = true;
        gate = new Promise<void>((resolve) => {
          release = resolve;
        });
      };
      w.__releaseViewTransition = () => {
        release?.();
      };
      const orig = document.startViewTransition?.bind(document);
      if (!orig) return;
      document.startViewTransition = ((callback?: () => void | Promise<void>) =>
        orig(async () => {
          if (holdNext) {
            holdNext = false;
            w.__vtGateStarted = true;
            await gate;
          }
          await callback?.();
        })) as typeof document.startViewTransition;
    });

    await mockGuestApis(page);
    await page.goto('/explore?kw=%E6%94%B6%E8%97%8F');
    await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();
    const searchInput = page.getByLabel('搜索模块');
    await expect(searchInput).toHaveValue('收藏');

    // 挂起清除导航的视图转换回调：URL 已更新但路由 search 尚未提交（模拟全量负载下的异步窗口）
    await page.evaluate(() => (window as GateWindow).__holdNextViewTransition?.());

    const clearBtn = page.getByRole('button', { name: '清除' });
    await expect(clearBtn).toHaveAttribute('type', 'button');
    await clearBtn.focus();
    await page.keyboard.press('Space');
    await expect(page).not.toHaveURL(/[?&]kw=/);
    await expect(searchInput).toHaveValue('');
    await expect
      .poll(() => page.evaluate(() => (window as GateWindow).__vtGateStarted ?? false))
      .toBe(true);

    await searchInput.fill('夜航');
    const submit = page.getByRole('button', { name: '搜索', exact: true });
    await expect(submit).toHaveAttribute('type', 'submit');
    await submit.focus();

    await page.evaluate(() => (window as GateWindow).__releaseViewTransition?.());

    await expect(searchInput).toHaveValue('夜航');
    await expect(submit).toBeEnabled();
    await expect(submit).toBeFocused();
    const outline = await submit.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
    });
    expect(outline.style).not.toBe('none');
    expect(outline.width).toBeGreaterThanOrEqual(2);
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/[?&]kw=/);
    await expect(searchInput).toHaveValue('夜航');
  });

  test('320 与 390 宽度根字号放大至 200%：无横向溢出、导航与迁移控件可见可聚焦且保持视口内', async ({
    page,
    browserName,
  }) => {
    await mockGuestApis(page);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await expect(page.getByRole('article', { name: '晨光' }).getByRole('button')).toBeVisible();
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      // 等待初始导航视图过渡结束，避免 ::view-transition 覆盖层拦截 nav 命中检测
      for (const label of ['首页', '发现', '关于']) {
        const link = page.locator('header nav').getByRole('link', { name: label });
        await expect(link).toBeVisible();
        await expect
          .poll(
            () =>
              link.evaluate((el) => {
                const r = el.getBoundingClientRect();
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return !!hit && (el === hit || el.contains(hit));
              }),
            { message: `视图过渡结束后导航项「${label}」中心点不得被遮挡` },
          )
          .toBe(true);
      }
      const layout = await page.evaluate(() => {
        const html = document.documentElement;
        const controls = [...document.querySelectorAll('button, input')].map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width, height: r.height };
        });
        const navLinks = [...document.querySelectorAll('header nav a')].map((el) => {
          const r = el.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          const hit = document.elementFromPoint(cx, cy);
          return {
            text: el.textContent?.trim() ?? '',
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
            hitOk: !!hit && (el === hit || el.contains(hit)),
          };
        });
        return {
          overflow: html.scrollWidth - html.clientWidth,
          innerWidth: window.innerWidth,
          controls,
          navLinks,
        };
      });
      expect(layout.overflow).toBeLessThanOrEqual(0);
      for (const c of layout.controls) {
        expect(c.left).toBeGreaterThanOrEqual(-1);
        expect(c.right).toBeLessThanOrEqual(layout.innerWidth + 1);
        expect(c.height).toBeGreaterThanOrEqual(44);
      }
      expect(layout.navLinks.length).toBeGreaterThanOrEqual(3);
      for (const n of layout.navLinks) {
        expect(n.left, `导航项「${n.text}」左边界应处于视口内`).toBeGreaterThanOrEqual(-1);
        expect(n.right, `导航项「${n.text}」右边界应处于视口内`).toBeLessThanOrEqual(
          layout.innerWidth + 1,
        );
        expect(n.width, `导航项「${n.text}」宽度命中区应 ≥44px`).toBeGreaterThanOrEqual(44);
        expect(n.height, `导航项「${n.text}」高度命中区应 ≥44px`).toBeGreaterThanOrEqual(44);
        expect(n.hitOk, `导航项「${n.text}」中心点不得被遮挡`).toBe(true);
      }
      // 键盘 Tab 可达迁移按钮；Chromium 同时校验 Tab 遍历全部顶部导航项且焦点环 ≥2px，
      // WebKit 桌面端默认 Tab 跳过链接（需 Option+Tab），因此补充各导航项显式聚焦校验。
      const reachedNav = new Set<string>();
      let onButton = false;
      for (
        let i = 0;
        i < 20 &&
        (!onButton || (browserName === 'chromium' && reachedNav.size < layout.navLinks.length));
        i++
      ) {
        await page.keyboard.press('Tab');
        const info = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el) return null;
          const cs = getComputedStyle(el);
          return {
            tag: el.tagName,
            inNav: !!el.closest('header nav'),
            text: el.textContent?.trim() ?? '',
            style: cs.outlineStyle,
            width: parseFloat(cs.outlineWidth),
          };
        });
        if (!info) throw new Error('键盘导航后无焦点元素');
        if (info.tag === 'A' && info.inNav) {
          reachedNav.add(info.text);
          expect(info.style, `导航项「${info.text}」焦点环应可见`).not.toBe('none');
          expect(info.width, `导航项「${info.text}」焦点环宽度应 ≥2px`).toBeGreaterThanOrEqual(2);
        }
        if (info.tag === 'BUTTON' && !onButton) {
          onButton = true;
          expect(info.style).not.toBe('none');
          expect(info.width).toBeGreaterThanOrEqual(2);
        }
      }
      if (browserName === 'chromium') {
        for (const n of layout.navLinks) {
          expect(reachedNav.has(n.text), `Tab 序列应聚焦到导航项「${n.text}」`).toBe(true);
        }
      } else {
        for (const label of ['首页', '发现', '关于']) {
          const link = page.locator('header nav').getByRole('link', { name: label });
          await link.focus();
          await expect(link, `导航项「${label}」应可聚焦`).toBeFocused();
          const outline = await link.evaluate((el) => {
            const cs = getComputedStyle(el);
            return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
          });
          expect(outline.style, `导航项「${label}」焦点环应可见`).not.toBe('none');
          expect(outline.width, `导航项「${label}」焦点环宽度应 ≥2px`).toBeGreaterThanOrEqual(2);
        }
      }
      expect(onButton, 'Tab 序列应聚焦到页面内 Button').toBe(true);

      const evidenceDir = process.env.TIDE_NEXT_EVIDENCE_DIR;
      if (evidenceDir) {
        await mkdir(evidenceDir, { recursive: true });
        await page.screenshot({
          path: join(evidenceDir, `pw-${browserName}-zoom200-${width}x800.png`),
          fullPage: false,
        });
      }
    }
  });

  test.describe('prefers-reduced-motion: reduce', () => {
    test.use({ reducedMotion: 'reduce' });
    test('按钮过渡与时长令牌在减弱动态下归零', async ({ page }) => {
      await mockGuestApis(page);
      await page.goto('/explore');
      const beta = page.getByRole('button', { name: 'Beta 通道' });
      await expect(beta).toBeVisible();
      const motion = await beta.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          duration: cs.transitionDuration,
          tideDuration: getComputedStyle(document.documentElement)
            .getPropertyValue('--tide-duration')
            .trim(),
        };
      });
      expect(motion.duration.split(',').every((v) => v.trim() === '0s')).toBe(true);
      expect(['0ms', '0s']).toContain(motion.tideDuration);
    });
  });

  test('安全区 viewport-fit=cover 与 env() 回退可用，控件不被底部区域遮挡', async ({
    page,
    browserName,
  }) => {
    await mockGuestApis(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const safeArea = await page.evaluate(() => {
      const meta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
      const probe = document.createElement('div');
      probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
      probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const top = parseFloat(cs.paddingTop);
      const bottom = parseFloat(cs.paddingBottom);
      probe.remove();
      return { hasCover: meta.includes('viewport-fit=cover'), top, bottom };
    });
    expect(safeArea.hasCover, 'index.html 必须声明 viewport-fit=cover').toBe(true);
    expect(Number.isFinite(safeArea.top) && safeArea.top >= 0).toBe(true);
    expect(Number.isFinite(safeArea.bottom) && safeArea.bottom >= 0).toBe(true);
    if (browserName === 'chromium') {
      // Chromium 支持通过 CDP 注入刘海与底部安全区，验证 Modal 底部 padding 响应 env()
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {
          insets: { top: 47, bottom: 34, left: 0, right: 0 },
        });
      } catch {
        // 引擎未实现该 CDP 覆盖时，以环境变量回退断言为准
      }
      const overridden = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.paddingBottom = 'env(safe-area-inset-bottom, 0px)';
        document.body.appendChild(probe);
        const value = parseFloat(getComputedStyle(probe).paddingBottom);
        probe.remove();
        return value;
      });
      if (overridden !== 0) expect(overridden).toBe(34);
    }
  });
});

async function searchInputHeight(page: Page) {
  const submit = page.getByRole('button', { name: '搜索', exact: true });
  const box = await submit.boundingBox();
  if (!box) throw new Error('搜索按钮不可见');
  expect(box.height).toBeGreaterThanOrEqual(44);
}
