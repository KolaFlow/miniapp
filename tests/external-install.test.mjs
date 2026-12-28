import test from 'node:test';
import assert from 'node:assert/strict';
import { runMiniApp, tick } from './helpers/miniapp-harness.mjs';

const RAW_A = 'https://raw.githubusercontent.com/example/modules/main/ext-verify.sgmodule';
const RAW_B = 'https://raw.githubusercontent.com/example/modules/main/ext-second.sgmodule';
const CONFIG_OK = '#!name=验证模块\n#!desc=合成测试模块\n#!author=测试作者\n#!version=1.0.0\n[Rule]\nDOMAIN,example.com,REJECT\n';
const CONFIG_SECOND = '#!name=第二个模块\n[Rule]\nDOMAIN,second.example,REJECT\n';

function catalogItem(id, name, rawUrl) {
  return {
    id,
    sourceId: 'fixture',
    sourceModuleId: id.split(':')[1],
    sourceType: 'third_party',
    sourceName: 'fixture',
    name,
    description: '合成外部模块',
    author: '测试作者',
    maintainer: 'fixture',
    categoryId: 'adblock',
    rawCategory: '',
    tags: [],
    sourceUrl: 'https://github.com/example/modules',
    canonicalUrl: rawUrl.replace('raw.githubusercontent.com', 'github.com').replace('/main/', '/blob/main/'),
    rawUrl,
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
}

const ITEM_A = catalogItem('fixture:ext-verify', '验证模块', RAW_A);
const ITEM_B = catalogItem('fixture:ext-second', '第二个模块', RAW_B);

function setup(options = {}) {
  const items = options.items ?? [ITEM_A, ITEM_B];
  const pending = [];
  const configCalls = [];
  const copyCalls = [];
  const clipboard = [];
  const app = runMiniApp({
    inTelegram: options.inTelegram ?? true,
    modules: options.modules ?? [],
    me: options.me,
    meStatus: options.meStatus,
    fetchApi(target) {
      const request = new URL(target, 'https://miniapp.invalid');
      if (request.pathname === '/catalog/index') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ schemaVersion: 1, shards: [{ sourceId: 'fixture', count: items.length }], legacyAliases: {} }),
        };
      }
      if (request.pathname === '/catalog/sources/fixture') {
        const fields = [...new Set(items.flatMap((item) => Object.keys(item)))];
        return {
          ok: true,
          status: 200,
          json: async () => ({ v: 1, sourceId: 'fixture', fields, rows: items.map((item) => fields.map((field) => item[field] ?? '')) }),
        };
      }
      if (request.pathname === '/ext-config') {
        const id = request.searchParams.get('id');
        configCalls.push(id);
        if (typeof options.config === 'function') {
          const response = options.config(id, configCalls.length - 1);
          if (response !== undefined) return response;
        }
        return new Promise((resolve) => pending.push({ id, resolve }));
      }
      if (request.pathname === '/ext-copy') {
        const id = request.searchParams.get('id');
        copyCalls.push(id);
        if (typeof options.copy === 'function') return options.copy(id);
        const rawUrl = items.find((item) => item.id === id).rawUrl;
        return { ok: true, status: 200, json: async () => ({ url: rawUrl }) };
      }
      return undefined;
    },
    clipboard: { writeText: async (text) => { clipboard.push(text); } },
  });
  return { app, pending, configCalls, copyCalls, clipboard, items };
}

const flush = async () => { await tick(); await tick(); await tick(); };

async function openCatalog(app) {
  await flush();
  await app.host.ensureExternal();
  await flush();
}

function clickCard(app, index = 0) {
  const buttons = app.byId['ext-list'].querySelectorAll('[data-ext-detail-id]');
  const button = buttons[index];
  assert.ok(button, `应找到第 ${index + 1} 个外部卡片的核对按钮`);
  app.click(button);
}

function installButton(app) {
  const detail = app.byId['ext-detail'];
  const button = detail.querySelector('[data-ext-install-id]');
  assert.ok(button, '详情内应存在带 data-ext-install-id 的安装按钮');
  return button;
}

