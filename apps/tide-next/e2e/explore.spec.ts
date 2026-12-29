import { expect, recordRepro, test } from './fixtures';

test.describe('发现页类型安全筛选（chromium + webkit 双引擎）', () => {
  test('深链 /explore?s=favs 直接激活收藏筛选', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 直接打开 /explore?s=favs 2. 断言收藏筛选 aria-current=page 3. 断言可分享深链展示',
    );
    await page.goto('/explore?s=favs');
    await expect(page.getByRole('link', { name: '收藏' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('explore-href')).toContainText('s=favs');
  });

  test('非法筛选值回退默认且不阻断页面', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 打开 /explore?s=bogus 2. 断言 zod catch 回退激活「全部」3. 断言标题正常渲染',
    );
    await page.goto('/explore?s=bogus');
    await expect(page.getByRole('heading', { name: '发现' })).toBeVisible();
    await expect(page.getByRole('link', { name: '全部' })).toHaveAttribute('aria-current', 'page');
  });

  test('点击筛选与通道切换同步 URL，刷新后状态保持', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 打开 /explore 2. 点击「更新」筛选 3. 点击「Beta 通道」 4. 断言 URL 含 s=updated&ch=beta 5. reload 断言筛选与日期输入仍在',
    );
    await page.goto('/explore');
    await page.getByRole('link', { name: '更新' }).click();
    await page.getByRole('button', { name: 'Beta 通道' }).click();
    await expect(page).toHaveURL(/s=updated/);
    await expect(page).toHaveURL(/ch=beta/);
    await expect(page.getByLabel('更新日期')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('link', { name: '更新' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByLabel('更新日期')).toBeVisible();
  });

  test('静态预览无后端时目录索引优雅降级', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 打开 /explore（preview 静态服务，/catalog/index 404）2. 断言降级文案 3. 断言筛选仍可用',
    );
    await page.goto('/explore');
    await expect(page.getByText(/目录数据暂不可用/)).toBeVisible();
    await page.getByRole('link', { name: '新增' }).click();
    await expect(page.getByRole('link', { name: '新增' })).toHaveAttribute('aria-current', 'page');
  });
});
