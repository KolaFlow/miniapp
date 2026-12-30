import { expect, test } from './fixtures';

// R1-S4（KolaFlow/miniapp-server#197）登录联调用例（基于 #92 auth-contract.json 与 AccountPanel.tsx）。
// 使用 Playwright page.route 注入合成响应，跨 Chromium + WebKit 双引擎执行，不含真实凭据或用户数据。

const SYNTH_ACCOUNT_ID = 'a'.repeat(43);

test.describe('登录联调（#197 合成响应）', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/v1/sync/state', (route) =>
      route.fulfill({
        json: { revision: 0, favorites: [], follows: [], read_cursors: [], tombstones: [] },
      }),
    );
  });
  test('登录取消：用户在授权页取消后回到未登录态并可重试', async ({ page }) => {
    let startCalls = 0;
    await page.route('**/v1/session', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'login_required' }),
      }),
    );
    await page.route('**/v1/auth/start', (route) => {
      startCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          url: `https://oauth.telegram.org/auth?state=synth-${startCalls}`,
        }),
      });
    });
    await page.route('https://oauth.telegram.org/auth**', (route) => {
      const target = new URL('/?auth_error=cancelled', appOrigin).href;
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><script>location.replace(${JSON.stringify(target)});</script>`,
      });
    });

    await page.goto('/');
    const appOrigin = new URL(page.url()).origin;
    await expect(page.getByText('未登录')).toBeVisible();

    await page.getByRole('button', { name: 'Telegram 登录' }).click();
    await expect(page.getByRole('region', { name: '账户' }).getByRole('alert')).toHaveText(
      '已取消授权，可以重新登录。',
    );
    await expect(page).not.toHaveURL(/auth_error=/);
    await expect(page.getByText('未登录')).toBeVisible();
    expect(startCalls).toBe(1);

    await page.getByRole('button', { name: 'Telegram 登录' }).click();
    await expect.poll(() => startCalls).toBe(2);
    await expect(page.getByRole('region', { name: '账户' }).getByRole('alert')).toHaveText(
      '已取消授权，可以重新登录。',
    );
  });

  test('回调失败：区分状态失配、授权码过期、提供方错误与重新验证许可过期', async ({ page }) => {
    await page.route('**/v1/session', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'login_required' }),
      }),
    );

    const cases: Array<[string, string]> = [
      ['state_mismatch', '登录状态已失效，请重新发起登录。'],
      ['code_expired', '授权码已过期，请重新登录。'],
      ['provider_error', '授权服务暂时不可用，请重试。'],
      ['reauth_required', '请先重新验证已有登录方式。'],
    ];

    for (const [code, expectedText] of cases) {
      await page.goto(`/?auth_error=${code}`);
      await expect(page.getByRole('region', { name: '账户' }).getByRole('alert')).toHaveText(
        expectedText,
      );
      await expect(page).not.toHaveURL(/auth_error=/);
      await expect(page.getByText('未登录')).toBeVisible();
    }
  });

  test('绑定冲突：GitHub 账号已绑其他 TG 身份时返回 409 且不发放权益', async ({ page }) => {
    await page.route('**/v1/session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          account_id: SYNTH_ACCOUNT_ID,
          providers: ['telegram'],
          member: false,
        }),
      }),
    );
    await page.route('**/v1/auth/start', (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'github_already_bound' }),
      }),
    );

    await page.goto('/');
    await expect(page.getByText('无会员权益')).toBeVisible();
    await page.getByRole('button', { name: '绑定 GitHub' }).click();
    await expect(page.getByRole('region', { name: '账户' }).getByRole('alert')).toHaveText(
      'GitHub 已绑定其他账户，请改用未绑定的测试身份。',
    );
    await expect(page.getByText('无会员权益')).toBeVisible();
    await expect(page.getByText('会员权益有效')).toHaveCount(0);
  });

  test('会员撤权：服务端撤权后下一次校验即失去权益且缓存数据不再可见', async ({ page }) => {
    let isMember = true;
    await page.route('**/v1/session', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          account_id: SYNTH_ACCOUNT_ID,
          providers: ['telegram', 'github'],
          member: isMember,
        }),
      }),
    );

    await page.goto('/');
    await expect(page.getByText('会员权益有效')).toBeVisible();

    isMember = false;
    await page.getByRole('button', { name: '刷新权益' }).click();
    await expect(page.getByText('无会员权益')).toBeVisible();
    await expect(page.getByText('会员权益有效')).toHaveCount(0);
  });

  test('退出登录：会话与三层缓存（cookie/sessionStorage/Query+Store）全部清理', async ({
    page,
  }) => {
    let loggedIn = true;
    let logoutCsrfHeader = '';
    await page.route('**/v1/session', (route) => {
      if (!loggedIn) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'login_required' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          account_id: SYNTH_ACCOUNT_ID,
          providers: ['telegram', 'github'],
          member: true,
        }),
      });
    });
    await page.route('**/v1/logout', (route) => {
      logoutCsrfHeader = route.request().headers()['x-r1-csrf'] ?? '';
      loggedIn = false;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
    });

    await page.goto('/');
    await expect(page.getByText('会员权益有效')).toBeVisible();

    await page.evaluate(() => {
      sessionStorage.setItem('tma.js/launch-params', 'synth-launch');
      sessionStorage.setItem('__telegram__initParams', 'synth-init');
    });

    await page.getByRole('button', { name: '退出登录' }).click();
    await expect(page.getByText('未登录')).toBeVisible();
    expect(logoutCsrfHeader).toBe('1');

    const remainingKeys = await page.evaluate(() => ({
      launch: sessionStorage.getItem('tma.js/launch-params'),
      init: sessionStorage.getItem('__telegram__initParams'),
    }));
    expect(remainingKeys.launch).toBeNull();
    // telegram-web-app.js 重载时会初始化空对象 "{}"，确认原合成凭据已彻底清除
    expect(remainingKeys.init === null || remainingKeys.init === '{}').toBe(true);

    await page.reload();
    await expect(page.getByText('未登录')).toBeVisible();
    await expect(page.getByText('会员权益有效')).toHaveCount(0);
  });
});

test('真实导航形态的冲突回跳保留原会话并清理错误参数', async ({ page }) => {
  await page.route('**/v1/session', (route) =>
    route.fulfill({
      json: { account_id: SYNTH_ACCOUNT_ID, providers: ['telegram'], member: false },
    }),
  );
  await page.route('**/v1/sync/state', (route) =>
    route.fulfill({
      json: { revision: 0, favorites: [], follows: [], read_cursors: [], tombstones: [] },
    }),
  );
  await page.goto('/?auth_error=github_already_bound');
  await expect(page.getByText('GitHub 已绑定其他账户，请改用未绑定的测试身份。')).toBeVisible();
  await expect(page.getByText('无会员权益')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});
