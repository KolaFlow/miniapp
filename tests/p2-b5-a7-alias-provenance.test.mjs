import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CORE_META_FILES, makeShard, makeItem, pinnedCatalog } from './helpers/active-catalog.mjs';
import { runMiniApp, tick } from './helpers/miniapp-harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const sha256hex = (input) => createHash('sha256').update(Buffer.from(input)).digest('hex');

function loadCore() {
  const source = fs.readFileSync(path.join(root, 'miniapp', 'catalog-core.js'), 'utf8');
  const context = { window: {} };
  vm.runInNewContext(source, context, { filename: 'catalog-core.js' });
  return context.window.KolaCatalog;
}

const flush = async () => { await tick(); await tick(); await tick(); await tick(); };

test('index.moduleAliases 解析有效链、限制深度 8 并静默跳过自环/成环/非法/缺目标', async () => {
  const catalog = loadCore();
  const items = [
    makeItem('canon:app', '规范模块'),
    makeItem('live:keep', '存活模块'),
  ];
  const shard = makeShard('mixed', items);
  // Make separate shards per sourceId so loadCatalog shard checks pass
  const shards = [
    { sourceId: 'canon', count: 1 },
    { sourceId: 'live', count: 1 },
  ];
  const moduleAliases = {
    'old:direct': 'canon:app',
    // depth 8: d8 -> d7 -> d6 -> d5 -> d4 -> d3 -> d2 -> d1 -> canon:app
    'chain:d8': 'chain:d7',
    'chain:d7': 'chain:d6',
    'chain:d6': 'chain:d5',
    'chain:d5': 'chain:d4',
    'chain:d4': 'chain:d3',
    'chain:d3': 'chain:d2',
    'chain:d2': 'chain:d1',
    'chain:d1': 'canon:app',
    // depth 9 should be skipped
    'chain:d9': 'chain:d8',
    // self-ref
    'bad:self': 'bad:self',
    // cycle
    'cyc:a': 'cyc:b',
    'cyc:b': 'cyc:a',
    // missing target
    'bad:missing': 'ghost:none',
    // invalid IDs & reserved prefixes
    'zhiaon:skip-me': 'canon:app',
    'kolaflow:own': 'canon:app',
    'bad id with space:x': 'canon:app',
    __proto__: 'canon:app',
    '': 'canon:app',
    // must not shadow live canonical id
    'live:keep': 'canon:app',
  };
  const list = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') {
      return {
        schemaVersion: 1,
        shards,
        legacyAliases: { 'zhiaon:legacy-one': 'canon:app' },
        moduleAliases,
      };
    }
    if (url === '/catalog/sources/canon') return makeShard('canon', [items[0]]);
    if (url === '/catalog/sources/live') return makeShard('live', [items[1]]);
    throw new Error('unexpected url: ' + url);
  });

  const canon = list.find((x) => x.id === 'canon:app');
  const live = list.find((x) => x.id === 'live:keep');
  assert.deepEqual(Array.from(canon.legacyIds), ['zhiaon:legacy-one']);
  assert.equal(canon.moduleAliases.includes('old:direct'), true);
  assert.equal(canon.moduleAliases.includes('chain:d8'), true);
  assert.equal(canon.moduleAliases.includes('chain:d1'), true);
  assert.equal(canon.moduleAliases.includes('chain:d9'), false);
  assert.equal(canon.moduleAliases.includes('bad:self'), false);
  assert.equal(canon.moduleAliases.includes('cyc:a'), false);
  assert.equal(canon.moduleAliases.includes('cyc:b'), false);
  assert.equal(canon.moduleAliases.includes('bad:missing'), false);
  assert.equal(canon.moduleAliases.includes('zhiaon:skip-me'), false);
  assert.equal(canon.moduleAliases.includes('kolaflow:own'), false);
  assert.equal(canon.moduleAliases.includes('live:keep'), false);
  assert.equal(live.moduleAliases, undefined);

  const own = [{ name: '自研', externalVersions: [{ id: 'old:direct', relation: 'same' }] }];
  const index = catalog.createIndex(own, list);
  assert.equal(index.externalById.get('old:direct').id, 'canon:app');
  assert.equal(index.externalById.get('chain:d8').id, 'canon:app');
  assert.equal(index.externalById.get('chain:d9'), undefined);
  assert.equal(index.externalById.get('zhiaon:legacy-one').id, 'canon:app');
  assert.equal(index.externalById.get('live:keep').id, 'live:keep');
  assert.equal(index.owners('canon:app')[0].relation, 'same');
  assert.equal(index.owners('old:direct')[0].relation, 'same');
});

