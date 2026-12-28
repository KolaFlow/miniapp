import test from 'node:test';
import assert from 'node:assert/strict';
import { runMiniApp, tick } from './helpers/miniapp-harness.mjs';

const BOT = 'https://t.me/test_kolaflow_bot';
const RAW_EXT = 'https://raw.githubusercontent.com/example/modules/main/ext-share.sgmodule';
const CONFIG_OK = '#!name=外部分享测试\n#!author=tester\n[Rule]\nDOMAIN,share.example,REJECT\n';

const OWN_MODULE = {
  id: 'kolaflow:demo-share',
  source: 'kolaflow',
  releaseChannel: 'stable',
  status: 'active',
  name: '自研分享测试',
  slug: 'demo-share',
  version: 'v1.0.0',
  category: '去广告',
  mitm: '不需要',
  script: null,
  install: null,
  desc: '测试自研分享小程序链接',
  updated: '2026-12-01',
  author: 'KolaFlow',
  tag: '测试',
  icon: '',
  openUrl: '',
  iconId: 'i-box',
  externalVersions: [],
  abilities: ['Rule'],
  rawUrl: 'https://raw.githubusercontent.com/example/own/main/demo-share.sgmodule',
};

const EXT_ITEM = {
  id: 'fixture:ext-share',
  sourceId: 'fixture',
  sourceModuleId: 'ext-share',
  sourceType: 'third_party',
  sourceName: 'fixture',
  name: '外部分享测试',
  description: '合成外部分享测试模块',
  author: 'tester',
  maintainer: 'fixture',
  categoryId: 'adblock',
  rawCategory: '',
  tags: [],
  sourceUrl: 'https://github.com/example/modules',
  canonicalUrl: 'https://github.com/example/modules/blob/main/ext-share.sgmodule',
  rawUrl: RAW_EXT,
  avatarOwner: 'example',
  version: '1.0.0',
  updatedAt: '2026-12-22T00:00:00Z',
  fetchedAt: '2026-12-22T00:00:00Z',
  platforms: ['Surge iOS'],
  requirements: [],
  capabilities: [],
  riskFlags: [],
  status: 'active',
  reviewStatus: 'approved',
};

const flush = async () => { await tick(); await tick(); await tick(); };

function setup(options = {}) {
  const clipboard = [];
  const copyCalls = [];
  const linkRequests = [];
  const app = runMiniApp({
    inTelegram: options.inTelegram ?? true,
    modules: [OWN_MODULE],
    links: { bot: BOT },
    me: options.me,
    meStatus: options.meStatus,
    fetchApi(target) {
      const request = new URL(target, 'https://miniapp.invalid');
      if (request.pathname === '/catalog/index') {
        return { ok: true, status: 200, json: async () => ({ schemaVersion: 1, shards: [{ sourceId: 'fixture', count: 1 }], legacyAliases: {} }) };
      }
      if (request.pathname === '/catalog/sources/fixture') {
        const fields = Object.keys(EXT_ITEM);
        return { ok: true, status: 200, json: async () => ({ v: 1, sourceId: 'fixture', fields, rows: [fields.map((f) => EXT_ITEM[f] ?? '')] }) };
      }
      if (request.pathname === '/ext-config') {
        return { ok: true, status: 200, text: async () => CONFIG_OK };
      }
      if (request.pathname === '/ext-copy') {
        copyCalls.push(request.searchParams.get('id'));
        return { ok: true, status: 200, json: async () => ({ url: RAW_EXT }) };
      }
      if (request.pathname.startsWith('/detail/')) {
        if (request.searchParams.get('purpose') === 'link') linkRequests.push(request.pathname);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            name: OWN_MODULE.name,
            version: 'v1.0.0',
            config: '[Rule]\nDOMAIN,own.example,REJECT\n',
            history: [{ version: 'v1.0.0', date: '2026-12-01' }],
          }),
        };
      }
      return undefined;
    },
    clipboard: { writeText: async (text) => { clipboard.push(text); } },
  });
  return { app, clipboard, copyCalls, linkRequests };
}

test('自研详情：「分享小程序」复制 TG 深链，与底部 Surge 安装链接入口区分', async () => {
  const { app, clipboard, linkRequests } = setup();
  await flush();
  app.host.openSelf(OWN_MODULE.id);
  await flush();

  const modalBody = app.byId['modal-body'];
  const shareBtn = modalBody.querySelector('[data-share-miniapp]');
  assert.ok(shareBtn, '自研详情应提供分享小程序按钮');
  assert.equal(shareBtn.disabled, false);
  assert.equal(shareBtn.getAttribute('aria-label'), '分享小程序模块页');

  const surgeCopyBtn = modalBody.querySelector('[data-copy]');
  assert.equal(surgeCopyBtn.getAttribute('aria-label'), '复制 Surge 安装链接');

  app.click(shareBtn);
  await flush();
  assert.deepEqual(clipboard, [`${BOT}?startapp=demo-share`]);
  assert.deepEqual(linkRequests, [], '分享小程序页不应请求安装直链');
  assert.ok(!clipboard[0].includes(OWN_MODULE.rawUrl), '分享小程序链接不得泄露安装配置地址');
});

test('自研详情：非会员也可分享小程序页，但复制 Surge 安装链接仍受会员门槛限制', async () => {
  const nonMember = { uid: '10002', role: 'user', whitelisted: false, member: { group: false, channel: false, bot: true } };
  const { app, clipboard, linkRequests } = setup({ me: nonMember });
  await flush();
  app.host.openSelf(OWN_MODULE.id);
  await flush();

  const modalBody = app.byId['modal-body'];
  const shareBtn = modalBody.querySelector('[data-share-miniapp]');
  assert.ok(shareBtn && !shareBtn.disabled, '非会员也能分享小程序入口页');
  app.click(shareBtn);
  await flush();
  assert.deepEqual(clipboard, [`${BOT}?startapp=demo-share`]);
  assert.deepEqual(linkRequests, []);
  const copyBtns = modalBody.querySelectorAll('[data-copy]');
  for (const btn of copyBtns) assert.equal(btn.disabled, true, '非会员复制 Surge 安装链接仍禁用');
});

test('外部详情：复制小程序链接走 ext_ 深链，不触发 Surge 安装链接复制流程', async () => {
  const { app, clipboard, copyCalls } = setup();
  await flush();
  await app.host.ensureExternal();
  await flush();

  const extList = app.byId['ext-list'];
  const cardBtn = extList.querySelectorAll('[data-ext-detail-id]')[0];
  assert.ok(cardBtn, '应渲染外部模块详情入口');
  app.click(cardBtn);
  await flush();

  const detail = app.byId['ext-detail'];
  const shareBtn = detail.querySelector('[data-ext-share-miniapp]');
  assert.ok(shareBtn, '外部详情应提供复制小程序链接按钮');
  const surgeCopyBtn = detail.querySelector('[data-ext-detail-copy]');
  assert.equal(surgeCopyBtn.getAttribute('aria-label'), '复制 Surge 安装链接');

  app.click(shareBtn);
  await flush();
  assert.equal(clipboard.length, 1);
  assert.match(clipboard[0], new RegExp('^' + BOT.replace(/\./g, '\\.') + '\\?startapp=ext_[A-Za-z0-9_-]+$'));
  assert.ok(clipboard[0].length <= BOT.length + '?startapp='.length + 64);
  assert.deepEqual(copyCalls, [], '分享小程序链接不应请求 /ext-copy 安装直链');
});
