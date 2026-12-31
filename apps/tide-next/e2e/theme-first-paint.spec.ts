import { expect, recordNetwork, recordRepro, test } from './fixtures';

const SYNTH_INIT_DATA =
  'auth_date=1767139200&hash=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef&user=%7B%22id%22%3A123456%2C%22first_name%22%3A%22Synthetic%22%7D';

function tgLaunchHash(bgColor: string, textColor: string): string {
  const params = JSON.stringify({ bg_color: bgColor, text_color: textColor });
  return `#tgWebAppData=${encodeURIComponent(SYNTH_INIT_DATA)}&tgWebAppPlatform=ios&tgWebAppVersion=8.0&tgWebAppThemeParams=${encodeURIComponent(params)}`;
}

const LIGHT_BG = 'rgb(244, 246, 249)';
const DARK_BG = 'rgb(15, 21, 28)';

interface ThemeScenario {
  id: string;
  osScheme: 'light' | 'dark';
  expected: 'light' | 'dark';
  expectedBg: string;
  hash: string;
  telegram: boolean;
}

const SCENARIOS: ThemeScenario[] = [
  {
    id: 'Web 浅色（OS 浅色）',
    osScheme: 'light',
    expected: 'light',
    expectedBg: LIGHT_BG,
    hash: '',
    telegram: false,
  },
  {
    id: 'Web 深色（OS 深色）',
    osScheme: 'dark',
    expected: 'dark',
    expectedBg: DARK_BG,
    hash: '',
    telegram: false,
  },
  {
    id: 'TG 浅色主题优先于深色系统',
    osScheme: 'dark',
    expected: 'light',
    expectedBg: LIGHT_BG,
    hash: tgLaunchHash('#FFFFFF', '#0F242D'),
    telegram: true,
  },
  {
    id: 'TG 深色主题优先于浅色系统',
    osScheme: 'light',
    expected: 'dark',
    expectedBg: DARK_BG,
    hash: tgLaunchHash('#0F151C', '#E8EEF5'),
    telegram: true,
  },
];

async function installTgProxy(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'TelegramWebviewProxy', {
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

async function readPaintColors(page: import('@playwright/test').Page) {
  return page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    colorScheme: getComputedStyle(document.documentElement).colorScheme,
    ds: document.documentElement.dataset.colorScheme ?? null,
    mounted: (document.getElementById('root')?.childElementCount ?? 0) > 0,
  }));
}

test.describe('主题与首帧初始化（chromium + webkit）', () => {
  for (const sc of SCENARIOS) {
    test(`${sc.id}：延迟应用脚本时首帧与就绪后配色一致`, async ({ browser, baseURL }, testInfo) => {
      recordNetwork(testInfo, '本地预览，入口 JS route 固定延迟 2500ms，禁用缓存');
      recordRepro(
        testInfo,
        `1. 模拟 colorScheme=${sc.osScheme} 2. route 延迟入口 assets/index-*.js 2500ms 3. 应用未挂载时采样首帧计算样式并截图 4. 放行脚本后断言就绪配色不变`,
      );
      const context = await browser.newContext({
        colorScheme: sc.osScheme,
        viewport: { width: 390, height: 844 },
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (err) => errors.push(String(err)));
      if (sc.telegram) await installTgProxy(page);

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

      await page.route('**/assets/index-*.js', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        await route.continue();
      });

      await page.goto(`${baseURL}/${sc.hash}`, { waitUntil: 'commit' });
      await page.waitForFunction(
        () => (window as unknown as { __firstPaint: unknown }).__firstPaint !== null,
        undefined,
        { timeout: 8000 },
      );

      const firstFrame = (await page.evaluate(
        () => (window as unknown as { __firstPaint: object }).__firstPaint,
      )) as Record<string, unknown>;
      expect(firstFrame).toEqual({
        bg: sc.expectedBg,
        colorScheme: sc.expected,
        ds: sc.expected,
        mounted: false,
      });

      const preShot = await page.screenshot();
      await testInfo.attach(`first-paint-${sc.osScheme}-${sc.expected}.png`, {
        body: preShot,
        contentType: 'image/png',
      });

      await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByText(sc.telegram ? 'Telegram 容器' : '普通浏览器')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-color-scheme', sc.expected);
      expect(await readPaintColors(page)).toEqual({
        bg: sc.expectedBg,
        colorScheme: sc.expected,
        ds: sc.expected,
        mounted: true,
      });

      const readyShot = await page.screenshot({ fullPage: true });
      await testInfo.attach(`ready-${sc.osScheme}-${sc.expected}.png`, {
        body: readyShot,
        contentType: 'image/png',
      });
      expect(errors).toEqual([]);
      await context.close();
    });
  }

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
      '打开首页 → 检查 h1 字号/margin、按钮边框与背景仍取 tokens.css 与 CSS Modules 值',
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
