import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function loadCore() {
  const source = fs.readFileSync(path.join(root, 'miniapp', 'catalog-core.js'), 'utf8');
  const context = { window: {} };
  vm.runInNewContext(source, context, { filename: 'catalog-core.js' });
  return context.window.KolaCatalog;
}

function loadSnapshots() {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'miniapp', 'module-catalog.json'), 'utf8'));
  const own = Array.isArray(catalog) ? catalog : catalog.modules;
  const external = JSON.parse(fs.readFileSync(path.join(root, 'miniapp', 'external-modules.json'), 'utf8'));
  const rows = Array.isArray(external)
    ? external
    : external.rows.map((row) => Object.fromEntries(external.fields.map((field, i) => [field, row[i] ?? ''])));
  return { own, rows };
}

const catalog = loadCore();
const { own, rows } = loadSnapshots();
const normalized = catalog.normalizeExternalModules(rows);
const idx = catalog.createIndex(own, normalized);

test('API 冻结且只暴露目录与配置接口', () => {
  assert.equal(Object.isFrozen(catalog), true);
  assert.deepEqual(Object.keys(catalog).sort(), ['attachModuleIcons', 'canonicalAppId', 'createIndex', 'defaultSemanticIcon', 'facts', 'groupCatalogVariants', 'inspectConfig', 'isTrustedIconUrl', 'loadCatalog', 'moduleVersionBadge', 'normalizeExternalModules', 'resolveModuleIcon', 'riskBadgesOf']);
});

test('合成快照规范化：白名单字段、可信 id 与 rawUrl 一致', () => {
  assert.equal(own.length, 4);
  assert.equal(rows.length, 6);
  assert.equal(normalized.length, rows.length);
  assert.ok(idx.externalById.size > 0);
  for (const item of normalized) {
    assert.equal(item.source, 'zhiaon');
    assert.equal(Array.isArray(item.tags), true);
    if (item.id) {
      assert.match(item.id, /^zhiaon:[A-Za-z0-9._~-]+$/);
      const expected = 'zhiaon:' + item.rawUrl.slice('https://son.zhiaon.top/m/'.length, -'.sgmodule'.length);
      assert.equal(item.id, expected);
    } else {
      assert.equal(item.rawUrl, undefined);
    }
  }
});

test('规范化拒绝注入字段、错配与恶意 rawUrl', () => {
  const malicious = JSON.parse(
    '{"name":"<img src=x onerror=alert(1)>","rawUrl":"https://son.zhiaon.top/m/evil.sgmodule",' +
    '"html":"<script>alert(1)</script>","source":"kolaflow","selfDeveloped":true,"owner":"kolaflow",' +
    '"__proto__":{"polluted":true}}'
  );
  const [out] = catalog.normalizeExternalModules([malicious]);
  assert.equal(out.source, 'zhiaon');
  assert.equal(out.name, '<img src=x onerror=alert(1)>');
  assert.equal(out.name.includes('&lt;'), false);
  assert.equal('html' in out, false);
  assert.equal('selfDeveloped' in out, false);
  assert.equal('owner' in out, false);
  assert.equal(Object.prototype.hasOwnProperty.call(out, '__proto__'), false);
  assert.equal({}.polluted, undefined);
  assert.equal(out.id, 'zhiaon:evil');

  const [conflict] = catalog.normalizeExternalModules([
    { name: '冲突', rawUrl: 'https://son.zhiaon.top/m/conflict.sgmodule', id: 'zhiaon:other' }
  ]);
  assert.equal(conflict.id, undefined);
  assert.equal(conflict.rawUrl, undefined);

  const duplicates = catalog.normalizeExternalModules([
    { name: '重复一', rawUrl: 'https://son.zhiaon.top/m/dup.sgmodule' },
    { name: '重复二', rawUrl: 'https://son.zhiaon.top/m/dup.sgmodule' }
  ]);
  for (const item of duplicates) {
    assert.equal(item.id, undefined);
    assert.equal(item.rawUrl, undefined);
  }

  const badUrls = [
    'http://son.zhiaon.top/m/x.sgmodule',
    'https://evil.son.zhiaon.top/m/x.sgmodule',
    'https://son.zhiaon.top.evil.com/m/x.sgmodule',
    'https://user@son.zhiaon.top/m/x.sgmodule',
    'https://user:pass@son.zhiaon.top/m/x.sgmodule',
    'https://son.zhiaon.top/m/x.sgmodule?x=1',
    'https://son.zhiaon.top/m/x.sgmodule#x',
    'https://son.zhiaon.top:443/m/x.sgmodule',
    'https://son.zhiaon.top/m/../x.sgmodule',
    'https://son.zhiaon.top/m/%78.sgmodule',
    'https://son.zhiaon.top/m/x.sgmodule/',
    'https://son.zhiaon.top/m/x.sgmodule.txt',
    'https://SON.zhiaon.top/m/x.sgmodule',
    'https://son.zhiaon.top/m/子.sgmodule'
  ];
  const weak = catalog.normalizeExternalModules(
    badUrls.map((rawUrl, i) => ({ name: 'bad' + i, rawUrl, id: 'zhiaon:x' }))
  );
  for (const item of weak) {
    assert.equal(item.id, undefined);
    assert.equal(item.rawUrl, undefined);
  }

  const [compat] = catalog.normalizeExternalModules([{
    name: '兼容',
    rawUrl: 'https://son.zhiaon.top/m/ok.sgmodule',
    id: 'zhiaon:ok',
    status: 'deprecated',
    releaseChannel: 'beta',
    experimental: true,
    firstSeenAt: '2026-02-30',
    publishedAt: '2026-02-28',
    category: { name: '类别' },
    tags: ['标签', { bad: true }, '标签']
  }]);
  assert.equal(compat.id, 'zhiaon:ok');
  assert.equal(compat.status, 'deprecated');
  assert.equal(compat.releaseChannel, 'beta');
  assert.equal(compat.experimental, true);
  assert.equal(compat.firstSeenAt, undefined);
  assert.equal(compat.publishedAt, '2026-02-28');
  assert.equal(compat.category, '类别');
  assert.deepEqual([...compat.tags], ['标签']);

  const [defaults] = catalog.normalizeExternalModules([{
    name: '默认',
    rawUrl: 'https://son.zhiaon.top/m/defaults.sgmodule',
    status: 'bogus',
    releaseChannel: 'nightly',
    experimental: 'yes'
  }]);
  assert.equal(defaults.status, 'active');
  assert.equal(defaults.releaseChannel, 'stable');
  assert.equal('experimental' in defaults, false);
});

