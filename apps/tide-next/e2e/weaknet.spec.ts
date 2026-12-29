import { expect, recordNetwork, recordRepro, test } from './fixtures';

function delayRoute(handler: (href: string) => boolean, ms: number) {
  return async (route: { request: () => { url: () => string }; continue: () => Promise<void> }) => {
    if (handler(route.request().url())) {
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
    await route.continue();
  };
}

test.describe('弱网与降级（chromium + webkit 双引擎，route 级模拟）', () => {
  test('全站每响应 +400ms 仍可完成首屏', async ({ page }, testInfo) => {
    recordNetwork(testInfo, '模拟 RTT：本站所有请求响应前延迟 400ms（route 注入，非 CDP）');
    recordRepro(
      testInfo,
      '1. route 拦截 127.0.0.1 全部请求，逐个延迟 400ms 后放行 2. 打开 / 3. 断言标题与 gzip 清单在超时前渲染',
    );
    await page.route(
      '**/*',
      delayRoute((href) => href.startsWith('http://127.0.0.1:4173'), 400),
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('entry-gzip')).toBeVisible({ timeout: 20_000 });
  });

  test('manifest 请求失败时优雅降级且导航不受影响', async ({ page }, testInfo) => {
    recordNetwork(testInfo, '断连模拟：manifest.json 请求直接 abort（net::Failed），其余正常');
    recordRepro(
      testInfo,
      '1. route 拦截 manifest.json 返回 abort 2. 打开 / 3. 断言显示「产物清单不可用」且页面正常 4. 进入 /about 验证导航仍可用',
    );
    await page.route('**/manifest.json', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible();
    await expect(page.getByText('产物清单不可用')).toBeVisible();
    await page.getByRole('link', { name: '关于' }).click();
    await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible();
  });

  test('异步 chunk 延迟期间显示加载占位并在到达后完成', async ({ page }, testInfo) => {
    recordNetwork(testInfo, '慢链路模拟：About 异步 chunk 响应前延迟 1500ms');
    recordRepro(
      testInfo,
      '1. route 拦截 assets/About-*.js 延迟 1500ms 放行 2. 打开 / 点击「关于」 3. 断言先出现「加载中…」占位 4. 断言 chunk 到达后标题渲染',
    );
    await page.route(
      '**/assets/About-*.js',
      delayRoute(() => true, 1500),
    );
    await page.goto('/');
    await page.getByRole('link', { name: '关于' }).click();
    await expect(page.getByText('加载中…')).toBeVisible();
    await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible({
      timeout: 15_000,
    });
  });
});
