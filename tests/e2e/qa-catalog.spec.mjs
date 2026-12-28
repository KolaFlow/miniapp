import { expect, test } from '@playwright/test';
import { makeItem, pinnedCatalog } from '../helpers/active-catalog.mjs';

test('QA 窗口凭短期会话读取目录，旧深链与收藏均保留迁移提示', async ({ page, baseURL }) => {
  test.skip(Boolean(process.env.QA1_BASE_URL), '仅本地拦截合成 QA 接口');
  const api = 'https://kolaflow-miniapp-staging.example.workers.dev';
  const origin = new URL(baseURL).origin;
  const token = 'de'.repeat(32);
  const uid = 'qa:ci_member';
  const old = 'mirror:old';
  const target = 'source:original';
  const canonical = makeItem(target, '规范条目');
  const catalog = pinnedCatalog([makeItem(old, '旧镜像'), canonical], { [old]: target });
  const errors = [];
  const calls = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const auth = req.headers().authorization;
    if (req.url().includes(token) || url.pathname.includes('install')) errors.push('非预期请求');
    if (url.origin !== api) {
      if (auth) errors.push('凭据离开 QA 服务');
      return url.origin === origin ? route.continue() : route.abort('blockedbyclient');
    }
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/qa/exchange') return route.fulfill({ headers, json: { token } });
    if (auth !== 'Bearer ' + token || req.headers().cookie) errors.push('鉴权异常 ' + url.pathname);
    calls.push([url.pathname, url.searchParams.get('id')]);
    const mock = {
      '/me': { uid, whitelisted: true, role: 'user', qa: true },
      '/qa/bootstrap': { environment: 'staging', authMode: 'qa-bearer', principal: { uid } },
      '/catalog/health': {},
      '/ext-copy': { url: canonical.rawUrl },
      '/qa/revoke': { ok: true },
    };
    if (Object.hasOwn(mock, url.pathname)) return route.fulfill({ headers, json: mock[url.pathname] });
    const response = catalog.fetchApi(url);
    if (!response) return route.fulfill({ status: 404, headers });
    return route.fulfill({ headers, body: await response.text(), contentType: response.headers.get('content-type') });
  });
  const start = 'ext_' + Buffer.from(old).toString('base64url');
  await page.goto(baseURL + '/qa/?tgWebAppStartParam=' + start);
  const connected = await page.evaluate(async ({ api, uid, old }) => {
    localStorage.setItem('kola-shelf-v1:' + uid, JSON.stringify({ v: 1, externalFavs: [{ id: old, at: 1 }] }));
    return (await window.__KOLAFLOW_QA_CONNECT__(api, 'synthetic-ticket')).ok;
  }, { api, uid, old });
  expect(connected).toBe(true);
  const app = page.frameLocator('#qa-app');
  const detail = app.locator('#ext-detail');
  const notice = detail.locator('.ext-migrated-note');
  await expect(notice).toContainText(old);
  await expect(notice).toContainText(target);
  await expect(notice).toContainText('建议重新导入');
  const copyBtn = detail.locator('[data-ext-detail-copy]');
  await copyBtn.click();
  await expect.poll(() => calls.filter(([path]) => path === '/ext-copy')).toEqual([['/ext-copy', target]]);
  await expect(copyBtn).toHaveClass(/is-ready/);
  await expect(copyBtn.locator('.sheet-cta-copy-text')).toHaveText('再点复制');
  const readyToast = app.locator('#toast.toast-strong');
  await expect(readyToast).toBeVisible();
  await expect(readyToast).toContainText('链接已就绪，请再点一次复制');
  await detail.locator('#ext-detail-close').click();
  await app.locator('#who').click();
  await app.locator('#qoder-drawer [data-drawer-entry="favs"]').click();
  const favorites = app.locator('#explore-results [data-explore-ext]');
  await expect(favorites).toHaveCount(1);
  await expect(favorites).toContainText('规范条目');
  await favorites.click();
  await expect(notice).toContainText(old);
  await expect.poll(() => calls.filter(([path]) => path === '/ext-config').map(([, id]) => id)).toEqual([target, target]);
  const storage = await page.evaluate(() => ({ ...localStorage, ...sessionStorage }));
  expect(JSON.stringify(storage)).not.toContain(token);
  expect(JSON.parse(storage['kola-shelf-v1:' + uid]).externalFavs[0].id).toBe(old);
  await page.locator('#qa-revoke').click();
  await expect(page.locator('#qa-app')).toHaveAttribute('src', 'about:blank');
  expect(calls).toContainEqual(['/qa/revoke', null]);
  expect(errors).toEqual([]);
});
