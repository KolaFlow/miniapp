import { LEGACY_ENTRY } from '../src/lib/legacy';
import { expect, test } from './fixtures';

test('旧入口按目标视图保留业务参数并落实收藏、通道和日历优先级', async ({ page }) => {
  await page.route(LEGACY_ENTRY + '**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'legacy' }),
  );
  for (const [from, to] of [
    ['view=lib&cat=收藏&status=beta&filter=a&tag=b', 'view=lib&status=beta&filter=a'],
    ['view=lib&cat=收藏', 'view=lib&status=favs'],
    [
      'view=external&category=tools&sort=name&tag=t&cat=other',
      'view=external&category=tools&sort=name&tag=t',
    ],
    ['view=explore&kind=apps&app=x&tag=t', 'view=explore&kind=apps&app=x'],
    [
      'view=surge&channel=stable&cal=1#tgWebAppStartParam=surge-b-2026-12-01',
      'view=surge&channel=beta&cal=1&tgWebAppStartParam=surge-b-2026-12-01',
    ],
  ] as const) {
    await page.goto('/?' + from);
    await expect(page).toHaveURL(`${LEGACY_ENTRY}?${to}`);
  }
});
test('冷启动、无效日期和超过解析上限均明确提示', async ({ page }) => {
  for (const [input, note] of [
    ['view=me', '冷启动忽略'],
    ['view=surge&channel=stable&cal=1', '仅在 Beta'],
    ['tgWebAppStartParam=surge-b-2026-02-30', '日期无效'],
    ['tgWebAppStartParam=' + 'x'.repeat(513), '512'],
    ['pending=https://invalid.example', '内部相对目标'],
    ['legacyLayout=grid', '无等价项'],
  ] as const) {
    await page.goto('/?' + input);
    await expect(page.getByText(note, { exact: false }).first()).toBeVisible();
  }
});
test('生成限长的内部详情链接，登录后按最新会员状态展示且不能自动安装', async ({ page }) => {
  let state = 'guest';
  await page.route('**/v1/session', (route) =>
    state === 'guest'
      ? route.fulfill({ status: 401, json: { error: 'login_required' } })
      : route.fulfill({
          json: { account_id: 'a'.repeat(43), providers: ['telegram'], member: state === 'member' },
        }),
  );
  await page.route('**/v1/sync/state', (route) =>
    route.fulfill({
      json: { revision: 0, favorites: [], follows: [], read_cursors: [], tombstones: [] },
    }),
  );
  await page.goto('/');
  const link = page.getByRole('article', { name: '晨光' }).getByRole('link', { name: '查看详情' });
  expect((await link.getAttribute('href'))?.slice(2).length).toBeLessThanOrEqual(64);
  await link.click();
  await expect(page.getByText('登录后核验权益并查看详情。')).toBeVisible();
  state = 'nonmember';
  await page.reload();
  await expect(page.getByText('当前账户无查看权益。')).toBeVisible();
  state = 'member';
  await page.getByRole('button', { name: '刷新权益' }).click();
  await expect(page.getByText('晨光 · 模块详情')).toBeVisible();
  await expect(page.getByRole('button', { name: '安装' })).toHaveCount(0);
  await page.getByRole('button', { name: '关闭详情' }).click();
  await page.reload();
  await expect(page.getByText('晨光 · 模块详情')).toHaveCount(0);
});