function summary(app) {
  return app.byId['ext-detail-body'].querySelector('#ext-config-summary');
}

function ackCheckbox(app) {
  return app.byId['ext-detail-body'].querySelector('#ext-unverified-ack');
}

function textOf(node) {
  if (!node) return '';
  if (node.children && node.children.length) return node.children.map(textOf).join('');
  return String(node.textContent ?? '');
}

test('详情加载中与成功后可一次性转交，连续点击只转交一次', async () => {
  const { app, pending } = setup();
  await openCatalog(app);
  clickCard(app);
  await flush();
  assert.equal(app.byId['ext-detail'].open, true);
  const button = installButton(app);
  assert.equal(button.disabled, true);
  assert.equal(app.byId['ext-install-label'].textContent, '正在核对配置…');
  app.click(button);
  assert.equal(app.openCalls.length, 0, '配置核对中不得提前转交');

  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();
  assert.equal(app.byId['ext-install-label'].textContent, '交给 Surge 确认');
  assert.equal(installButton(app).disabled, false);
  assert.match(summary(app).innerHTML, /静态声明摘要/);

  const readyButton = installButton(app);
  app.click(readyButton);
  app.click(readyButton);
  assert.equal(app.openCalls.length, 1, '连续点击只转交一次');
  assert.match(app.openCalls[0], /\/ext-install\?/);
  const installUrl = new URL(app.openCalls[0]);
  assert.equal(installUrl.searchParams.get('id'), 'fixture:ext-verify');
  assert.equal(installUrl.searchParams.has('raw'), false, '新链路不得回传旧 raw 参数');
  assert.equal(app.byId['ext-install-label'].textContent, '已转交，请在 Surge 确认');
  assert.equal(readyButton.disabled, true);
  app.click(readyButton);
  assert.equal(app.openCalls.length, 1, '已转交后重复点击不得再次打开');
});

test('配置 503 未核实时必须主动勾选确认，支持重试与取消', async () => {
  const { app, pending } = setup();
  await openCatalog(app);
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: false, status: 503, text: async () => '' });
  await flush();
  assert.equal(app.byId['ext-install-label'].textContent, '尚未核实，暂不可转交');
  assert.match(summary(app).innerHTML, /配置未核实/);
  const retry = summary(app).querySelector('[data-ext-config-retry]');
  assert.ok(retry, '未核实摘要应提供重试按钮');
  assert.equal(ackCheckbox(app).checked, false, '未核实确认框不得默认勾选');
  app.click(installButton(app));
  assert.equal(app.openCalls.length, 0, '未确认时点击不得转交');

  // 即使按钮被外部强制启用，未勾选也不得转交（由转交逻辑再次校验）。
  installButton(app).disabled = false;
  app.click(installButton(app));
  assert.equal(app.openCalls.length, 0);

  const ack = ackCheckbox(app);
  ack.checked = true;
  app.change(ack);
  assert.equal(app.byId['ext-install-label'].textContent, '已确认未核实，交给 Surge 确认');
  assert.equal(installButton(app).disabled, false);

  // 取消勾选后重新禁止。
  ack.checked = false;
  app.change(ack);
  assert.equal(installButton(app).disabled, true);
  app.click(installButton(app));
  assert.equal(app.openCalls.length, 0, '取消确认后不得转交');

  // 重新勾选并连续点击，仅转交一次。
  ack.checked = true;
  app.change(ack);
  const confirmed = installButton(app);
  app.click(confirmed);
  app.click(confirmed);
  assert.equal(app.openCalls.length, 1, '主动确认后仅转交一次');
  assert.match(app.openCalls[0], /initData=/);

  // 重新读取配置成功后恢复可核对状态并隐藏确认框。
  app.byId['ext-detail'].querySelector('#ext-detail-close');
  app.byId['ext-detail'].close();
  await flush();
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();
  assert.equal(app.byId['ext-install-label'].textContent, '交给 Surge 确认');
  assert.equal(app.byId['ext-unverified-confirm'].hidden, true);
});

