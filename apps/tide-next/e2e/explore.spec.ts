import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, recordRepro, test } from './fixtures';

const DIST = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/';
const sampleIndex = {
  schemaVersion: 1,
  snapshotVersion: 'snap-e2e',
  generatedAt: '2026-12-31T00:00:00Z',
  taxonomyVersion: 'v1',
  taxonomySha256: 'a'.repeat(64),
  categories: [],
  sourceTypes: [],
  shards: [],
  summary: {
    totalModules: 1715,
    totalSources: 88,
    unmappedCount: 0,
    excludedByReview: 0,
    fallbackSources: [],
  },
};

async function mockRawIndex(page: Page, available: boolean) {
  const indexBytes = Buffer.from(JSON.stringify(sampleIndex));
  const manifestBytes = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      snapshotVersion: 'snap-e2e',
      files: {
        'catalog-index.json': {
          sha256: createHash('sha256').update(indexBytes).digest('hex'),
          bytes: indexBytes.byteLength,
        },
      },
    }),
  );
  const pointer = {
    schemaVersion: 1,
    snapshotVersion: 'snap-e2e',
    producerManifestBytes: manifestBytes.byteLength,
    producerManifestSha256: createHash('sha256').update(manifestBytes).digest('hex'),
  };
  await page.route('https://raw.githubusercontent.com/KolaFlow/**', async (route) => {
    const url = route.request().url();
    if (!available) {
      await route.fulfill({ status: 503, body: 'unavailable' });
      return;
    }
    if (url === `${DIST}public-release.json`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(pointer),
      });
    } else if (url === `${DIST}producer-manifest.json`) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: manifestBytes });
    } else if (url === `${DIST}catalog-index.json`) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: indexBytes });
    } else {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
}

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

  test('公开目录 Raw 不可用时优雅降级', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 拦截公开目录 Raw 请求返回 503 2. 打开 /explore 3. 断言降级文案 4. 断言筛选仍可用',
    );
    await mockRawIndex(page, false);
    await page.goto('/explore');
    await expect(page.getByText(/目录数据暂不可用/)).toBeVisible();
    await page.getByRole('link', { name: '新增' }).click();
    await expect(page.getByRole('link', { name: '新增' })).toHaveAttribute('aria-current', 'page');
  });

  test('公开目录 Raw 校验通过后渲染真实索引计数', async ({ page }, testInfo) => {
    recordRepro(
      testInfo,
      '1. 拦截公开目录 Raw 返回 manifest 固定的索引 2. 打开 /explore 3. 断言模块总数与快照版本',
    );
    await mockRawIndex(page, true);
    await page.goto('/explore');
    await expect(page.getByText('模块总数：1715')).toBeVisible();
    await expect(page.getByText('快照版本：snap-e2e')).toBeVisible();
  });
});