test('空查询返回原始目录顺序的全量结果，结构与来源引用正确', () => {
  const result = idx.search('');
  assert.equal(result.own.length, own.length);
  assert.equal(result.external.length, normalized.length);
  assert.deepEqual(result.own, own);
  assert.deepEqual(result.external, normalized);
  assert.ok(result.apps.length > 0);
  assert.ok(result.authors.length > 0);
  const ownSet = new Set(own);
  const normalizedSet = new Set(normalized);
  for (const app of result.apps) {
    assert.equal(typeof app.id, 'string');
    assert.ok(app.id.length > 0);
    const ownCount = app.modules.length - app.same.length - app.related.length;
    assert.ok(ownCount > 0);
    for (const module of app.modules.slice(0, ownCount)) assert.ok(ownSet.has(module));
    for (const item of [...app.same, ...app.related]) assert.ok(normalizedSet.has(item));
  }
  for (const author of result.authors) {
    assert.ok(author.modules.length > 0);
    const seen = new Set();
    for (const item of author.modules) {
      assert.equal(seen.has(item), false);
      seen.add(item);
      const parts = String(item.author || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (parts.length) assert.ok(parts.includes(author.name));
      else assert.equal(author.name, '未知作者');
    }
  }
});

test('多人署名拆分为单人作者组且组内去重，不改写原始 author', () => {
  const ownRow = { id: 'own-1', slug: 'own-1', name: '自研样例' };
  const extRows = [
    { name: '多人模块', author: 'Alpha, Beta', rawUrl: 'https://son.zhiaon.top/m/multi.sgmodule' },
    { name: '重复署名模块', author: 'Alpha, Alpha，Beta', rawUrl: 'https://son.zhiaon.top/m/dup.sgmodule' },
    { name: '匿名模块', author: '  ', rawUrl: 'https://son.zhiaon.top/m/anon.sgmodule' },
  ];
  const extNorm = catalog.normalizeExternalModules(extRows);
  const [multi, dup, anon] = extNorm;
  const indexed = catalog.createIndex([ownRow], extNorm);
  const byName = new Map(indexed.search('').authors.map((g) => [g.name, g]));

  assert.equal(byName.has('Alpha, Beta'), false);
  assert.equal(byName.get('Alpha').modules.filter((m) => m === multi).length, 1);
  assert.equal(byName.get('Beta').modules.filter((m) => m === multi).length, 1);
  assert.equal(byName.get('Alpha').modules.filter((m) => m === dup).length, 1);
  assert.ok(byName.get('未知作者').modules.includes(anon));
  assert.equal(multi.author, 'Alpha, Beta');
});

test('版本与版本描述类伪作者回退至 avatarOwner，真实作者保留且按模块数降序排列', () => {
  const extRows = [
    { name: '优化模块A', author: '综合优化版 v7 纯净稳定版', avatarOwner: 'ty7817', rawUrl: 'https://son.zhiaon.top/m/opt-a.sgmodule' },
    { name: '定制模块B', author: '定制版 v1.3', avatarOwner: 'ty7817', rawUrl: 'https://son.zhiaon.top/m/custom-b.sgmodule' },
    { name: '纯版本模块C', author: 'v8.1', avatarOwner: 'ty7817', rawUrl: 'https://son.zhiaon.top/m/ver-c.sgmodule' },
    { name: '真作者模块1', author: 'vfelix7', avatarOwner: 'other1', rawUrl: 'https://son.zhiaon.top/m/real-1.sgmodule' },
    { name: '真作者模块2', author: '001', avatarOwner: 'other2', rawUrl: 'https://son.zhiaon.top/m/real-2.sgmodule' },
    { name: '真作者模块3', author: '奶思', avatarOwner: 'other3', rawUrl: 'https://son.zhiaon.top/m/real-3.sgmodule' },
    { name: '无归属伪作者', author: 'v2.0.1', rawUrl: 'https://son.zhiaon.top/m/no-owner.sgmodule' },
  ];
  const extNorm = catalog.normalizeExternalModules(extRows);
  const indexed = catalog.createIndex([], extNorm);
  const authors = indexed.search('').authors;
  const byName = new Map(authors.map((g) => [g.name, g]));

  assert.equal(byName.has('综合优化版 v7 纯净稳定版'), false);
  assert.equal(byName.has('定制版 v1.3'), false);
  assert.equal(byName.has('v8.1'), false);
  assert.equal(byName.has('v2.0.1'), false);
  assert.equal(byName.get('ty7817').modules.length, 3);
  assert.equal(byName.get('vfelix7').modules.length, 1);
  assert.equal(byName.get('001').modules.length, 1);
  assert.equal(byName.get('奶思').modules.length, 1);
  assert.equal(byName.get('未知作者').modules.length, 1);
  assert.equal(authors[0].name, 'ty7817');
  assert.equal(authors[0].modules.length, 3);
  for (let i = 1; i < authors.length; i += 1) {
    assert.ok(authors[i - 1].modules.length >= authors[i].modules.length);
  }
});

test('moduleVersionBadge 按版本→更新日期→提交日期→指纹兜底且不污染 version', () => {
  const full = { version: 'v2.1.0', updatedAt: '2026-11-01', sourceCommittedAt: '2026-10-01', blobSha: 'abcdef123456' };
  assert.deepEqual({ ...catalog.moduleVersionBadge(full) }, { kind: 'version', text: 'v2.1.0', title: '上游版本号' });

  const updatedOnly = { version: '', updatedAt: '2026-11-01T08:00:00Z', sourceCommittedAt: '2026-10-01', blobSha: 'abcdef123456' };
  const b1 = catalog.moduleVersionBadge(updatedOnly);
  assert.equal(b1.kind, 'updated');
  assert.equal(b1.text, '更新 2026-11-01');

  const committedOnly = { updatedAt: '', sourceCommittedAt: '2025-03-08', blobSha: 'abcdef123456' };
  const b2 = catalog.moduleVersionBadge(committedOnly);
  assert.equal(b2.kind, 'committed');
  assert.equal(b2.text, '提交 2025-03-08');

  const shaOnly = { blobSha: 'abcdef1234567890' };
  const b3 = catalog.moduleVersionBadge(shaOnly);
  assert.equal(b3.kind, 'fingerprint');
  assert.equal(b3.text, '指纹 abcdef1');

  const sha256Full = 'sha256:946a9c6be52e8dd2910af5586dcc168c322021ecd87f899197e4ccc649de0740';
  assert.equal(sha256Full.length, 71);
  const b4 = catalog.moduleVersionBadge({ blobSha: sha256Full });
  assert.equal(b4.kind, 'fingerprint');
  assert.equal(b4.text, '指纹 946a9c6');

  assert.equal(catalog.moduleVersionBadge({}).kind, 'none');

  const normalized = catalog.normalizeExternalModules([
    { id: 'ext:meta', name: '无版本模块', version: '', updatedAt: '', sourceCommittedAt: '2025-03-08', blobSha: '1234567890abcdef' },
    { id: 'ext:sha256', name: 'SHA256 指纹模块', version: '', updatedAt: '', sourceCommittedAt: '', blobSha: sha256Full },
  ]);
  assert.equal(normalized[0].sourceCommittedAt, '2025-03-08');
  assert.equal(normalized[0].blobSha, '1234567890abcdef');
  const badge = catalog.moduleVersionBadge(normalized[0]);
  assert.equal(badge.kind, 'committed');
  assert.equal(normalized[0].version, '');

  assert.equal(normalized[1].blobSha, sha256Full);
  const sha256Badge = catalog.moduleVersionBadge(normalized[1]);
  assert.equal(sha256Badge.kind, 'fingerprint');
  assert.equal(sha256Badge.text, '指纹 946a9c6');
});

test('搜索：自研与外部目录均可命中，返回结构与来源引用一致', () => {
  const ownHit = idx.search('示例');
  assert.ok(ownHit.own.length > 0);
  assert.ok(ownHit.own.every((item) => JSON.stringify(item).includes('示例')));

  const extHit = idx.search('社区');
  assert.ok(extHit.external.length > 0);
  assert.ok(extHit.external.every((item) => String(item.name).includes('社区')));

  const panel = idx.search('面板');
  assert.ok(panel.own.some((item) => item.slug === 'demo-traffic-panel'));

  const param = idx.search('可配参数');
  assert.ok(param.own.some((item) => item.slug === 'demo-adblock'));
  assert.ok(param.own.every((item) => /可配参数|参数/.test(
    [item.name, item.desc, ...(item.abilities || [])].join(' ')
  )));

  const sample = normalized.find((item) => item.author && item.id);
  assert.ok(sample);
  const singleAuthor = sample.author.split(/[,，]/)[0].trim();
  const authorResult = idx.search(singleAuthor);
  assert.ok(authorResult.authors.some((group) => group.name === singleAuthor));
});

test('owners 只返回可信关联并按 same 优先排序', () => {
  const adblock = own.find((item) => item.slug === 'demo-adblock');
  const owners = idx.owners('zhiaon:demo-adblock-alt');
  assert.ok(owners.length > 0);
  assert.ok(owners.every((entry) => entry.relation === 'same'));
  assert.ok(owners.some((entry) => entry.module === adblock && entry.relation === 'same'));
  assert.equal(idx.owners('https://evil.invalid/id').length, 0);
  assert.equal(idx.owners('').length, 0);
});

test('facts 区分 MITM、脚本与参数能力，缺失数据保守待核对', () => {
  const bySlug = Object.fromEntries(own.map((item) => [item.slug, item]));
  assert.equal(catalog.facts(bySlug['demo-adblock']).mitm, 'MITM 不需要');
  assert.equal(catalog.facts(bySlug['demo-interceptor']).mitm, 'MITM 需要');
  assert.equal(catalog.facts(bySlug['demo-proxy']).mitm, 'MITM 不涉及');
  assert.equal(catalog.facts(bySlug['demo-interceptor']).script, '含脚本');
  assert.equal(catalog.facts(bySlug['demo-adblock']).script, '不含脚本');
  assert.equal(catalog.facts(bySlug['demo-adblock']).params, '可配参数');

  const missing = catalog.facts({});
  assert.match(missing.mitm, /待核对/);
  assert.match(missing.script, /待核对/);
  assert.match(missing.params, /待核对/);

  const externalWeak = catalog.facts(normalized[0]);
  assert.match(externalWeak.mitm, /待核对/);
  assert.match(externalWeak.script, /待核对/);
  assert.match(externalWeak.params, /待核对/);
});

test('inspectConfig 只核对声明，忽略注释并拒绝 HTML/JSON/异常文本', () => {
  const valid = catalog.inspectConfig([
    '#!name = 示例',
    '[Rule]',
    'DOMAIN,ads.demo.invalid,REJECT',
    '[MITM]',
    'hostname = api.demo.invalid',
    '[Script]',
    'demo = type=http-response, pattern=^https://api\\.demo\\.invalid/v1/ads'
  ].join('\n'));
  assert.equal(valid.valid, true);
  assert.equal(valid.mitm, '含 MITM 声明');
  assert.equal(valid.script, '含脚本');
  assert.equal(valid.note, '只核对声明，不执行脚本，未验证安全性。');

  for (const bad of ['<html><body>x</body></html>', '{"a":1}', 'not a config', '']) {
    assert.equal(catalog.inspectConfig(bad).valid, false, JSON.stringify(bad));
  }

  const commentedScript = catalog.inspectConfig([
    '#!name = 示例',
    '# [Script]',
    '; [Script]',
    '// [Script]',
    '[MITM]',
    'hostname = example.invalid',
    '[Script]',
    '# demo = type=response, pattern=example',
    '; demo2 = type=request',
    '// demo3 = type=request'
  ].join('\n'));
  assert.equal(commentedScript.valid, true);
  assert.equal(commentedScript.mitm, '含 MITM 声明');
  assert.equal(commentedScript.script, '未声明脚本');

  const inlineComment = catalog.inspectConfig([
    '[Script] # 注释不是脚本规则',
    '# demo = type=response'
  ].join('\n'));
  assert.equal(inlineComment.valid, true);
  assert.equal(inlineComment.script, '未声明脚本');

  const long = catalog.inspectConfig('[MITM]\nhostname = example.invalid\n' + '#'.repeat(100001));
  assert.equal(long.valid, false);
  assert.equal(long.mitm, '未知');
  assert.equal(long.note, '只核对声明，不执行脚本，未验证安全性。');
});

test('文本清洗去除控制与双向字符，不预转义尖括号', () => {
  const [out] = catalog.normalizeExternalModules([{
    name: '\u202E<b>标题</b>\u2066\u200F\u0007',
    rawUrl: 'https://son.zhiaon.top/m/clean.sgmodule',
    description: '纯文本 <script>alert(1)</script> 说明'
  }]);
  assert.equal(out.name, '<b>标题</b>');
  assert.equal(out.description, '纯文本 <script>alert(1)</script> 说明');
  assert.equal(out.name.includes('&lt;'), false);
  assert.equal(out.description.includes('&lt;'), false);
});

test('模块查询排序按精确、前缀、含词、其他字段，再按名称', () => {
  const ext = [
    { name: 'Gamma', description: 'alpha 说明', author: '甲', id: 'zhiaon:g' },
    { name: 'Beta Alpha', description: '', author: '甲', id: 'zhiaon:ba' },
    { name: 'Alpha B', description: '', author: '甲', id: 'zhiaon:ab' },
    { name: 'Alpha A', description: '', author: '甲', id: 'zhiaon:aa' },
    { name: 'Alpha', description: '', author: '甲', id: 'zhiaon:a' }
  ];
  const mini = catalog.createIndex([], ext);
  assert.deepEqual(mini.search('').external.map((item) => item.name), ext.map((item) => item.name));
  assert.deepEqual(
    mini.search('alpha').external.map((item) => item.name),
    ['Alpha', 'Alpha A', 'Alpha B', 'Beta Alpha', 'Gamma']
  );
});

test('多源同名、分片、旧收藏与关联均按稳定 ID 解析', async () => {
  const calls = [];
  const shards = [{ sourceId: 'kolaflow', sourceType: 'official', count: 1 },
    { sourceId: 'a', part: 1, count: 1 }, { sourceId: 'a', part: 2, count: 1 }, { sourceId: 'b', count: 1 }];
  const list = await catalog.loadCatalog(async path => {
    calls.push(path);
    if (path === '/catalog/index') return { schemaVersion: 1, shards, legacyAliases: { 'zhiaon:old': 'a:2' } };
    const sourceId = path.includes('/a?') ? 'a' : 'b';
    const id = sourceId + ':' + path.at(-1);
    return { v: 1, sourceId, fields: ['sourceId', 'id', 'name', 'rawUrl', 'reviewStatus', 'author'],
      rows: [[sourceId, id, '同名', 'https://raw.githubusercontent.com/example/demo/main/a.sgmodule', 'approved', '作者']] };
  });
  assert.deepEqual(calls, ['/catalog/index', '/catalog/sources/a?part=1', '/catalog/sources/a?part=2', '/catalog/sources/b']);
  const own = [{ name: '自研', externalVersions: [{ id: 'zhiaon:old', relation: 'related' }] }];
  const index = catalog.createIndex(own, catalog.normalizeExternalModules(list));
  assert.equal(index.externalById.get('zhiaon:old').id, 'a:2');
  assert.equal(index.owners('a:2')[0].relation, 'related');
  assert.equal(index.owners('b:b').length, 0);
  assert.equal(list[0].author, '作者');
});

test('分片失败、来源错配、重复 ID 或未审核条目不得成为可安装目录', async () => {
  const item = { id: 'demo:a', sourceId: 'demo', rawUrl: 'https://raw.githubusercontent.com/example/demo/main/a.sgmodule', reviewStatus: 'approved' };
  for (const extra of [{ id: 'other:a' }, { reviewStatus: 'pending' }, { status: 'removed' },
    { rawUrl: 'https://raw.githubusercontent.com@evil.test/a/b/main/x' }, { rawUrl: 'https://example.org/module' }]) {
    assert.equal(catalog.normalizeExternalModules([{ ...item, ...extra }])[0].id, undefined);
  }
  assert.ok(catalog.normalizeExternalModules([item, item]).every(x => !x.id));
  await assert.rejects(catalog.loadCatalog(async path => {
    if (path === '/catalog/index') return { schemaVersion: 1, shards: [{ sourceId: 'demo', count: 1 }] };
    throw Error('offline');
  }), /offline/);
});

test('阶段 2：保留合法 riskFlags，输出安全风险徽章并按同 App 分组折叠（自研优先）', () => {
  const normalized = catalog.normalizeExternalModules([
    {
      id: 'demo:a',
      sourceId: 'demo',
      name: '示例解锁',
      rawUrl: 'https://raw.githubusercontent.com/example/demo/main/a.sgmodule',
      reviewStatus: 'approved',
      riskFlags: ['mitm_decrypt', 'cookie_capture', 'unlock', 'unlock', 'BAD FLAG!', 'unknown_flag']
    }
  ]);
  assert.deepEqual(Array.from(normalized[0].riskFlags), ['mitm_decrypt', 'cookie_capture', 'unlock', 'unknown_flag']);

  const badges = Array.from(catalog.riskBadgesOf(normalized[0]));
  assert.deepEqual(badges.map((b) => b.flag), ['mitm_decrypt', 'cookie_capture', 'unlock']);
  assert.equal(badges.find((b) => b.flag === 'cookie_capture').level, 'warn');
  assert.equal(badges.find((b) => b.flag === 'unlock').level, 'warn');
  assert.deepEqual(Array.from(catalog.riskBadgesOf({})), []);

  assert.equal(catalog.canonicalAppId('示例应用去广告 v1.2.3（测试）'), '示例应用');
  assert.equal(catalog.canonicalAppId('示例应用 净化 增强'), '示例应用');
  assert.equal(catalog.canonicalAppId('DemoApp AdBlock'), 'demoapp');

  const groups = Array.from(catalog.groupCatalogVariants([
    { id: 'tp:old', sourceType: 'third_party', name: '示例应用净化', updatedAt: '2026-11-01' },
    { id: 'tp:new', sourceType: 'third_party', name: '示例应用去广告 v2.0', updatedAt: '2026-12-20' },
    { id: 'kolaflow:demo', sourceType: 'official', name: '示例应用去广告', updatedAt: '2026-12-01' }
  ]));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].canonicalAppId, '示例应用');
  assert.equal(groups[0].primary.id, 'kolaflow:demo');
  assert.deepEqual(Array.from(groups[0].variants).map((v) => v.id), ['kolaflow:demo', 'tp:new', 'tp:old']);
});

