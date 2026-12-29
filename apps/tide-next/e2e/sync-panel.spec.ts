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
