import { expect, test } from './fixtures';

test('访客导入需确认，冲突时显示服务端删除状态且不重试写入', async ({ page }) => {
  let signedIn = false;
  let writes = 0;
  const account = { account_id: 'a'.repeat(43), providers: ['telegram'], member: false };
  const state = { revision: 0, favorites: [], follows: [], read_cursors: [], tombstones: [] };
  await page.route('**/v1/session', (route) =>
    signedIn
      ? route.fulfill({ json: account })
      : route.fulfill({ status: 401, json: { error: 'login_required' } }),
  );
  await page.route('**/v1/sync/state', (route) => route.fulfill({ json: state }));
  await page.route('**/v1/sync/mutate', (route) => {
    writes++;
    const body = route.request().postDataJSON();
    expect(body.base_revision).toBe(0);
    expect(body.operations).toEqual([{ type: 'fav_add', item_id: 'r1-alpha' }]);
    return route.fulfill({
      status: 409,
      json: {
        error: 'revision_conflict',
        server_revision: 1,
        diff_preview: [
          { entity: 'favorite', key: 'r1-alpha', reason: 'tombstoned', server_revision: 1 },
        ],
        server_state: {
          ...state,
          revision: 1,
          tombstones: [{ entity: 'favorite', key: 'r1-alpha', revision: 1, updated_at: 1 }],
        },
      },
    });
  });
  await page.goto('/');
  const item = page.getByRole('article', { name: '晨光' });
  await item.getByRole('button', { name: '收藏', exact: true }).click();
  await expect(item.getByRole('button', { name: '取消收藏' })).toBeVisible();
  signedIn = true;
  await page.reload();
  await page.getByRole('button', { name: '预览访客收藏' }).click();
  expect(writes).toBe(0);
  await page.getByRole('button', { name: '确认导入' }).click();
  await expect(page.getByText('同步版本 1')).toBeVisible();
  await expect(page.getByText(/其他设备已更新/)).toBeVisible();
  await page.getByRole('button', { name: '预览访客收藏' }).click();
  await expect(page.getByRole('button', { name: '确认导入' })).toBeDisabled();
  expect(writes).toBe(1);
});

test('普通收藏不清理访客记录，确认导入仅清理本次成功新增的条目', async ({ page }) => {
  const guestKey = 'tide-next:guest-favs';
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify(['r1-alpha', 'r1-beta']));
  }, guestKey);
  const guest = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), guestKey);
  const account = { account_id: 'a'.repeat(43), providers: ['telegram'], member: false };
  const state = {
    revision: 1,
    favorites: [{ item_id: 'r1-beta', updated_at: 1, revision: 1 }],
    follows: [],
    read_cursors: [],
    tombstones: [],
  };
  await page.route('**/v1/session', (route) => route.fulfill({ json: account }));
  await page.route('**/v1/sync/state', (route) => route.fulfill({ json: state }));
  await page.route('**/v1/sync/mutate', (route) => {
    const body = route.request().postDataJSON();
    expect(body.base_revision).toBe(state.revision);
    const id = state.revision === 1 ? 'r1-gamma' : 'r1-alpha';
    expect(body.operations).toEqual([{ type: 'fav_add', item_id: id }]);
    state.revision++;
    state.favorites.push({ item_id: id, updated_at: 2, revision: state.revision });
    return route.fulfill({
      json: { op_id: body.op_id, revision: state.revision, replayed: false, state },
    });
  });
  await page.goto('/');
  await page.getByRole('article', { name: '夜航' }).getByRole('button', { name: '收藏' }).click();
  await expect(page.getByText('同步版本 2')).toBeVisible();
  expect(await guest()).toEqual(['r1-alpha', 'r1-beta']);
  await page.getByRole('button', { name: '预览访客收藏' }).click();
  await expect(page.getByText(/可导入 r1-alpha · 已收藏 1/)).toBeVisible();
  await page.getByRole('button', { name: '确认导入' }).click();
  await expect(page.getByText('同步版本 3')).toBeVisible();
  expect(await guest()).toEqual(['r1-beta']);
});