test('live catalog pins shards and feed to one manifest and rejects a generation switch', async () => {
  const digest='a'.repeat(64), sha='b'.repeat(64);
  const requests=[];
  const index={schemaVersion:1,snapshotVersion:'snap-1',manifestDigest:digest,generation:4,
    shards:[{sourceId:'demo',count:1,sha256:sha}],metaFiles:Object.fromEntries(['status.json','changelog.json','authors.json','module-notes.json','dead-links.json'].map(f=>[f,sha]))};
  const page={v:1,sourceId:'demo',fields:['sourceId','id','name','rawUrl','reviewStatus'],
    rows:[['demo','demo:a','A','https://raw.githubusercontent.com/demo/repo/main/a.sgmodule','approved']]};
  const get=async (url,expected)=>{
    requests.push([url,expected]);
    if(url==='/catalog/index')return index;
    if(url.startsWith('/catalog/sources/'))return page;
    if(url.startsWith('/catalog/meta/'))return {};
    if(url==='/catalog/version')return {manifestDigest:digest,generation:4};
    throw Error('unexpected');
  };
  const list=await catalog.loadCatalog(get);
  assert.equal(list.catalogVersion.generation,4);
  assert.deepEqual(requests[1],['/catalog/sources/demo?digest='+digest,sha]);
  assert.equal(Object.keys(list.catalogMeta).length,5);
  assert.ok(requests.filter(([url])=>url.startsWith('/catalog/meta/')).every(([,expected])=>expected===sha));
  const degraded=await catalog.loadCatalog(async (url,v)=>url.includes('/catalog/meta/')?Promise.reject(Error('offline')):get(url,v));
  assert.equal(degraded.length,1);assert.equal(degraded.catalogMetaUnavailable,true);assert.equal(degraded.catalogMeta,undefined);
  await assert.rejects(catalog.loadCatalog(async (url,v)=>url==='/catalog/version'?{manifestDigest:digest,generation:5}:get(url,v)),/generation changed/);
});