test('503 后点击重试重新读取成功，确认框收起', async () => {
  const { app, pending } = setup();
  await openCatalog(app);
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: false, status: 503, text: async () => '' });
  await flush();
  const retry = summary(app).querySelector('[data-ext-config-retry]');
  assert.ok(retry);
  app.click(retry);
  await flush();
  assert.equal(pending.length, 1, '点击重试应重新请求配置');
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();
  assert.equal(app.byId['ext-install-label'].textContent, '交给 Surge 确认');
  assert.match(summary(app).innerHTML, /静态声明摘要/);
  assert.equal(app.byId['ext-unverified-confirm'].hidden, true);
  app.click(installButton(app));
  assert.equal(app.openCalls.length, 1);
});

test('401、弱身份、迟到响应与切换模块时不会错误转交或串模块', async () => {
  // 401：进入会话过期页，详情关闭，按钮保持关闭。
  {
    const { app, pending } = setup();
    await openCatalog(app);
    clickCard(app);
    await flush();
    const button = installButton(app);
    pending.shift().resolve({ ok: false, status: 401, text: async () => '' });
    await flush();
    assert.equal(app.byId['session-expired'].hidden, false);
    assert.equal(app.byId['ext-detail'].open, false);
    assert.equal(button.disabled, true);
    app.click(button);
    assert.equal(app.openCalls.length, 0);
  }
  // 弱身份：非 Telegram 环境按钮禁用且不能转交。
  {
    const { app, pending } = setup({ inTelegram: false });
    await openCatalog(app);
    clickCard(app);
    await flush();
    pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
    await flush();
    assert.equal(app.byId['ext-install-label'].textContent, '请在 Telegram 内转交');
    app.click(installButton(app));
    assert.equal(app.openCalls.length, 0);
  }
  // 迟到响应：旧模块的配置回包不得改写已切换的新模块状态。
  {
    const { app, pending } = setup();
    await openCatalog(app);
    clickCard(app, 0);
    await flush();
    assert.equal(pending.length, 1);
    app.byId['ext-detail'].close();
    await flush();
    clickCard(app, 1);
    await flush();
    assert.equal(pending.length, 2);
    assert.equal(pending[0].id, 'fixture:ext-verify');
    assert.equal(pending[1].id, 'fixture:ext-second');
    pending[0].resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
    await flush();
    assert.equal(app.byId['ext-install-label'].textContent, '正在核对配置…', '旧回包不得改变当前状态');
    assert.equal(textOf(app.byId['ext-config-text']), '加载中…', '旧模块配置不得写入新模块');
    pending[1].resolve({ ok: true, status: 200, text: async () => CONFIG_SECOND });
    await flush();
    assert.equal(app.byId['ext-install-label'].textContent, '交给 Surge 确认');
    assert.match(textOf(app.byId['ext-config-text']), /second\.example/);
    assert.doesNotMatch(textOf(app.byId['ext-config-text']), /example\.com,REJECT/);
    app.click(installButton(app));
    assert.equal(app.openCalls.length, 1);
    assert.equal(new URL(app.openCalls[0]).searchParams.get('id'), 'fixture:ext-second');
  }
});

test('复制第三方链接：首次点击准备，第二次写入剪贴板', async () => {
  const { app, pending, copyCalls, clipboard } = setup();
  await openCatalog(app);
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();
  const detail = app.byId['ext-detail'];
  const copyButton = detail.querySelector('[data-ext-detail-copy]');
  assert.ok(copyButton, '详情底部应存在复制第三方链接按钮');
  app.click(copyButton);
  await flush();
  assert.deepEqual(copyCalls, ['fixture:ext-verify']);
  assert.equal(copyButton.disabled, false);
  assert.equal(copyButton.textContent, '链接已就绪，点击复制');
  app.click(copyButton);
  await flush();
  assert.deepEqual(clipboard, [RAW_A]);
});

