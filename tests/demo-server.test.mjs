// 演示服务器端到端测试：用合成数据覆盖 /auth、/me、详情、安装、复制、分享
// 以及 member / nonmember / expired / error 四种状态。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoServer } from '../demo/server.mjs';

let server;
let base;

test.before(async () => {
  server = createDemoServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

function cookieFor(mode) {
  return { cookie: `kf_demo_mode=${mode}` };
}

test('静态页面注入演示开关并禁用外部源站兜底', async () => {
  const res = await fetch(base + '/', { redirect: 'manual' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /window\.__KOLAFLOW_REMOTE_FALLBACK__ = false/);
  assert.doesNotMatch(html, /admin-console\.js/);
  assert.match(html, /<script src="app\.js\?v=[0-9a-f]{12}" defer><\/script>/);

  const css = await fetch(base + '/tokens.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);

  const traversal = await fetch(base + '/%2e%2e/package.json');
  assert.ok([403, 404].includes(traversal.status), '路径穿越必须被拒绝');
});

test('演示模式查询参数写入 cookie 并重定向', async () => {
  const res = await fetch(base + '/?demo=nonmember', { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
  assert.match(res.headers.get('set-cookie') || '', /kf_demo_mode=nonmember/);

  const me = await fetch(base + '/me', { headers: cookieFor('nonmember') });
  assert.equal(me.status, 200);
  const body = await me.json();
  assert.equal(body.whitelisted, false);
  assert.deepEqual(body.member, { group: false, channel: false, bot: false });
});

test('/me：会员、非会员、过期与错误状态', async () => {
  const memberRes = await fetch(base + '/me');
  assert.equal(memberRes.status, 200);
  const member = await memberRes.json();
  assert.equal(member.uid, '10001');
  assert.equal(member.role, 'user');
  assert.equal(member.whitelisted, true);
  assert.deepEqual(member.member, { group: true, channel: true, bot: true });

  const nonmember = await (await fetch(base + '/me?refresh=1', { headers: cookieFor('nonmember') })).json();
  assert.equal(nonmember.uid, '10002');
  assert.equal(nonmember.whitelisted, false);

  const expired = await fetch(base + '/me', { headers: cookieFor('expired') });
  assert.equal(expired.status, 401);
  assert.deepEqual(await expired.json(), { error: 'session_expired' });

  const error = await fetch(base + '/me', { headers: cookieFor('error') });
  assert.equal(error.status, 500);
  assert.deepEqual(await error.json(), { error: 'demo_error' });
});

test('/auth：校验 initData 并覆盖过期与错误状态', async () => {
  const post = (body, mode) => fetch(base + '/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(mode ? cookieFor(mode) : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

  const ok = await post({ initData: 'demo-init-data' });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, uid: '10001' });

  assert.equal((await post('{bad json')).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ initData: '' })).status, 400);
  assert.equal((await post({ initData: 'x' }, 'expired')).status, 401);
  assert.equal((await post({ initData: 'x' }, 'error')).status, 500);
});

test('/detail：会员取配置，非会员仅摘要，复制链接仅会员可签发', async () => {
  const name = encodeURIComponent('示例去广告');

  const memberView = await fetch(`${base}/detail/${name}?purpose=view`);
  assert.equal(memberView.status, 200);
  const view = await memberView.json();
  assert.equal(view.name, '示例去广告');
  assert.match(view.config, /#!name=示例去广告/);
  assert.ok(view.stats.ruleCount >= 1);
  assert.ok(view.history.length >= 1);

  const nonmemberView = await fetch(`${base}/detail/${name}?purpose=view`, { headers: cookieFor('nonmember') });
  assert.equal(nonmemberView.status, 200);
  const summary = await nonmemberView.json();
  assert.equal(summary.config, undefined, '非会员不应拿到配置');
  assert.equal(summary.name, '示例去广告');

  const link = await fetch(`${base}/detail/${name}?purpose=link`);
  assert.equal(link.status, 200);
  const linked = await link.json();
  assert.match(linked.shareURL, /^\/content\/demo-adblock\?demo=1$/);

  const nonmemberLink = await fetch(`${base}/detail/${name}?purpose=link`, { headers: cookieFor('nonmember') });
  assert.equal(nonmemberLink.status, 403);
  assert.deepEqual(await nonmemberLink.json(), { error: 'membership_required' });

  const missing = await fetch(`${base}/detail/${encodeURIComponent('不存在的模块')}`);
  assert.equal(missing.status, 404);

  const expired = await fetch(`${base}/detail/${name}`, { headers: cookieFor('expired') });
  assert.equal(expired.status, 401);
  const error = await fetch(`${base}/detail/${name}`, { headers: cookieFor('error') });
  assert.equal(error.status, 500);
});

test('/install 与 /content：会员可安装与读取复制链接，非会员 403', async () => {
  const name = encodeURIComponent('示例去广告');
  const install = await fetch(`${base}/install/${name}?initData=demo`);
  assert.equal(install.status, 200);
  const html = await install.text();
  assert.match(html, /surge:\/\/\/install-module\?name=/);
  assert.match(html, /示例去广告/);

  const denied = await fetch(`${base}/install/${name}`, { headers: cookieFor('nonmember') });
  assert.equal(denied.status, 403);
  const missing = await fetch(`${base}/install/${encodeURIComponent('不存在')}`);
  assert.equal(missing.status, 404);
  const expired = await fetch(`${base}/install/${name}`, { headers: cookieFor('expired') });
  assert.equal(expired.status, 401);

  const content = await fetch(`${base}/content/demo-adblock?demo=1`);
  assert.equal(content.status, 200);
  assert.match(await content.text(), /#!name=示例去广告/);
  const contentDenied = await fetch(`${base}/content/demo-adblock`, { headers: cookieFor('nonmember') });
  assert.equal(contentDenied.status, 403);
});

test('/ext-config 与 /ext-copy：仅接受可信外部 rawUrl', async () => {
  const raw = 'https://son.zhiaon.top/m/demo-adblock-alt.sgmodule';
  const cfg = await fetch(`${base}/ext-config?raw=${encodeURIComponent(raw)}`);
  assert.equal(cfg.status, 200);
  assert.match(await cfg.text(), /#!name=演示社区模块/);

  const copy = await fetch(`${base}/ext-copy?raw=${encodeURIComponent(raw)}`);
  assert.equal(copy.status, 200);
  assert.deepEqual(await copy.json(), { url: 'https://example.invalid/ext/demo-adblock-alt.sgmodule' });

  for (const bad of [
    'http://son.zhiaon.top/m/x.sgmodule',
    'https://evil.example/m/x.sgmodule',
    'https://son.zhiaon.top/m/x.sgmodule?x=1',
    'https://son.zhiaon.top/m/../x.sgmodule',
  ]) {
    assert.equal((await fetch(`${base}/ext-config?raw=${encodeURIComponent(bad)}`)).status, 400, bad);
    assert.equal((await fetch(`${base}/ext-copy?raw=${encodeURIComponent(bad)}`)).status, 400, bad);
  }
  assert.equal((await fetch(`${base}/ext-config?raw=${encodeURIComponent(raw)}`, { headers: cookieFor('expired') })).status, 401);
});

test('/share-message 与 /share-surge：校验参数并返回可过期凭据', async () => {
  const share = await fetch(`${base}/share-message/${encodeURIComponent('示例去广告')}?slug=demo-adblock`);
  assert.equal(share.status, 200);
  const shareBody = await share.json();
  assert.equal(shareBody.id, 'demo-share-demo-adblock');
  assert.ok(shareBody.expirationDate > Math.floor(Date.now() / 1000));

  const nonmemberShare = await fetch(`${base}/share-message/${encodeURIComponent('示例去广告')}?slug=demo-adblock`, { headers: cookieFor('nonmember') });
  assert.equal(nonmemberShare.status, 200, '非会员也可分享已浏览的模块概览卡');
  assert.equal((await fetch(`${base}/share-message/${encodeURIComponent('示例去广告')}?slug=wrong`)).status, 404);
  assert.equal((await fetch(`${base}/share-message/${encodeURIComponent('示例去广告')}?slug=demo-adblock`, { headers: cookieFor('expired') })).status, 401);

  const stable = await fetch(`${base}/share-surge?kind=stable&platform=mac&version=6.13.0`);
  assert.equal(stable.status, 200);
  assert.equal((await stable.json()).id, 'demo-surge-stable-mac-6.13.0');

  const beta = await fetch(`${base}/share-surge?kind=beta&date=2026-12-10`);
  assert.equal(beta.status, 200);
  assert.equal((await beta.json()).id, 'demo-surge-beta-2026-12-10');

  assert.equal((await fetch(`${base}/share-surge?kind=stable&platform=mac`)).status, 400);
  assert.equal((await fetch(`${base}/share-surge?kind=beta&date=bad`)).status, 400);
  assert.equal((await fetch(`${base}/share-surge?kind=other`)).status, 400);
  assert.equal((await fetch(`${base}/share-surge?kind=stable&platform=mac&version=6.13.0`, { headers: cookieFor('error') })).status, 500);
});

test('未知 API 路径返回 JSON 404', async () => {
  const res = await fetch(base + '/me/unknown');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /application\/json/);
});

test('演示目录按来源读取，按 ID 复制与预览，失效会话被拒绝', async () => {
  const index = await (await fetch(base + '/catalog/index')).json();
  const page = await (await fetch(base + '/catalog/sources/demo')).json();
  assert.equal(page.rows.length, index.shards[0].count);
  const id = page.rows[0][page.fields.indexOf('id')];
  assert.equal(index.legacyAliases['zhiaon:demo-adblock-alt'], id);
  const copy = await (await fetch(base + '/ext-copy?id=' + encodeURIComponent(id))).json();
  assert.equal(new URL(copy.url).hostname, 'raw.githubusercontent.com');
  assert.equal((await fetch(base + '/ext-config?id=' + encodeURIComponent(id))).status, 200);
  assert.equal((await fetch(base + '/ext-copy?id=demo:missing')).status, 404);
  assert.equal((await fetch(base + '/catalog/index', { headers: cookieFor('expired') })).status, 401);
});
