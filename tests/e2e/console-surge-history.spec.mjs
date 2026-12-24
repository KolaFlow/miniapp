import { expect, test } from '@playwright/test';

async function blockExternal(page, baseURL) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseURL) || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
      return route.continue();
    }
    return route.abort('blockedbyclient');
  });
}

test.describe('P2-B1 用户控制台 Surge 同源与返回栈', () => {
  test('更新页进入控制台 Surge 同源、SPA 返回与前进后退一致', async ({ page, baseURL }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    await blockExternal(page, baseURL);

    await page.goto(baseURL + '/');
    await expect(page.locator('#dock [data-view="surge"]')).toBeVisible();

    await page.click('#dock [data-view="surge"]');
    await page.click('[data-cu-tab="surge"]');
    await expect(page.locator('#surge-body .surge-plat').first()).toBeVisible();
    const expectedSurge = await page.evaluate(() => {
      return [...document.querySelectorAll('#surge-body .surge-plat')].map((el) => {
        const name = el.querySelector('.surge-plat-name')?.textContent?.trim() || 'Surge';
        const ver = el.querySelector('.surge-ver-no')?.textContent?.trim().replace(/^v+/i, '') || '—';
        return `${name} ${ver}`;
      }).join(' / ');
    });

    await page.goto(baseURL + '/');
    await page.evaluate(() => { window.__p2b1SpaMarker = 'alive'; });
    await page.click('#dock [data-view="me"]');
    await expect(page.locator('#user-console-entry')).toBeVisible();
    await page.click('#user-console-entry');

    await expect(page.locator('#cl-root')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('view')).toBe('console');
    const surgeRow = page.locator('#cl-root .cl-row').filter({ hasText: 'Surge 最新版' });
    await expect(surgeRow.locator('span').nth(1)).toHaveText(expectedSurge);

    const moduleRow = page.locator('#cl-root .cl-row').filter({ hasText: '模块' });
    await expect(moduleRow.locator('span').nth(1)).toContainText('个自管模块');

    await page.click('#cl-back');
    await expect(page.locator('#cl-root')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('view')).toBeNull();
    await expect(page.locator('#dock')).toBeVisible();
    await expect(page.locator('#user-console-entry')).toBeVisible();
    expect(await page.evaluate(() => window.__p2b1SpaMarker)).toBe('alive');

    await page.goForward();
    await expect(page.locator('#cl-root')).toBeVisible();
    expect(new URL(page.url()).searchParams.get('view')).toBe('console');

    await page.goBack();
    await expect(page.locator('#cl-root')).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get('view')).toBeNull();
    await expect(page.locator('#dock')).toBeVisible();
    await expect(page.locator('#user-console-entry')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('深链 ?view=console 无历史状态时关闭回主视图', async ({ page, baseURL }) => {
    await blockExternal(page, baseURL);
    await page.goto(baseURL + '/?view=console');
    await expect(page.locator('#cl-root')).toBeVisible();
    const surgeRow = page.locator('#cl-root .cl-row').filter({ hasText: 'Surge 最新版' });
    await expect(surgeRow.locator('span').nth(1)).toContainText('Surge Mac');

    await page.click('#cl-back');
    await expect(page.locator('#cl-root')).toHaveCount(0);
    await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBeNull();
    await expect(page.locator('#dock')).toBeVisible();
  });

  test('会话 401 过期时不挂载控制台', async ({ page, baseURL }) => {
    await blockExternal(page, baseURL);
    await page.goto(baseURL + '/?demo=expired');
    await page.goto(baseURL + '/?view=console');
    await page.waitForTimeout(3600);
    await expect(page.locator('#cl-root')).toHaveCount(0);
  });
});
