import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { runMiniApp, tick } from './helpers/miniapp-harness.mjs';

const BOT = 'https://t.me/Example_bot';

function readBuiltLinks() {
  const appMeta = JSON.parse(fs.readFileSync(new URL('../miniapp/app-meta.json', import.meta.url), 'utf8'));
  const legacy = fs.readFileSync(new URL('../miniapp/modules-data.js', import.meta.url), 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(legacy, sandbox, { filename: 'modules-data.js' });
  return { appMeta, jsLinks: sandbox.window.LINKS };
}

test('links.bot 契约：app-meta 与 window.LINKS 一致，缺省与合法 URL 语义明确', () => {
  const { appMeta, jsLinks } = readBuiltLinks();
  assert.deepEqual(Object.keys(appMeta.links).sort(), ['group', 'channel', 'group_id', 'channel_id', 'bot'].filter((key) => key in appMeta.links).sort());
  for (const key of ['group', 'channel', 'group_id', 'channel_id']) {
    assert.equal(jsLinks[key] ?? '', appMeta.links[key] ?? '');
  }
  if (appMeta.links.bot) {
    assert.match(appMeta.links.bot, /^https:\/\/t\.me\/[A-Za-z][A-Za-z0-9_]{1,28}[Bb][Oo][Tt]$/);
    assert.equal(jsLinks.bot, appMeta.links.bot);
  } else {
    assert.ok(jsLinks.bot === null || jsLinks.bot === undefined, '缺省 bot 在 window.LINKS 中为 null');
  }
  const schema = JSON.parse(fs.readFileSync(new URL('../contracts/miniapp.schema.json', import.meta.url), 'utf8'));
  assert.ok(schema.properties.links.properties.bot.pattern, 'miniapp.schema.json 应约束 links.bot');
});

test('links.bot 交互：普通跳转直接打开，startapp 深链追加 ?startapp=，缺省时隐藏入口', async () => {
  {
    const app = runMiniApp({ inTelegram: false, links: { group: '', channel: '', bot: BOT }, modules: [] });
    await tick();
    const profile = app.byId.profile;
    profile.innerHTML = '<button data-open="bot" type="button">打开</button><button data-join="bot" type="button">加入</button>';
    app.click(profile.querySelector('[data-open="bot"]'));
    app.click(profile.querySelector('[data-join="bot"]'));
    assert.deepEqual(app.openCalls, [BOT, BOT], '普通跳转应使用 links.bot 原文');
    app.click(app.byId['session-close']);
    assert.equal(app.location.href, BOT + '?startapp=', 'startapp 深链应在 bot 链接后追加 ?startapp=');
  }
  {
    const app = runMiniApp({ inTelegram: false, links: { group: '', channel: '' }, modules: [] });
    await tick();
    const profile = app.byId.profile;
    profile.innerHTML = '<button data-open="bot" type="button">打开</button>';
    app.click(profile.querySelector('[data-open="bot"]'));
    assert.deepEqual(app.openCalls, [], '缺省 bot 时普通跳转不发起');
    const before = app.location.href;
    app.click(app.byId['session-close']);
    assert.equal(app.location.href, before, '缺省 bot 时 startapp 不跳转');
  }
});

test('Profile 扩展位：注册、挂载、离开卸载与重复渲染不重复挂载', async () => {
  const app = runMiniApp({ modules: [] });
  await tick();
  const profile = app.global.KolaFlowProfile;
  assert.ok(profile && typeof profile.register === 'function');
  assert.throws(() => profile.register({ id: '', mount() {}, unmount() {} }), /requires id/);
  assert.throws(() => profile.register({ id: 'x', mount() {} }), /requires id/);

  let mounts = 0;
  let unmounts = 0;
  const roles = [];
  const unregister = profile.register({
    id: 'demo-slot-extension',
    mount(ctx) {
      mounts += 1;
      roles.push(ctx.role);
      ctx.slot.setAttribute('data-demo-mounted', String(mounts));
      ctx.slot.innerHTML = '<span data-demo-extension>入口</span>';
    },
    unmount() { unmounts += 1; },
  });
  assert.deepEqual(profile.list(), ['demo-slot-extension']);
  assert.throws(() => profile.register({ id: 'demo-slot-extension', mount() {}, unmount() {} }), /duplicate/);

  app.host.switchView('me', true);
  const slot = app.byId['profile-extension-slot'];
  assert.equal(mounts, 1);
  assert.equal(unmounts, 0);
  assert.equal(roles.at(-1), 'user');
  assert.equal((slot.innerHTML.match(/data-demo-extension/g) || []).length, 1);

  // 重复渲染同一视图：先卸载旧挂载再重新挂载，slot 内只保留一份入口。
  app.host.switchView('me', true);
  assert.equal(mounts, 2);
  assert.equal(unmounts, 1);
  assert.equal((slot.innerHTML.match(/data-demo-extension/g) || []).length, 1);
  assert.equal(slot.getAttribute('data-demo-mounted'), '2');

  // 离开「我的」触发卸载。
  app.host.switchView('home', true);
  assert.equal(unmounts, 2);

  // 再次进入恢复挂载，注销后不再挂载。
  app.host.switchView('me', true);
  assert.equal(mounts, 3);
  unregister();
  assert.equal(unmounts, 3);
  assert.deepEqual(profile.list(), []);
  app.host.switchView('me', true);
  assert.equal(mounts, 3, '注销后的扩展不得再次挂载');
});

test('Profile 扩展位：身份降权重绘会卸载旧挂载并以新角色重新挂载', async () => {
  const responses = [
    { uid: '10001', role: 'admin', whitelisted: true, member: { group: true, channel: true, bot: true } },
    { uid: '10001', role: 'user', whitelisted: true, member: { group: true, channel: true, bot: true } },
  ];
  const app = runMiniApp({
    modules: [],
    fetchApi: (target) => {
      const path = new URL(target, 'https://miniapp.invalid').pathname;
      if (path !== '/me') return undefined;
      const me = responses.length > 1 ? responses.shift() : responses[0];
      return { ok: true, status: 200, json: async () => me };
    },
  });
  await tick();
  await tick();
  const seen = [];
  app.global.KolaFlowProfile.register({
    id: 'role-sensitive-extension',
    mount(ctx) { seen.push(['mount', ctx.role]); },
    unmount(ctx) { seen.push(['unmount', ctx.role]); },
  });
  app.host.switchView('me', true);
  assert.deepEqual(seen.at(-1), ['mount', 'admin']);
  // 模拟权限刷新返回降权后的普通用户。
  const modalBody = app.byId['modal-body'];
  modalBody.innerHTML = '<button id="perm-refresh" type="button">刷新</button>';
  app.click(modalBody.querySelector('#perm-refresh'));
  await tick();
  await tick();
  await tick();
  assert.deepEqual(seen[0], ['mount', 'admin']);
  assert.ok(seen.some(([kind, role]) => kind === 'unmount' && role === 'admin'), '降权后必须先卸载管理员挂载');
  assert.deepEqual(seen.at(-1), ['mount', 'user'], '最终应以普通用户角色挂载');
  const mountCount = seen.filter(([kind]) => kind === 'mount').length;
  const unmountCount = seen.filter(([kind]) => kind === 'unmount').length;
  assert.equal(mountCount - unmountCount, 1, '任意时刻最多保留一个挂载');
});
