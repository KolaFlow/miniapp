import type { Page } from '@playwright/test';
import { expect, recordNetwork, recordRepro, test } from './fixtures';

const SYNTH_INIT_DATA =
  'auth_date=1767139200&hash=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef&user=%7B%22id%22%3A123456%2C%22first_name%22%3A%22Synthetic%22%7D';

const ENTRY_SCRIPT_DELAY_MS = 2500;
const LIGHT_BG = 'rgb(244, 246, 249)';
const DARK_BG = 'rgb(15, 21, 28)';

function tgLaunchHash(bgColor: string, textColor: string): string {
  const params = JSON.stringify({ bg_color: bgColor, text_color: textColor });
  return `#tgWebAppData=${encodeURIComponent(SYNTH_INIT_DATA)}&tgWebAppPlatform=ios&tgWebAppVersion=8.0&tgWebAppThemeParams=${encodeURIComponent(params)}`;
}

interface ThemeScenario {
  id: string;
  osScheme: 'light' | 'dark';
  expected: 'light' | 'dark';
  hash: string;
  telegram: boolean;
}

const SCENARIOS: ThemeScenario[] = [
  { id: 'Web 浅色（OS 浅色）', osScheme: 'light', expected: 'light', hash: '', telegram: false },
  { id: 'Web 深色（OS 深色）', osScheme: 'dark', expected: 'dark', hash: '', telegram: false },
  {
    id: 'TG 浅色主题优先于深色系统',
    osScheme: 'dark',
    expected: 'light',
    hash: tgLaunchHash('#FFFFFF', '#0F242D'),
    telegram: true,
  },
  {
    id: 'TG 深色主题优先于浅色系统',
    osScheme: 'light',
    expected: 'dark',
    hash: tgLaunchHash('#0F151C', '#E8EEF5'),
    telegram: true,
  },
];

const RESTORE_SCENARIOS: {
  id: string;
  osScheme: 'light' | 'dark';
  tgScheme: 'light' | 'dark';
  hash: string;
}[] = [
  {
    id: 'TG 深色、系统浅色：清除启动片段刷新后首帧与就绪均为深色',
    osScheme: 'light',
    tgScheme: 'dark',
    hash: tgLaunchHash('#0F151C', '#E8EEF5'),
  },
  {
    id: 'TG 浅色、系统深色：清除启动片段刷新后首帧与就绪均为浅色',
    osScheme: 'dark',
    tgScheme: 'light',
    hash: tgLaunchHash('#FFFFFF', '#0F242D'),
  },
];

async function installTgProxy(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'TelegramWebviewProxy', {
      configurable: true,
      value: {
        postEvent(event: string, data: string) {
          const w = window as unknown as { __tgEvents: [string, string][] };
          w.__tgEvents = w.__tgEvents ?? [];
          w.__tgEvents.push([event, data]);
        },
      },
    });
  });
}

async function readPaintColors(page: Page) {
  return page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    ds: document.documentElement.dataset.colorScheme ?? null,
    mounted: (document.getElementById('root')?.childElementCount ?? 0) > 0,
  }));
}

async function installFirstPaintSampler(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __firstPaint?: unknown }).__firstPaint = null;
    function sample() {
      const saved = window as unknown as { __firstPaint: unknown };
      if (saved.__firstPaint) return;
      if (document.body) {
        const bg = getComputedStyle(document.body).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)') {
          saved.__firstPaint = {
            bg,
            colorScheme: getComputedStyle(document.documentElement).colorScheme,
            ds: document.documentElement.dataset.colorScheme ?? null,
            mounted: (document.getElementById('root')?.childElementCount ?? 0) > 0,
          };
          return;
        }
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
}

async function delayEntryScript(page: Page) {
  await page.route('**/assets/index-*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ENTRY_SCRIPT_DELAY_MS));
    await route.continue();
  });
}