test('完整 ID 和别名可查，标识中的单词不作为能力或作者检索依据', () => {
  const light = {
    id: 'demo:no-mitm', name: '轻量模块', description: '未含 MITM', author: '甲',
    moduleAliases: ['mirror:script-mitm'], legacyIds: ['zhiaon:MITM'],
  };
  const enabled = { id: 'demo:enabled', name: '需要模块', description: '需要 MITM', author: '乙' };
  const held = { id: 'demo:hold', name: '暂缓', provenanceStatus: 'converted-hold', moduleAliases: ['mirror:held'] };
  const mini = catalog.createIndex([], [light, enabled, held]);
  assert.deepEqual(Array.from(mini.search('MITM').external, x => x.id), [enabled.id]);
  assert.deepEqual(Array.from(mini.search('MITM').authors, x => x.name), ['乙']);
  for (const id of ['demo:no-mitm', 'mirror:script-mitm', 'zhiaon:MITM']) {
    assert.deepEqual(Array.from(mini.search(' ' + id + ' ').external, x => x.id), [light.id]);
    assert.deepEqual(Array.from(mini.search(id).authors, x => x.name), ['甲']);
  }
  assert.equal(mini.search('mirror:held').external.length, 0);
  assert.equal(mini.search('demo:hold').external.length, 0);
});

