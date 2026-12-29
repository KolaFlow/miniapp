import { expect, test } from '@playwright/test';

test('首页渲染并展示产物 gzip 数据', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tide Next' })).toBeVisible();
  await expect(page.getByTestId('entry-gzip')).toContainText('gzip');
  await expect(page.getByTestId('async-chunks')).toContainText('gzip');
  await page.screenshot({ path: 'test-results/tide-next-home.png', fullPage: true });
});

test('关于页异步加载并可打开 Radix 对话框', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: '关于' }).click();
  await expect(page.getByRole('heading', { name: '关于 Tide Next' })).toBeVisible();
  await page.getByRole('button', { name: '关于本 PoC' }).click();
  await expect(page.getByRole('dialog')).toContainText('隔离 PoC 边界');
  await page.screenshot({ path: 'test-results/tide-next-about-dialog.png', fullPage: true });
  await page.getByRole('button', { name: '关闭' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
});