test('createIndex 中陈旧或恶意 moduleAliases 不得覆盖存活规范 ID', () => {
  const catalog = loadCore();
  const a = { id: 'src-a:item', name: 'A', moduleAliases: ['src-b:live', 'zhiaon:bad', 'invalid id'] };
  const b = { id: 'src-b:live', name: 'B' };
  const index = catalog.createIndex([], [a, b]);
  assert.equal(index.externalById.get('src-b:live').id, 'src-b:live');
  assert.equal(index.externalById.get('zhiaon:bad'), undefined);
  assert.equal(index.externalById.get('invalid id'), undefined);
});

test('可选 metaFiles 缺失或失败时不触发 catalogMetaUnavailable，provenance.json 在分片校验后打标', async () => {
  const catalog = loadCore();
  const digest = 'a'.repeat(64);
  const items = [
    makeItem('s-ok:one', '正常模块'),
    makeItem('s-ok:override-hold', '覆盖暂缓模块'),
    makeItem('s-ok:override-bogus', '覆盖未知模块'),
    makeItem('s-hold:two', '源暂缓模块'),
    makeItem('s-unknown:three', '未知源模块'),
  ];
  const shardOk = makeShard('s-ok', items.slice(0, 3));
  const shardHold = makeShard('s-hold', [items[3]]);
  const shardUnknown = makeShard('s-unknown', [items[4]]);
  const shardSha = 'b'.repeat(64);
  const coreMeta = Object.fromEntries(CORE_META_FILES.map((f) => [f, shardSha]));

  // 1. aliases.json 与 provenance.json 均不在 metaFiles 中：不应翻转 catalogMetaUnavailable
  const noOptional = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') {
      return {
        schemaVersion: 1,
        manifestDigest: digest,
        generation: 1,
        shards: [
          { sourceId: 's-ok', count: 3, sha256: shardSha },
          { sourceId: 's-hold', count: 1, sha256: shardSha },
          { sourceId: 's-unknown', count: 1, sha256: shardSha },
        ],
        metaFiles: coreMeta,
      };
    }
    if (url.startsWith('/catalog/sources/s-ok')) return shardOk;
    if (url.startsWith('/catalog/sources/s-hold')) return shardHold;
    if (url.startsWith('/catalog/sources/s-unknown')) return shardUnknown;
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 1 };
    throw new Error('unexpected: ' + url);
  });
  assert.equal(noOptional.catalogMetaUnavailable, undefined);
  assert.equal(Object.keys(noOptional.catalogMeta).length, 5);
  assert.equal(noOptional[0].provenanceStatus, undefined);

  // 2. aliases.json 与 provenance.json 在 metaFiles 中但拉取失败：仍不翻转 catalogMetaUnavailable
  const failedOptional = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') {
      return {
        schemaVersion: 1,
        manifestDigest: digest,
        generation: 1,
        shards: [{ sourceId: 's-ok', count: 3, sha256: shardSha }],
        metaFiles: { ...coreMeta, 'aliases.json': shardSha, 'provenance.json': shardSha },
      };
    }
    if (url.startsWith('/catalog/sources/s-ok')) return shardOk;
    if (url.includes('/aliases.json') || url.includes('/provenance.json')) throw new Error('404');
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 1 };
    throw new Error('unexpected: ' + url);
  });
  assert.equal(failedOptional.catalogMetaUnavailable, undefined);
  assert.equal(Object.keys(failedOptional.catalogMeta).length, 5);

  // 3. provenance.json 正常加载：sources 与 moduleOverrides 生效，未知或非法值回退为 unknown
  const provenancePayload = {
    sources: {
      's-ok': { provenanceStatus: 'verified' },
      's-hold': { provenanceStatus: 'converted-hold' },
      's-unknown': { provenanceStatus: 'some-unrecognized-value' },
    },
    moduleOverrides: {
      's-ok:override-hold': { provenanceStatus: 'converted-hold' },
      's-ok:override-bogus': { provenanceStatus: 'not-a-valid-status' },
    },
  };
  const tagged = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') {
      return {
        schemaVersion: 1,
        manifestDigest: digest,
        generation: 2,
        shards: [
          { sourceId: 's-ok', count: 3, sha256: shardSha },
          { sourceId: 's-hold', count: 1, sha256: shardSha },
          { sourceId: 's-unknown', count: 1, sha256: shardSha },
        ],
        metaFiles: { ...coreMeta, 'provenance.json': shardSha },
      };
    }
    if (url.startsWith('/catalog/sources/s-ok')) return shardOk;
    if (url.startsWith('/catalog/sources/s-hold')) return shardHold;
    if (url.startsWith('/catalog/sources/s-unknown')) return shardUnknown;
    if (url.includes('/provenance.json')) return provenancePayload;
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 2 };
    throw new Error('unexpected: ' + url);
  });
  const statusById = Object.fromEntries(tagged.map((x) => [x.id, x.provenanceStatus]));
  assert.deepEqual(statusById, {
    's-ok:one': 'verified',
    's-ok:override-hold': 'converted-hold',
    's-ok:override-bogus': 'unknown',
    's-hold:two': 'converted-hold',
    's-unknown:three': 'unknown',
  });

  // 4. 分片 rows.length !== count 校验仍严格拒绝，不受 provenance.json 影响
  await assert.rejects(catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') {
      return {
        schemaVersion: 1,
        manifestDigest: digest,
        generation: 2,
        shards: [{ sourceId: 's-ok', count: 99, sha256: shardSha }],
        metaFiles: { ...coreMeta, 'provenance.json': shardSha },
      };
    }
    if (url.startsWith('/catalog/sources/s-ok')) return shardOk;
    if (url.includes('/provenance.json')) return provenancePayload;
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 2 };
    throw new Error('unexpected: ' + url);
  }), /invalid shard/);
});

