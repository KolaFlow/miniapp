import { expect, test } from '@playwright/test';
import { makeItem, pinnedCatalog } from '../helpers/active-catalog.mjs';

test('固定版本目录里旧深链与收藏只打开规范条目，撤销后立即关闭旧详情', async ({ page, baseURL }) => {
  test.skip(Boolean(process.env.QA1_BASE_URL), '仅在本地演示环境注入合成目录');
  const old = 'mirror:old-module';
  const target = 'source:original';
  const rows = [makeItem(old, '镜像模块'), makeItem(target, '原作者模块')];
  let active = pinnedCatalog(rows, { [old]: target });
  const configs = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 359, height: 780 });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort('blockedbyclient');
    if (url.pathname === '/ext-config') configs.push(url.searchParams.get('id'));
    if (url.pathname === '/catalog/health') return route.fulfill({ json: {} });
    const response = active.fetchApi(url);
    if (!response) return route.continue();
    return route.fulfill({ body: await response.text(), contentType: response.headers.get('content-type') });
  });
  await page.addInitScript(id => {
    localStorage.setItem('kola-shelf-v1:10001', JSON.stringify({ v: 1, externalFavs: [{ id, at: 1 }] }));
  }, old);
  const param = 'ext_' + Buffer.from(old).toString('base64url');
  await page.goto(baseURL + '/?tgWebAppStartParam=' + param);
  const detail = page.locator('#ext-detail');
  await expect(detail.locator('.ext-migrated-note')).toContainText(old);
  await expect(detail.locator('.ext-migrated-note')).toContainText(target);
  await expect.poll(() => configs.slice()).toEqual([target]);
  await detail.locator('#ext-detail-close').click();

  await page.click('#who');
  await expect(page.locator('#qoder-drawer [data-drawer-entry="favs"] .qoder-item-meta')).toHaveText('1');
  await page.click('#qoder-drawer [data-drawer-entry="favs"]');
  const favorites = page.locator('#explore-results [data-explore-ext]');
  await expect(favorites).toHaveCount(1);
  await expect(favorites).toContainText('原作者模块');
  await favorites.click();
  await expect(detail.locator('.ext-migrated-note')).toContainText(old);
  await expect.poll(() => configs.slice()).toEqual([target, target]);

  // 即使新一代仍有旧分片，墓碑优先。书架不能回落到镜像。
  active = pinnedCatalog(rows, {}, [old], {}, 12);
  await page.evaluate(() => window.KolaCatalogProbe.run());
  await expect(detail).not.toBeVisible();
  await expect(favorites).toHaveCount(0);
  await expect(page.locator('#explore-results')).toContainText('旧记录暂未匹配到可靠来源');
  expect(await page.evaluate(id => window.__tideHost.externalById(id), old)).toBeNull();
  expect(errors).toEqual([]);
});