test('bundle 与 meta-bundle 快速路径仅发起 4 次请求并保持撤销、别名、来源状态与暂缓一致', async () => {
  const digest = 'a'.repeat(64);
  const bundleSha = 'b'.repeat(64);
  const metaBundleSha = 'c'.repeat(64);
  const calls = [];
  const fields = ['sourceId', 'id', 'name', 'rawUrl', 'reviewStatus'];
  const index = {
    schemaVersion: 1,
    snapshotVersion: 'snap-bundle',
    manifestDigest: digest,
    generation: 12,
    bundleSha256: bundleSha,
    metaBundleSha256: metaBundleSha,
    shards: [
      { sourceId: 'kolaflow', sourceType: 'official', count: 1 },
      { sourceId: 'empty', count: 0 },
      { sourceId: 'srca', part: 1, count: 2, sha256: 'd'.repeat(64) },
      { sourceId: 'srcb', count: 2, sha256: 'e'.repeat(64) },
    ],
    revokedModuleIds: ['srca:revoked'],
    moduleAliases: { 'srca:old': 'srcb:target' },
    heldModuleIds: ['srcb:held'],
    metaFiles: Object.fromEntries(
      ['status.json', 'changelog.json', 'authors.json', 'module-notes.json', 'dead-links.json', 'aliases.json', 'provenance.json']
        .map(f => [f, 'f'.repeat(64)])
    ),
  };
  const bundle = {
    v: 1,
    shards: [
      {
        v: 1, sourceId: 'srca', part: 1, fields,
        rows: [
          ['srca', 'srca:revoked', '已撤销', 'https://raw.githubusercontent.com/o/r/main/r.sgmodule', 'approved'],
          ['srca', 'srca:old', '旧别名', 'https://raw.githubusercontent.com/o/r/main/o.sgmodule', 'approved'],
        ],
      },
      {
        v: 1, sourceId: 'srcb', fields,
        rows: [
          ['srcb', 'srcb:target', '目标', 'https://raw.githubusercontent.com/o/r/main/t.sgmodule', 'approved'],
          ['srcb', 'srcb:held', '暂缓', 'https://raw.githubusercontent.com/o/r/main/h.sgmodule', 'approved'],
        ],
      },
    ],
  };
  const metaBundle = {
    v: 1,
    files: {
      'status.json': { catalog: { totalModules: 2 } },
      'changelog.json': { events: [] },
      'authors.json': { authors: {} },
      'module-notes.json': { notes: {} },
      'dead-links.json': { deadUrls: [] },
      'aliases.json': { aliases: {} },
      'provenance.json': { sources: { srcb: { provenanceStatus: 'verified' } } },
    },
  };
  const get = async (url, expected) => {
    calls.push([url, expected]);
    if (url === '/catalog/index') return index;
    if (url === '/catalog/bundle?digest=' + digest) return bundle;
    if (url === '/catalog/meta-bundle?digest=' + digest) return metaBundle;
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 12 };
    throw Error('unexpected url: ' + url);
  };
  const list = await catalog.loadCatalog(get);
  assert.equal(calls.length, 4);
  assert.deepEqual(calls.map(([u]) => u), [
    '/catalog/index',
    '/catalog/bundle?digest=' + digest,
    '/catalog/meta-bundle?digest=' + digest,
    '/catalog/version',
  ]);
  assert.equal(calls[1][1], bundleSha);
  assert.equal(calls[2][1], metaBundleSha);
  assert.deepEqual(Array.from(list, x => x.id), ['srcb:target', 'srcb:held']);
  assert.deepEqual(Array.from(list[0].moduleAliases), ['srca:old']);
  assert.equal(list[0].provenanceStatus, 'verified');
  assert.equal(list[1].provenanceStatus, 'converted-hold');
  assert.equal(Object.keys(list.catalogMeta).length, 7);
  assert.equal(list.catalogMetaUnavailable, undefined);
});