test('核心 feed 元数据失败时，provenance.json 仍独立生效标记 converted-hold', async () => {
  const catalog = loadCore();
  const digest = 'c'.repeat(64);
  const sha = 'd'.repeat(64);
  const item = makeItem('s-hold:one', '暂缓模块');
  const shard = makeShard('s-hold', [item]);
  const list = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') {
      return {
        schemaVersion: 1,
        manifestDigest: digest,
        generation: 1,
        shards: [{ sourceId: 's-hold', count: 1, sha256: sha }],
        metaFiles: {
          ...Object.fromEntries(CORE_META_FILES.map((f) => [f, sha])),
          'provenance.json': sha,
        },
      };
    }
    if (url.startsWith('/catalog/sources/s-hold')) return shard;
    if (url.includes('/provenance.json')) {
      return { sources: { 's-hold': { provenanceStatus: 'converted-hold' } } };
    }
    if (url.includes('/changelog.json')) throw new Error('feed down');
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 1 };
    throw new Error('unexpected: ' + url);
  });
  assert.equal(list.catalogMetaUnavailable, true);
  assert.equal(list[0].provenanceStatus, 'converted-hold');
});

test('App 集成：converted-hold 列表隐藏与详情阻断、别名无损收藏、迁移横幅触发与 XSS 转义', async () => {
  const canon = makeItem('origin:canonical', '规范广告模块');
  const hold = makeItem('holdsrc:paused', '格式暂缓模块');
  const shardOrigin = makeShard('origin', [canon]);
  const shardHold = makeShard('holdsrc', [hold]);
  const shardOriginText = JSON.stringify(shardOrigin);
  const shardHoldText = JSON.stringify(shardHold);
  const metaPayloads = Object.fromEntries(CORE_META_FILES.map((f) => [f, '{}']));
  const provenanceText = JSON.stringify({
    sources: {
      origin: { provenanceStatus: 'verified' },
      holdsrc: { provenanceStatus: 'converted-hold' },
    },
  });
  const digest = sha256hex('manifest-p2-b5-a7');
  const index = {
    schemaVersion: 1,
    snapshotVersion: 'snap-a7',
    manifestDigest: digest,
    generation: 7,
    shards: [
      { sourceId: 'origin', count: 1, sha256: sha256hex(shardOriginText) },
      { sourceId: 'holdsrc', count: 1, sha256: sha256hex(shardHoldText) },
    ],
    legacyAliases: { 'zhiaon:legacy-item': 'origin:canonical' },
    moduleAliases: { 'mirror:old-id': 'origin:canonical' },
    metaFiles: {
      ...Object.fromEntries(Object.entries(metaPayloads).map(([k, v]) => [k, sha256hex(v)])),
      'provenance.json': sha256hex(provenanceText),
    },
  };
  const configCalls = [];
  const rawResponse = (text) => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => Buffer.from(text),
    json: async () => JSON.parse(text),
    text: async () => text,
  });
  const storedShelf = JSON.stringify({
    v: 1,
    externalFavs: [{ id: 'mirror:old-id', at: 1700000000000 }, { id: 'holdsrc:paused', at: 1700000000000 }],
    following: [],
    authors: [],
    history: [{ id: 'holdsrc:paused', version: '1.0.0', author: '测试作者', at: 1700000000000 }],
  });

  const app = runMiniApp({
    inTelegram: true,
    stored: { 'kola-shelf-v1:10001': storedShelf },
    fetchApi(target) {
      const req = new URL(target, 'https://miniapp.invalid');
      if (req.pathname === '/catalog/index') return rawResponse(JSON.stringify(index));
      if (req.pathname === '/catalog/sources/origin') return rawResponse(shardOriginText);
      if (req.pathname === '/catalog/sources/holdsrc') return rawResponse(shardHoldText);
      if (req.pathname === '/catalog/meta/provenance.json') return rawResponse(provenanceText);
      if (req.pathname.startsWith('/catalog/meta/')) return rawResponse('{}');
      if (req.pathname === '/catalog/version') return rawResponse(JSON.stringify({ manifestDigest: digest, generation: 7 }));
      if (req.pathname === '/ext-config') {
        configCalls.push(req.searchParams.get('id'));
        return rawResponse('#!name=规范广告模块\n[Rule]\nDOMAIN,example.com,REJECT\n');
      }
      return undefined;
    },
  });

  await flush();
  await app.host.ensureExternal();
  await flush();

  // 1. Browse list hides converted-hold, keeps canonical item
  const extListHtml = app.byId['ext-list'].innerHTML;
  assert.equal(extListHtml.includes('规范广告模块'), true);
  assert.equal(extListHtml.includes('格式暂缓模块'), false);

  // 2. Non-destructive Shelf alias lookup preserves original localStorage entry
  assert.equal(app.global.KolaFlowShelf.ids('externalFavs').includes('origin:canonical'), true);
  assert.equal(app.stored.get('kola-shelf-v1:10001'), storedShelf);

  // 3. Direct open via canonical ID does NOT render migrated banner
  assert.equal(app.global.KolaFlowOpenModule('origin:canonical'), true);
  await flush();
  let bodyHtml = app.byId['ext-detail-body'].innerHTML;
  assert.equal(bodyHtml.includes('ext-migrated-note'), false);
  app.byId['ext-detail'].close();
  await flush();

  // 4. Open via zhiaon:* legacy alias does NOT render migrated banner
  assert.equal(app.global.KolaFlowOpenModule('zhiaon:legacy-item'), true);
  await flush();
  bodyHtml = app.byId['ext-detail-body'].innerHTML;
  assert.equal(bodyHtml.includes('ext-migrated-note'), false);
  app.byId['ext-detail'].close();
  await flush();

  // 5. Open via moduleAliases old ID renders migrated banner ABOVE .ext-detail-compact-meta, and install sends canonical ID
  assert.equal(app.global.KolaFlowOpenModule('mirror:old-id'), true);
  await flush();
  bodyHtml = app.byId['ext-detail-body'].innerHTML;
  const notePos = bodyHtml.indexOf('ext-migrated-note');
  const metaPos = bodyHtml.indexOf('ext-detail-compact-meta');
  assert.ok(notePos >= 0, '通过 moduleAliases 旧 ID 打开时应渲染迁移提示');
  assert.ok(metaPos > notePos, '迁移提示应位于 .ext-detail-compact-meta 之前');
  assert.equal(bodyHtml.includes('role="status"'), true);
  assert.equal(bodyHtml.includes('mirror:old-id'), true);
  assert.equal(bodyHtml.includes('origin:canonical'), true);
  const installBtn = app.byId['ext-detail'].querySelector('[data-ext-install-id]');
  assert.ok(installBtn && !installBtn.disabled, '规范目标配置校验通过后应允许转交');
  app.click(installBtn);
  assert.equal(app.openCalls.length, 1);
  const installUrl = new URL(app.openCalls[0]);
  assert.equal(installUrl.searchParams.get('id'), 'origin:canonical');
  app.byId['ext-detail'].close();
  await flush();

  // 6. converted-hold opened from Shelf/History shows .ext-source-blocked notice, disables install/copy, and does NOT fetch /ext-config
  const callsBeforeHold = configCalls.length;
  assert.equal(app.global.KolaFlowOpenModule('holdsrc:paused'), true);
  await flush();
  const holdBodyHtml = app.byId['ext-detail-body'].innerHTML;
  assert.equal(holdBodyHtml.includes('ext-source-blocked'), true);
  assert.equal(holdBodyHtml.includes('该模块因格式转换核验暂缓导入，已暂停转交 Surge'), true);
  assert.equal(configCalls.length, callsBeforeHold);
  const holdInstall = app.byId['ext-detail-footer'].querySelector('button.detail-import');
  assert.ok(holdInstall && 'disabled' in holdInstall.attrs, '暂缓模块应禁用安装按钮');
  assert.equal(holdInstall.disabled || 'disabled' in holdInstall.attrs, true);
  const holdCopy = app.byId['ext-detail-footer'].querySelector('[data-ext-detail-copy]');
  assert.equal(holdCopy, null, '暂缓模块不应渲染可用的复制链接按钮');
  const holdCopyDisabled = app.byId['ext-detail-footer'].querySelector('button.sheet-cta-icon');
  assert.ok(holdCopyDisabled && 'disabled' in holdCopyDisabled.attrs, '暂缓模块复制按钮应处于禁用状态');
  app.byId['ext-detail'].close();
  await flush();

  // 7. Search hides converted-hold in both ext-list and explore index
  app.byId['ext-search'].value = '暂缓';
  app.dispatchEvent(app.byId['ext-search'], 'input');
  await flush();
  assert.equal(app.byId['ext-list'].innerHTML.includes('格式暂缓模块'), false);

  // 8. Migrated banner HTML-escapes unsafe requestedId/alias values
  const canonItem = app.host.externalById('origin:canonical');
  assert.ok(canonItem, '应通过 host.externalById 找到规范模块');
  const xssAlias = '<img src=x onerror=alert(1)>';
  canonItem.moduleAliases.push(xssAlias);
  assert.equal(app.global.KolaFlowOpenModule(xssAlias), true);
  await flush();
  const xssBody = app.byId['ext-detail-body'].innerHTML;
  assert.equal(xssBody.includes('ext-migrated-note'), true);
  assert.equal(xssBody.includes('<img src=x onerror=alert(1)>'), false);
  assert.equal(xssBody.includes('&lt;img src=x onerror=alert(1)&gt;'), true);
});