test('详情纯图标复制按钮：验证中不亮就绪态，就绪后显示再点复制与醒目提示，复制后复位', async () => {
  let releaseCopy;
  const copyGate = new Promise((resolve) => { releaseCopy = resolve; });
  const { app, pending, clipboard } = setup({
    copy: (id) => copyGate.then(() => {
      const rawUrl = id === 'fixture:ext-verify' ? RAW_A : RAW_B;
      return { ok: true, status: 200, json: async () => ({ url: rawUrl }) };
    }),
  });
  await openCatalog(app);
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();

  const copyButton = app.byId['ext-detail'].querySelector('[data-ext-detail-copy]');
  copyButton.setAttribute('class', 'sheet-cta-icon');
  app.click(copyButton);
  assert.equal(copyButton.disabled, true);
  assert.equal(copyButton.getAttribute('aria-label'), '正在验证…');
  assert.equal(copyButton.classList.contains('is-ready'), false, '请求在途时不得进入就绪态');

  releaseCopy();
  await flush();
  assert.equal(copyButton.disabled, false);
  assert.equal(copyButton.classList.contains('is-ready'), true);
  assert.equal(copyButton.getAttribute('aria-label'), '链接已就绪，点击复制');
  assert.deepEqual(clipboard, [], '首次点击不写入剪贴板');
  const toastEl = app.byId['toast'];
  assert.equal(toastEl.textContent, '链接已就绪，请再点一次复制');

  app.click(copyButton);
  await flush();
  assert.deepEqual(clipboard, [RAW_A]);
  assert.equal(copyButton.classList.contains('is-ready'), false, '复制成功后退出就绪态');
  assert.equal(copyButton.getAttribute('aria-label'), '复制链接');
  assert.equal(toastEl.textContent, '链接已复制');
});

test('移动按钮或新增无关监听后仍通过，破坏事件委托时失败', async () => {
  const { app, pending } = setup();
  await openCatalog(app);
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();

  const detail = app.byId['ext-detail'];
  const footer = app.byId['ext-detail-footer'];
  // 新增无关监听不得影响事件委托。
  detail.addEventListener('click', () => {});
  footer.addEventListener('click', () => {});
  footer.addEventListener('click', () => {});

  // 把安装按钮移动到详情正文内另一个容器（不再位于 footer 直接层级）。
  const button = installButton(app);
  const body = app.byId['ext-detail-body'];
  body.appendChild(button);
  assert.equal(button.parentNode, body);
  app.click(button);
  assert.equal(app.openCalls.length, 1, '移动按钮后仍应通过事件委托触发转交');
  assert.equal(new URL(app.openCalls[0]).searchParams.get('id'), 'fixture:ext-verify');

  // 反向验证：按钮在详情之外或事件不冒泡时不会被错误转交。
  {
    const fresh = setup();
    await openCatalog(fresh.app);
    clickCard(fresh.app);
    await flush();
    fresh.pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
    await flush();
    const detached = fresh.app.byId['ext-detail'].querySelector('[data-ext-install-id]');
    const outside = fresh.app.byId['toast'];
    outside.appendChild(detached);
    fresh.app.click(detached);
    assert.equal(fresh.app.openCalls.length, 0, '脱离详情的按钮不得触发转交');
    const inside = fresh.app.byId['ext-detail'].querySelector('[data-ext-install-id]');
    fresh.app.dispatchEvent(inside, 'click', { bubbles: false });
    assert.equal(fresh.app.openCalls.length, 0, '不冒泡的点击不得触达详情事件委托');
  }
});