test('bundle 分片省略 v 字段时与 data_candidate.py 契约一致可正常加载，非法 v 仍拒绝', async () => {
  const digest = 'a'.repeat(64);
  const sha = 'b'.repeat(64);
  const index = {
    schemaVersion: 1,
    manifestDigest: digest,
    generation: 2,
    bundleSha256: sha,
    shards: [{ sourceId: 'demo', part: 1, count: 1, sha256: sha }],
  };
  const fields = ['sourceId', 'id', 'name', 'rawUrl', 'reviewStatus'];
  const validBundleNoV = {
    v: 1,
    snapshotVersion: 'snap-live',
    shards: [{
      sourceId: 'demo',
      part: 1,
      fields,
      rows: [['demo', 'demo:a', 'A', 'https://raw.githubusercontent.com/demo/repo/main/a.sgmodule', 'approved']],
    }],
  };
  const list = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') return index;
    if (url.startsWith('/catalog/bundle')) return validBundleNoV;
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 2 };
    throw Error('unexpected url: ' + url);
  });
  assert.deepEqual(Array.from(list, x => x.id), ['demo:a']);

  const badShardV = {
    v: 1,
    snapshotVersion: 'snap-live',
    shards: [{
      v: 2,
      sourceId: 'demo',
      part: 1,
      fields,
      rows: [['demo', 'demo:a', 'A', 'https://raw.githubusercontent.com/demo/repo/main/a.sgmodule', 'approved']],
    }],
  };
  await assert.rejects(catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') return index;
    if (url.startsWith('/catalog/bundle')) return badShardV;
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 2 };
    throw Error('unexpected url: ' + url);
  }), /invalid shard/);
});

test('bundle 畸形或校验失败时 fail closed，不静默回退到分片请求', async () => {
  const digest = 'a'.repeat(64);
  const sha = 'b'.repeat(64);
  const index = {
    schemaVersion: 1,
    manifestDigest: digest,
    generation: 3,
    bundleSha256: sha,
    shards: [{ sourceId: 'demo', part: 1, count: 1, sha256: sha }],
  };
  const badBundles = [
    { v: 2, shards: [] },
    { v: 1, shards: [] },
    { v: 1, shards: [{ v: 1, sourceId: 'other', part: 1, fields: ['sourceId'], rows: [['other']] }] },
    { v: 1, shards: [{ v: 1, sourceId: 'demo', part: 2, fields: ['sourceId'], rows: [['demo']] }] },
    { v: 1, shards: [{ v: 1, sourceId: 'demo', part: 1, fields: ['sourceId'], rows: [] }] },
  ];
  for (const bad of badBundles) {
    const calls = [];
    await assert.rejects(catalog.loadCatalog(async (url) => {
      calls.push(url);
      if (url === '/catalog/index') return index;
      if (url.startsWith('/catalog/bundle')) return bad;
      if (url.startsWith('/catalog/sources/')) throw Error('must not fallback');
      if (url === '/catalog/version') return { manifestDigest: digest, generation: 3 };
      return {};
    }));
    assert.ok(calls.every(u => !u.startsWith('/catalog/sources/')), JSON.stringify(calls));
  }
});

test('meta-bundle 失败或残缺时回退逐文件 /catalog/meta/*，且不否决有效模块', async () => {
  const digest = 'a'.repeat(64);
  const sha = 'b'.repeat(64);
  const metaFiles = Object.fromEntries(
    ['status.json', 'changelog.json', 'authors.json', 'module-notes.json', 'dead-links.json'].map(f => [f, sha])
  );
  const index = {
    schemaVersion: 1,
    manifestDigest: digest,
    generation: 5,
    bundleSha256: sha,
    metaBundleSha256: sha,
    shards: [{ sourceId: 'demo', count: 1, sha256: sha }],
    metaFiles,
  };
  const bundle = {
    v: 1,
    shards: [{
      v: 1, sourceId: 'demo', fields: ['sourceId', 'id', 'name', 'rawUrl', 'reviewStatus'],
      rows: [['demo', 'demo:a', 'A', 'https://raw.githubusercontent.com/demo/repo/main/a.sgmodule', 'approved']],
    }],
  };
  const calls = [];
  const list = await catalog.loadCatalog(async (url) => {
    calls.push(url);
    if (url === '/catalog/index') return index;
    if (url.startsWith('/catalog/bundle')) return bundle;
    if (url.startsWith('/catalog/meta-bundle')) throw Error('meta bundle 503');
    if (url.startsWith('/catalog/meta/')) return { ok: true };
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 5 };
    throw Error('unexpected: ' + url);
  });
  assert.equal(list.length, 1);
  assert.equal(list.catalogMetaUnavailable, undefined);
  assert.equal(Object.keys(list.catalogMeta).length, 5);
  assert.equal(calls.filter(u => u.startsWith('/catalog/meta/')).length, 5);

  const partialCalls = [];
  const list2 = await catalog.loadCatalog(async (url) => {
    partialCalls.push(url);
    if (url === '/catalog/index') return index;
    if (url.startsWith('/catalog/bundle')) return bundle;
    if (url.startsWith('/catalog/meta-bundle')) return { v: 1, files: { 'status.json': {} } };
    if (url.startsWith('/catalog/meta/')) return { ok: true };
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 5 };
    throw Error('unexpected: ' + url);
  });
  assert.equal(list2.length, 1);
  assert.equal(Object.keys(list2.catalogMeta).length, 5);
  assert.equal(partialCalls.filter(u => u.startsWith('/catalog/meta/')).length, 5);
});