async function readFirstPaint(page: Page) {
  await page.waitForFunction(
    () => (window as unknown as { __firstPaint: unknown }).__firstPaint !== null,
    undefined,
    { timeout: 8000 },
  );
  return page.evaluate(
    () => (window as unknown as { __firstPaint: Record<string, unknown> }).__firstPaint,
  );
}

function expectedFrame(scheme: 'light' | 'dark', mounted: boolean) {
  return {
    bg: scheme === 'dark' ? DARK_BG : LIGHT_BG,
    colorScheme: scheme,
    ds: scheme,
    mounted,
  };
}

async function assertReadyTheme(
  page: Page,
  scheme: 'light' | 'dark',
  insideTelegram: boolean,
  errors: string[],
) {
  await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(insideTelegram ? 'Telegram 容器' : '普通浏览器')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-color-scheme', scheme);
  expect(await readPaintColors(page)).toEqual(expectedFrame(scheme, true));
  expect(errors).toEqual([]);
}

function officialWebAppColorScheme(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { Telegram?: { WebApp?: { colorScheme?: string } } };
    return w.Telegram?.WebApp?.colorScheme ?? null;
  });
}

test.describe('主题与首帧初始化（chromium + webkit）', () => {
  for (const sc of SCENARIOS) {
    test(`${sc.id}：延迟应用脚本时首帧与就绪后配色一致`, async ({ browser, baseURL }, testInfo) => {
      recordNetwork(testInfo, '本地预览，入口 JS route 固定延迟 2500ms，禁用缓存');
      recordRepro(
        testInfo,
        `1. 模拟 colorScheme=${sc.osScheme} 2. route 延迟入口 assets/index-*.js 2500ms 3. 应用未挂载时采样首帧并截图 4. 放行脚本后断言就绪配色不变`,
      );
      const context = await browser.newContext({
        colorScheme: sc.osScheme,
        viewport: { width: 390, height: 844 },
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(String(err)));
        if (sc.telegram) await installTgProxy(page);
        await installFirstPaintSampler(page);
        await delayEntryScript(page);

        await page.goto(`${baseURL}/${sc.hash}`, { waitUntil: 'commit' });
        expect(await readFirstPaint(page)).toEqual(expectedFrame(sc.expected, false));
        await testInfo.attach(`first-paint-os-${sc.osScheme}-app-${sc.expected}.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });

        await assertReadyTheme(page, sc.expected, sc.telegram, errors);
        await testInfo.attach(`ready-os-${sc.osScheme}-app-${sc.expected}.png`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        });
      } finally {
        await context.close();
      }
    });
  }

  for (const sc of RESTORE_SCENARIOS) {
    test(sc.id, async ({ browser, baseURL }, testInfo) => {
      recordNetwork(testInfo, '本地预览，首次与刷新后入口 JS 均固定延迟 2500ms（≥900ms）');
      recordRepro(
        testInfo,
        `1. OS ${sc.osScheme} + TG ${sc.tgScheme} hash 启动并确认 Telegram 容器 2. 同一上下文/页面 history.replaceState 移除 hash 3. reload 后首帧与就绪均取 TG ${sc.tgScheme}`,
      );
      const context = await browser.newContext({
        colorScheme: sc.osScheme,
        viewport: { width: 390, height: 844 },
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(String(err)));
        await installTgProxy(page);
        await installFirstPaintSampler(page);
        await delayEntryScript(page);

        await page.goto(`${baseURL}/${sc.hash}`, { waitUntil: 'commit' });
        expect(await readFirstPaint(page)).toEqual(expectedFrame(sc.tgScheme, false));
        await assertReadyTheme(page, sc.tgScheme, true, errors);
        expect(await officialWebAppColorScheme(page)).toBe(sc.tgScheme);

        await page.evaluate(() => history.replaceState(null, '', '/'));
        expect(new URL(page.url()).hash).toBe('');

        await page.reload({ waitUntil: 'commit' });
        expect(await readFirstPaint(page)).toEqual(expectedFrame(sc.tgScheme, false));
        expect(await officialWebAppColorScheme(page)).toBe(sc.tgScheme);
        await testInfo.attach(`restore-${sc.tgScheme}-first-paint.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });

        await assertReadyTheme(page, sc.tgScheme, true, errors);
        await testInfo.attach(`restore-${sc.tgScheme}-ready.png`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        });
      } finally {
        await context.close();
      }
    });
  }

  for (const system of ['light', 'dark'] as const) {
    test(`普通 Web 无启动参数与 TG 会话（OS ${system}）：官方 WebApp 存在仍跟随系统`, async ({
      browser,
      baseURL,
    }, testInfo) => {
      recordRepro(
        testInfo,
        `OS ${system}，无 hash、无 sessionStorage 会话，正常加载官方 SDK 后延迟断言首帧与就绪均为 ${system}`,
      );
      const context = await browser.newContext({
        colorScheme: system,
        viewport: { width: 390, height: 844 },
      });
      try {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (err) => errors.push(String(err)));
        await installFirstPaintSampler(page);
        await delayEntryScript(page);

        await page.goto(`${baseURL}/`, { waitUntil: 'commit' });
        expect(await readFirstPaint(page)).toEqual(expectedFrame(system, false));
        expect(await officialWebAppColorScheme(page)).not.toBeNull();
        await testInfo.attach(`web-${system}-first-paint.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });

        await assertReadyTheme(page, system, false, errors);
      } finally {
        await context.close();
      }
    });
  }

  test('普通 Web 仅有旧深色主题缓存但无有效启动参数：首帧与就绪仍跟随 OS 浅色', async ({
    browser,
    baseURL,
  }, testInfo) => {
    recordRepro(
      testInfo,
      '预置 __telegram__themeParams / __telegram__initParams 仅有深色 themeParams 而缺 platform/version，验证不误判 TG',
    );
    const context = await browser.newContext({
      colorScheme: 'light',
      viewport: { width: 390, height: 844 },
    });
    try {
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(String(err)));
      await page.addInitScript(() => {
        sessionStorage.setItem('__telegram__themeParams', JSON.stringify({ bg_color: '#0F151C' }));
        sessionStorage.setItem(
          '__telegram__initParams',
          JSON.stringify({ tgWebAppThemeParams: '{"bg_color":"#0F151C"}' }),
        );
      });
      await installFirstPaintSampler(page);
      await delayEntryScript(page);

      await page.goto(`${baseURL}/`, { waitUntil: 'commit' });
      expect(await readFirstPaint(page)).toEqual(expectedFrame('light', false));
      expect(await officialWebAppColorScheme(page)).toBe('dark');
      await assertReadyTheme(page, 'light', false, errors);
    } finally {
      await context.close();
    }
  });

  test('Web 系统配色运行时切换：浅色 → 深色 → 浅色', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      'OS 浅色打开首页 → emulateMedia 切 dark → 断言 dataset 与 body 背景切深 → 切回 light',
    );
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'light');
    expect((await readPaintColors(page)).bg).toBe(LIGHT_BG);

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'dark');
    await expect.poll(async () => (await readPaintColors(page)).bg).toBe(DARK_BG);

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'light');
    await expect.poll(async () => (await readPaintColors(page)).bg).toBe(LIGHT_BG);
  });

  test('关闭 Preflight：现有基础样式与 CSS Modules 样式不被重置', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '打开首页 → 检查 h1 字号、按钮边框与圆角仍取 tokens.css 与 CSS Modules 值',
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible();

    const h1 = page.getByRole('heading', { name: 'Tide Next' });
    await expect(h1).toHaveCSS('font-size', '25.6px');

    const button = page.getByRole('button').first();
    const btnStyles = await button.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        borderTopWidth: cs.borderTopWidth,
        borderRadius: cs.borderRadius,
        fontWeight: cs.fontWeight,
      };
    });
    expect(btnStyles.borderTopWidth).toBe('1px');
    expect(btnStyles.borderRadius).toBe('12px');
    expect(btnStyles.fontWeight).toBe('600');
  });
});