test('detail.css 包含 .ext-migrated-note 样式修饰符并复用主题令牌', () => {
  const css = fs.readFileSync(path.join(root, 'miniapp', 'detail.css'), 'utf8');
  assert.match(css, /\.ext-migrated-note\s*\{/);
  assert.match(css, /var\(--accent-soft/);
  assert.match(css, /var\(--accent/);
});

test('同代五条已批准镜像只展示规范条目，旧 ID、旧关联和 zhiaon 收藏均可解析', async () => {
  const core = loadCore();
  const items = [];
  const aliases = {};
  for (let i = 1; i <= 5; i++) {
    items.push(makeItem('mirror:copy-' + i, '旧镜像 ' + i), makeItem('author:module-' + i, '规范模块 ' + i));
    aliases['mirror:copy-' + i] = 'author:module-' + i;
  }
  const fixture = pinnedCatalog(items, aliases, [], { sources: { author: { provenanceStatus: 'verified-author' } } });
  fixture.index.legacyAliases = { 'zhiaon:old': 'mirror:copy-1' };
  const list = await core.loadCatalog(fixture.get);
  assert.equal(list.length, 5);
  assert.equal(list[0].provenanceStatus, 'verified-author');
  const own = { name: '测试', externalVersions: [
    { id: 'mirror:copy-1', relation: 'related' }, { id: 'author:module-1', relation: 'same' },
  ] };
  const index = core.createIndex([own], list);
  assert.equal(index.search('').external.length, 5);
  for (const [alias, target] of Object.entries(aliases)) {
    assert.equal(index.externalById.get(alias), index.externalById.get(target));
    assert.deepEqual(Array.from(index.search(alias).external, item => item.id), [target]);
  }
  assert.equal(index.externalById.get('zhiaon:old').id, 'author:module-1');
  assert.equal(index.owners('mirror:copy-1').length, 1);
  assert.equal(index.owners('mirror:copy-1')[0].relation, 'same');
  assert.equal(index.search('').apps[0].same.length, 1);
  assert.equal(index.search('').apps[0].related.length, 0);
});

test('中间条目仍在分片时沿链到底，环、悬空、撤销与自引用不吞掉正常条目', async () => {
  const core = loadCore();
  const items = ['one', 'two', 'target', 'dead', 'a', 'b', 'self', 'dangling', 'held']
    .map(name => makeItem('demo:' + name, name, { author: name }));
  const fixture = pinnedCatalog(items, {
    'demo:one': 'demo:two', 'demo:two': 'demo:target',
    'demo:a': 'demo:b', 'demo:b': 'demo:a',
    'demo:self': 'demo:self', 'demo:dangling': 'demo:missing',
    'demo:dead': 'demo:target', 'old:alias': 'demo:dead',
  }, ['demo:dead'], { moduleOverrides: { 'demo:held': { provenanceStatus: 'converted-hold' } } });
  fixture.index.legacyAliases = { 'zhiaon:dead': 'demo:dead' };
  const list = await core.loadCatalog(fixture.get);
  const restored = core.normalizeExternalModules(JSON.parse(JSON.stringify(list)), { fromCache: true });
  for (const rows of [list, restored]) {
    const index = core.createIndex([], rows);
    for (const id of ['demo:dead', 'old:alias', 'zhiaon:dead']) assert.equal(index.externalById.has(id), false);
    for (const id of ['one', 'two']) assert.equal(index.externalById.get('demo:' + id).id, 'demo:target');
    for (const id of ['a', 'b', 'self', 'dangling']) assert.equal(index.externalById.get('demo:' + id).id, 'demo:' + id);
    assert.equal(index.externalById.get('demo:held').provenanceStatus, 'converted-hold');
    assert.equal(index.search('held').external.length, 0);
    assert.equal(index.search('held').authors.length, 0);
  }
});

test('从旧收藏进入规范详情有迁移提示，浏览记录写入后仍保留收藏原 ID', async () => {
  const catalog = pinnedCatalog([makeItem('old:copy', '镜像'), makeItem('new:main', '原作者模块')], { 'old:copy': 'new:main' });
  const key = 'kola-shelf-v1:10001';
  const app = runMiniApp({
    stored: { [key]: JSON.stringify({ v: 1, externalFavs: [{ id: 'old:copy', at: 1 }] }) },
    fetchApi: catalog.fetchApi,
  });
  await flush();
  await app.host.ensureExternal();
  await flush();
  app.global.openExplore({ kind: 'favs' });
  await flush();
  const results = app.byId['explore-results'];
  assert.equal(results.querySelectorAll('[data-explore-ext]').length, 1);
  assert.match(results.innerHTML, /原作者模块/);
  app.click(results.querySelector('[data-explore-ext]'));
  await flush();
  assert.match(app.byId['ext-detail-body'].innerHTML, /ext-migrated-note.*old:copy.*new:main/);
  assert.deepEqual(app.global.KolaFlowShelf.ids('externalFavs'), ['new:main']);
  const persisted = JSON.parse(app.stored.get(key));
  assert.equal(persisted.externalFavs[0].id, 'old:copy');
  assert.equal(persisted.history[0].id, 'new:main');
  assert.equal(app.openCalls.length, 0);
});

test('Telegram startapp 与浏览器参数可解析同存旧 ID，仅核对规范目标，不自动转交', async () => {
  const old = 'mirror:old-ID~.0';
  const catalog = pinnedCatalog([makeItem(old, '镜像'), makeItem('origin:main', '规范条目')], { [old]: 'origin:main' });
  for (const options of [
    { startParam: 'ext_' + Buffer.from(old).toString('base64url') },
    { inTelegram: false, search: '?tgWebAppStartParam=' + encodeURIComponent(old) },
  ]) {
    const app = runMiniApp({ ...options, fetchApi: catalog.fetchApi });
    await flush();
    await app.host.ensureExternal();
    await flush();
    assert.equal(app.byId['ext-detail'].open, true);
    assert.match(app.byId['ext-detail-body'].innerHTML, /ext-migrated-note.*mirror:old-ID~\.0.*origin:main/);
    const configs = app.fetchCalls.filter(req => req.url.includes('/ext-config?'));
    assert.deepEqual(configs.map(req => new URL(req.url, app.location.origin).searchParams.get('id')), ['origin:main']);
    assert.equal(app.openCalls.length, 0);
  }
});

test('外部深链拒绝保留前缀、非法编码、过长值、被撤销 ID 和失效身份', async () => {
  const catalog = pinnedCatalog([makeItem('old:copy', '镜像'), makeItem('new:main', '规范条目')], { 'old:copy': 'new:main' }, ['old:copy']);
  const encode = value => 'ext_' + Buffer.from(value).toString('base64url');
  for (const opts of [
    { startParam: encode('kolaflow:own') }, { startParam: encode('new:main') + '=' },
    { startParam: 'ext_!' }, { startParam: 'ext_' + 'a'.repeat(509) },
    { startParam: encode('old:copy') }, { startParam: encode('new:main'), meStatus: 401 },
  ]) {
    const app = runMiniApp({ ...opts, fetchApi: catalog.fetchApi });
    await flush();
    assert.equal(app.byId['ext-detail'].open, false);
    assert.equal(app.fetchCalls.some(req => req.url.includes('/ext-config?')), false);
    assert.equal(app.openCalls.length, 0);
  }
});

test('可选出处文件请求失败时仍应用同代暂缓名单，详情可达且不会进入搜索', async () => {
  const core = loadCore();
  const fixture = pinnedCatalog([makeItem('demo:held', '暂缓'), makeItem('demo:ok', '可用')], {});
  fixture.index.heldModuleIds = ['demo:held'];
  const list = await core.loadCatalog(url => {
    if (url.includes('/provenance.json')) throw new Error('offline');
    return fixture.get(url);
  });
  const index = core.createIndex([], list);
  assert.equal(index.externalById.get('demo:held').provenanceStatus, 'converted-hold');
  assert.deepEqual(Array.from(index.search('').external, item => item.id), ['demo:ok']);
  assert.equal(list.catalogMetaUnavailable, undefined);
});