test('缺少 bundleSha256 时保持原有 /catalog/sources/* 并发分片回退路径', async () => {
  const digest = 'a'.repeat(64);
  const sha = 'b'.repeat(64);
  const calls = [];
  const index = {
    schemaVersion: 1,
    manifestDigest: digest,
    generation: 6,
    shards: [{ sourceId: 'demo', count: 1, sha256: sha }],
    metaFiles: Object.fromEntries(
      ['status.json', 'changelog.json', 'authors.json', 'module-notes.json', 'dead-links.json'].map(f => [f, sha])
    ),
  };
  const page = {
    v: 1, sourceId: 'demo', fields: ['sourceId', 'id', 'name', 'rawUrl', 'reviewStatus'],
    rows: [['demo', 'demo:a', 'A', 'https://raw.githubusercontent.com/demo/repo/main/a.sgmodule', 'approved']],
  };
  const list = await catalog.loadCatalog(async (url) => {
    calls.push(url);
    if (url === '/catalog/index') return index;
    if (url.startsWith('/catalog/sources/')) return page;
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 6 };
    throw Error('unexpected: ' + url);
  });
  assert.equal(list.length, 1);
  assert.ok(calls.includes('/catalog/sources/demo?digest=' + digest));
  assert.ok(calls.every(u => !u.startsWith('/catalog/bundle')));

  for (const badDigest of ['not-a-sha256', 'A'.repeat(64), '1234', 42]) {
    await assert.rejects(
      catalog.loadCatalog(async (url) => {
        if (url === '/catalog/index') return { ...index, bundleSha256: badDigest };
        if (url.startsWith('/catalog/sources/')) throw Error('must not fallback');
        return {};
      }),
      /invalid bundle digest/,
    );
  }
});

test('isTrustedIconUrl 仅放行可信图床 HTTPS 图标，拒绝凭据/端口/穿越/非白名单', () => {
  const allowed = [
    'https://raw.githubusercontent.com/o/r/main/icon.png',
    'https://is1-ssl.mzstatic.com/image/thumb/Purple116/v4/a.png',
    'https://avatars.githubusercontent.com/u/1234?s=80',
    'https://cdn.jsdelivr.net/gh/o/r@main/icon.webp',
    'https://fastly.jsdelivr.net/gh/o/r@main/icon.svg',
    'https://gcore.jsdelivr.net/gh/o/r@main/icon.ico',
  ];
  for (const url of allowed) assert.equal(catalog.isTrustedIconUrl(url), true, url);
  const rejected = [
    'http://raw.githubusercontent.com/o/r/main/icon.png',
    'https://raw.githubusercontent.com:443/o/r/main/icon.png',
    'https://user@raw.githubusercontent.com/o/r/main/icon.png',
    'https://user:pass@raw.githubusercontent.com/o/r/main/icon.png',
    'https://evil.example/icon.png',
    'https://raw.githubusercontent.com.evil.example/icon.png',
    'https://raw.githubusercontent.com/o/r/../icon.png',
    'https://raw.githubusercontent.com/o/r/%2e%2e/icon.png',
    'https://raw.githubusercontent.com/',
    'https://raw.githubusercontent.com',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    'https://raw.githubusercontent.com/o/r/main/icon.png\nX',
    ' https://raw.githubusercontent.com/o/r/main/icon.png',
    'https://raw.githubusercontent.com/' + 'a'.repeat(520) + '.png',
    '',
    null,
    42,
  ];
  for (const url of rejected) assert.equal(catalog.isTrustedIconUrl(url), false, String(url));
});

test('defaultSemanticIcon 按分类/能力确定性映射，未知模块回落 package', () => {
  const cases = [
    [{ categoryId: 'adblock', category: '广告拦截' }, 'shield-lock', 'green'],
    [{ categoryId: 'purify', category: '界面净化' }, 'sparkles', 'teal'],
    [{ categoryId: 'network', category: '网络优化' }, 'world', 'plum'],
    [{ categoryId: 'privacy', category: '隐私保护' }, 'lock', 'teal'],
    [{ categoryId: 'enhance', category: '功能增强' }, 'code', 'teal'],
    [{ category: '应用解锁' }, 'key', 'amber'],
    [{ category: '流媒体' }, 'player-play', 'plum'],
    [{ category: 'Apple 服务' }, 'brand-apple', 'blue'],
    [{ category: '字幕翻译' }, 'message-circle', 'blue'],
    [{ categoryId: 'utility', capabilities: ['Panel'] }, 'chart-bar', 'blue'],
    [{ categoryId: 'utility', capabilities: ['Script'] }, 'code', 'teal'],
    [{ categoryId: 'utility', name: '某视频去广告脚本' }, 'shield-lock', 'green'],
    [{ categoryId: 'utility', name: '未知工具' }, 'package', 'teal'],
    [{}, 'package', 'teal'],
  ];
  for (const [item, iconId, iconTone] of cases) {
    const resolved = catalog.defaultSemanticIcon(item);
    assert.equal(resolved.iconId, iconId, JSON.stringify(item));
    assert.equal(resolved.iconTone, iconTone, JSON.stringify(item));
  }
});

test('resolveModuleIcon 优先级：图标映射 > 条目字段 > 语义兜底，非法值被丢弃', () => {
  const item = {
    id: 'demo:a',
    name: 'A',
    icon: 'https://avatars.githubusercontent.com/u/2?s=80',
    iconId: 'lock',
    iconTone: 'teal',
  };
  let resolved = catalog.resolveModuleIcon(item);
  assert.equal(resolved.icon, item.icon);
  assert.equal(resolved.iconId, 'lock');
  assert.equal(resolved.iconTone, 'teal');

  resolved = catalog.resolveModuleIcon(item, {
    'demo:a': { u: 'https://cdn.jsdelivr.net/gh/o/r@main/a.png', i: 'key', t: 'amber' },
  });
  assert.equal(resolved.icon, 'https://cdn.jsdelivr.net/gh/o/r@main/a.png');
  assert.equal(resolved.iconId, 'key');
  assert.equal(resolved.iconTone, 'amber');

  resolved = catalog.resolveModuleIcon(item, {
    'demo:a': { u: 'javascript:alert(1)', i: 'not-allowed', t: 'pink' },
  });
  assert.equal(resolved.icon, item.icon);
  assert.equal(resolved.iconId, 'lock');
  assert.equal(resolved.iconTone, 'teal');

  resolved = catalog.resolveModuleIcon({ id: 'demo:b', categoryId: 'adblock' }, { 'demo:b': { i: 'sparkles', t: 'amber' } });
  assert.equal(resolved.icon, '');
  assert.equal(resolved.iconId, 'sparkles');
  assert.equal(resolved.iconTone, 'amber');
});

