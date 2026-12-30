import { LEGACY_ENTRY } from '../src/lib/legacy';
import { expect, recordRepro, test } from './fixtures';

const SYNTH_INIT_DATA =
  'auth_date=1767139200&hash=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef&user=%7B%22id%22%3A123456%2C%22first_name%22%3A%22Synthetic%22%7D';

const TG_LAUNCH_HASH = `#tgWebAppData=${encodeURIComponent(SYNTH_INIT_DATA)}&tgWebAppPlatform=ios&tgWebAppVersion=8.0&tgWebAppThemeParams=${encodeURIComponent('{"bg_color":"#0F151C","text_color":"#E8EEF5"}')}`;

test.describe('核心路径（chromium + webkit 双引擎）', () => {
  test('独立 Web 入口加载并展示产物清单', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. vite preview 起 dist-next 2. 打开 / 3. 断言标题、环境徽章与 gzip 清单渲染',
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible();
    await expect(page.getByText('普通浏览器')).toBeVisible();
    await expect(page.getByTestId('entry-gzip')).toContainText('gzip');
    await expect(page.getByTestId('async-chunks')).toContainText('gzip');
    await page.screenshot({ path: 'test-results/tide-next-home.png', fullPage: true });
  });

  test('合成 TG 容器启动：识别环境、暗色主题并发送 web_app_ready', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. addInitScript 注入 TelegramWebviewProxy 捕获桩 2. 打开 /#tgWebAppData=…&tgWebAppPlatform=ios&tgWebAppThemeParams=暗色 3. 断言 Telegram 容器徽章、data-color-scheme=dark、桩收到 web_app_ready',
    );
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
    await page.goto(`/${TG_LAUNCH_HASH}`);
    await expect(page.getByText('Telegram 容器')).toBeVisible();
    await expect(page.getByText('平台 ios')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-color-scheme', 'dark');
    const events = await page.evaluate(
      () => (window as unknown as { __tgEvents?: string[][] }).__tgEvents ?? [],
    );
    expect(events.map(([event]) => event)).toContain('web_app_ready');
    await page.screenshot({ path: 'test-results/tide-next-tg-launch.png', fullPage: true });
  });

  test('旧目录深链回跳旧入口并保留查询串', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. route 拦截旧 Pages 域名返回合成占位页 2. 打开 /?view=explore&q=synth 3. 断言被 replace 到旧入口且查询串逐字保留',
    );
    await page.route(`${LEGACY_ENTRY}**`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>legacy stub</title>',
      }),
    );
    await page.goto('/?view=explore&q=synth');
    await expect(page).toHaveURL(`${LEGACY_ENTRY}?view=explore&q=synth`);
  });

  test('startapp 深链（含 TG 启动串）回跳旧入口并只保留业务参数', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. route 拦截旧 Pages 域名 2. 打开 /#tgWebAppData=…&tgWebAppStartParam=ext_aGVsbG8 3. 断言回跳旧入口且只携带 start 参数',
    );
    await page.route(`${LEGACY_ENTRY}**`, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>legacy stub</title>',
      }),
    );
    const hash = `#tgWebAppData=${encodeURIComponent(SYNTH_INIT_DATA)}&tgWebAppStartParam=ext_aGVsbG8&tgWebAppPlatform=ios`;
    await page.goto(`/${hash}`);
    await expect(page).toHaveURL(`${LEGACY_ENTRY}#tgWebAppStartParam=ext_aGVsbG8`);
  });

  test('刷新后路由路径保持可达', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 直接打开 /about（深链入口） 2. reload 3. 断言仍在 /about 且标题渲染（SPA history 回退生效）',
    );
    await page.goto('/about');
    await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible();
  });

  test('TG 会话刷新后仍识别合成容器', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 带合成 TG 启动 hash 打开 / 2. reload 3. 断言 Telegram 容器徽章仍在（hash 会话可回放）',
    );
    await page.addInitScript(() => {
      Object.defineProperty(window, 'TelegramWebviewProxy', {
        value: { postEvent() {} },
      });
    });
    await page.goto(`/${TG_LAUNCH_HASH}`);
    await expect(page.getByText('Telegram 容器')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Telegram 容器')).toBeVisible();
  });

  test('浏览器前进后退在首页与关于页之间正确切换', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 打开 / 2. 点击导航「关于」进入 /about 3. goBack 回首页 4. goForward 回关于页 5. 断言每步标题正确、无整页刷新',
    );
    await page.goto('/');
    await page.getByRole('link', { name: '关于' }).click();
    await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Tide Next', level: 1 })).toBeVisible();
    await expect(page.getByTestId('entry-gzip')).toBeVisible();
    await page.goForward();
    await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible();
  });
});

test('TG 换号后同一容器不能用旧启动标识恢复会话', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'TelegramWebviewProxy', { value: { postEvent() {} } }),
  );
  const launches: string[] = [];
  await page.route('**/v1/tg/session', async (route) => {
    launches.push(route.request().headers()['x-r1-launch'] ?? '');
    await route.fulfill({ status: 401, json: { error: 'login_required' } });
  });
  await page.goto('/' + TG_LAUNCH_HASH);
  await expect(page.getByText('在 Telegram 登录')).toBeVisible();
  await page.goto('/about');
  await page.goto(
    '/' +
      TG_LAUNCH_HASH.replace('0123456789abcdef', 'fedcba9876543210').replace(
        '123456%2C',
        '654321%2C',
      ),
  );
  await expect(page.getByText('在 Telegram 登录')).toBeVisible();
  expect(launches[0]).toHaveLength(43);
  expect(launches.at(-1)).toHaveLength(43);
  expect(launches[0]).not.toBe(launches.at(-1));
});