test('openExternalInstall 打开失败时保持可重试并提示复制链接兜底，复制按钮仍可用', async () => {
  const { app, pending, copyCalls, clipboard } = setup();
  app.global.Telegram.WebApp.openLink = () => { throw new Error('openLink failed'); };
  app.global.open = () => null;
  await openCatalog(app);
  clickCard(app);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();

  const button = installButton(app);
  app.click(button);
  assert.equal(button.disabled, false, '打开失败后按钮必须保持可重试');
  assert.notEqual(app.byId['ext-install-label'].textContent, '已转交，请在 Surge 确认');
  assert.match(app.byId['ext-install-gate'].textContent, /未能自动打开/);
  assert.match(app.byId['toast'].textContent, /未能打开 Surge 中转页/);

  // 兜底复制链接按钮仍可正常准备并写入剪贴板。
  const copyButton = app.byId['ext-detail'].querySelector('[data-ext-detail-copy]');
  assert.ok(copyButton, '详情应提供复制链接按钮');
  app.click(copyButton);
  await flush();
  assert.deepEqual(copyCalls, ['fixture:ext-verify']);
  app.click(copyButton);
  await flush();
  assert.deepEqual(clipboard, [RAW_A]);

  // 恢复 openLink 后可立即重试并成功转交（不受 1500ms 节流锁死）。
  app.global.Telegram.WebApp.openLink = (target) => { app.openCalls.push(String(target)); };
  app.click(button);
  assert.equal(app.openCalls.length, 1);
  assert.equal(button.disabled, true);
  assert.equal(app.byId['ext-install-label'].textContent, '已转交，请在 Surge 确认');
});

test('installFromButton 打开失败时恢复按钮并提示失败反馈，不静默吞错', async () => {
  const moduleItem = {
    id: 'own-demo',
    name: '示例模块',
    category: '工具',
    desc: '合成自有模块',
    tags: [],
    version: '1.0.0',
  };
  const app = runMiniApp({
    modules: [moduleItem],
    fetchApi(target) {
      const request = new URL(target, 'https://miniapp.invalid');
      if (request.pathname === `/detail/${encodeURIComponent('示例模块')}`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ name: '示例模块', overview: '合成自有模块', config: CONFIG_OK }),
        };
      }
      return undefined;
    },
  });
  app.global.Telegram.WebApp.openLink = () => { throw new Error('openLink failed'); };
  app.global.open = () => false;
  await flush();
  app.host.openSelf('own-demo');
  await flush();

  const modalBody = app.byId['modal-body'];
  const installBtn = modalBody.querySelector('[data-install]');
  assert.ok(installBtn, '详情弹层应存在 data-install 按钮');
  app.click(installBtn);

  assert.equal(installBtn.disabled, false, '打开失败后应立即恢复按钮');
  assert.equal(installBtn.classList.contains('busy'), false, '打开失败后应移除 busy 状态');
  assert.equal(installBtn.textContent, '导入 Surge');
  assert.match(app.byId['toast'].textContent, /未能打开 Surge 中转页/);
});

test('extDetail 关闭时仅在 returnFocus 位于弹层外且仍连接时恢复焦点', async () => {
  const { app, pending } = setup();
  await openCatalog(app);
  app.document.body.appendChild(app.byId['ext-list']);
  const trigger = app.byId['ext-list'].querySelector('[data-ext-detail-id]');
  assert.ok(trigger);
  let focused = 0;
  trigger.focus = () => { focused += 1; };
  app.click(trigger);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();
  app.byId['ext-detail'].close();
  await flush();
  assert.equal(focused, 1, '弹层关闭后应把焦点恢复到外部触发按钮');

  // 若触发按钮位于 closing dialog 内部，则不得把焦点还原到弹层内。
  const innerTrigger = app.document.createElement('button');
  innerTrigger.setAttribute('data-ext-detail-id', 'inner');
  let innerFocused = 0;
  innerTrigger.focus = () => { innerFocused += 1; };
  app.byId['ext-detail'].appendChild(innerTrigger);
  app.host.openExternalItem(ITEM_A, innerTrigger);
  await flush();
  pending.shift().resolve({ ok: true, status: 200, text: async () => CONFIG_OK });
  await flush();
  app.byId['ext-detail'].close();
  await flush();
  assert.equal(innerFocused, 0, '不得把焦点恢复到即将关闭的弹层内部');
});