test('loadCatalog 读取 module-icons.json 并挂载图标字段，缺失时保持向后兼容', async () => {
  const digest = 'a'.repeat(64);
  const sha = 'b'.repeat(64);
  const files = ['status.json', 'changelog.json', 'authors.json', 'module-notes.json', 'dead-links.json'];
  const metaFiles = Object.fromEntries([...files, 'module-icons.json'].map(f => [f, sha]));
  const fields = ['sourceId', 'id', 'name', 'rawUrl', 'reviewStatus', 'categoryId', 'capabilities'];
  const page = {
    v: 1, sourceId: 'demo', fields,
    rows: [
      ['demo', 'demo:a', 'A', 'https://raw.githubusercontent.com/demo/repo/main/a.sgmodule', 'approved', 'adblock', ['Panel']],
      ['demo', 'demo:b', 'B', 'https://raw.githubusercontent.com/demo/repo/main/b.sgmodule', 'approved', 'utility', []],
      ['demo', 'demo:c', 'C', 'https://raw.githubusercontent.com/demo/repo/main/c.sgmodule', 'approved', 'enhance', ['Script']],
    ],
  };
  const iconsDoc = {
    schemaVersion: 1,
    icons: {
      'demo:a': { u: 'https://raw.githubusercontent.com/demo/repo/main/a.png', i: 'key', t: 'amber' },
      'demo:b': { u: 'http://evil.example/x.png', i: 'nope', t: 'pink' },
      'demo:c': { u: 'https://evil.example/x.png' },
    },
  };
  const index = {
    schemaVersion: 1, manifestDigest: digest, generation: 3,
    categories: [
      { id: 'adblock', label: '广告拦截' },
      { id: 'utility', label: '工具辅助' },
      { id: 'enhance', label: '功能增强' },
    ],
    shards: [{ sourceId: 'demo', count: 3, sha256: sha }], metaFiles,
  };
  const get = async (url) => {
    if (url === '/catalog/index') return index;
    if (url.startsWith('/catalog/sources/')) return page;
    if (url === '/catalog/meta/module-icons.json?digest=' + digest) return iconsDoc;
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 3 };
    throw Error('unexpected: ' + url);
  };
  const list = await catalog.loadCatalog(get);
  const byId = Object.fromEntries(list.map(item => [item.id, item]));
  assert.equal(byId['demo:a'].icon, 'https://raw.githubusercontent.com/demo/repo/main/a.png');
  assert.equal(byId['demo:a'].iconId, 'key');
  assert.equal(byId['demo:a'].iconTone, 'amber');
  assert.equal(byId['demo:b'].icon, undefined);
  assert.equal(byId['demo:b'].iconId, 'package');
  assert.equal(byId['demo:b'].iconTone, 'teal');
  assert.equal(byId['demo:c'].icon, undefined);
  assert.equal(byId['demo:c'].iconId, 'code');
  assert.equal(byId['demo:c'].iconTone, 'teal');
  assert.equal(list.catalogMeta['module-icons.json'], iconsDoc);
  assert.equal(list.catalogMetaUnavailable, undefined);

  // 旧快照缺少 module-icons.json：仍加载成功并回落语义图标，不触发 catalogMetaUnavailable。
  const legacyMetaFiles = Object.fromEntries(files.map(f => [f, sha]));
  const legacyList = await catalog.loadCatalog(async (url) => {
    if (url === '/catalog/index') return { ...index, metaFiles: legacyMetaFiles };
    if (url.startsWith('/catalog/sources/')) return page;
    if (url.startsWith('/catalog/meta/')) return {};
    if (url === '/catalog/version') return { manifestDigest: digest, generation: 3 };
    throw Error('unexpected: ' + url);
  });
  assert.equal(legacyList.find(item => item.id === 'demo:a').iconId, 'shield-lock');
  assert.equal(legacyList.find(item => item.id === 'demo:a').icon, undefined);
  assert.equal(Object.keys(legacyList.catalogMeta).length, 5);
});

test('normalizeExternalModules fromCache 保留并校验图标字段，非缓存路径忽略注入图标', () => {
  const row = {
    sourceId: 'demo', id: 'demo:a', name: 'A',
    rawUrl: 'https://raw.githubusercontent.com/demo/repo/main/a.sgmodule',
    reviewStatus: 'approved',
    icon: 'https://raw.githubusercontent.com/demo/repo/main/a.png',
    iconId: 'shield-lock', iconTone: 'green',
  };
  const [fresh] = catalog.normalizeExternalModules([row]);
  assert.equal('icon' in fresh, false);
  assert.equal('iconId' in fresh, false);
  assert.equal('iconTone' in fresh, false);

  const [cached] = catalog.normalizeExternalModules([row], { fromCache: true });
  assert.equal(cached.icon, row.icon);
  assert.equal(cached.iconId, 'shield-lock');
  assert.equal(cached.iconTone, 'green');

  const [bad] = catalog.normalizeExternalModules([{
    ...row, icon: 'https://evil.example/a.png', iconId: 'not-real', iconTone: 'pink',
  }], { fromCache: true });
  assert.equal('icon' in bad, false);
  assert.equal('iconId' in bad, false);
  assert.equal('iconTone' in bad, false);
});

test('模块图标渲染回归：explore/app/updates 使用语义 SVG + 图片加载成功隐藏底层图标', () => {
  const explore = fs.readFileSync(path.join(root, 'miniapp', 'explore.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'miniapp', 'app.js'), 'utf8');
  const updates = fs.readFileSync(path.join(root, 'miniapp', 'catalog-updates.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'miniapp', 'tide.css'), 'utf8');
  assert.ok(explore.includes('resolveModuleIcon') && explore.includes('tide-extpic-svg'));
  assert.ok(explore.includes('has-icon-img') && explore.includes('addEventListener(\'load\''));
  assert.ok(app.includes('extModuleIconMarkup') && app.includes('data-ext-icon-image'));
  assert.ok(app.includes('syncModuleIconsFromFeed') && app.includes('__KolaFlowModuleIcons'));
  assert.ok(!app.includes('${extAvatar(x)}') && !app.includes('${extAvatar(item)}'));
  assert.ok(updates.includes('resolveModuleIcon') && updates.includes('data-home-fallback-icon'));
  assert.ok(!updates.includes('tide-monogram'));
  assert.ok(css.includes('.tide-extpic.has-icon-img > .tide-extpic-svg { opacity: 0; }'));
  assert.ok(css.includes('.tide-extpic img, .ext-avatar.is-module-icon img { position: absolute; inset: 0;'));
});
