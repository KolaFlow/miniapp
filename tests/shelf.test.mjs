import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SRC = fs.readFileSync(new URL('../miniapp/shelf.js', import.meta.url), 'utf8');

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map.entries()); },
    map,
  };
}

function loadShelf(storage) {
  const previous = globalThis.window;
  globalThis.window = { localStorage: storage };
  try {
    // 与测试共享同一 realm，避免跨 realm 数组原型导致 deepStrictEqual 误报。
    new vm.Script(SRC, { filename: 'shelf.js' }).runInThisContext();
    return globalThis.window.KolaShelf;
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

test('QA 书架保留独立的 qa: 命名空间并拒绝畸形标识', () => {
  const storage = memoryStorage();
  const KS = loadShelf(storage);
  const qa = KS.forUser('qa:1001');
  assert.equal(qa.setExternalFav('mirror:old', true), true);
  assert.deepEqual(KS.forUser('1001').ids('externalFavs'), []);
  assert.deepEqual(Object.keys(storage.dump()), ['kola-shelf-v1:qa:1001']);
  for (const uid of ['qa:', 'qa:Admin', 'qa:a:b', 'qa:../1001', 'qa:' + 'a'.repeat(65)]) {
    assert.equal(KS.forUser(uid).enabled, false);
  }
});

test('UID 校验与账号隔离：切换/退出不串号，禁用态同形且不写存储', () => {
  const storage = memoryStorage();
  const KS = loadShelf(storage);

  assert.equal(KS.isValidUid('1001'), true);
  assert.equal(KS.isValidUid(''), false);
  assert.equal(KS.isValidUid('../1001'), false);
  assert.equal(KS.isValidUid('1001:x'), false);

  const a = KS.forUser('1001');
  const b = KS.forUser('2002');
  const off = KS.forUser(null);
  assert.equal(a.enabled, true);
  assert.equal(off.enabled, false);
  for (const method of ['has', 'follows', 'followsAuthor', 'ids', 'snapshot', 'addHistory', 'setExternalFav', 'setModuleFollow', 'setAuthorFollow', 'clearHistory']) {
    assert.equal(typeof off[method], 'function');
  }
  assert.deepEqual(off.ids('externalFavs'), []);
  assert.equal(off.setExternalFav('zhiaon:demo', true), false);
  assert.equal(off.addHistory('zhiaon:demo', { version: '1.0.0' }), false);
  assert.deepEqual(storage.dump(), {});

  assert.equal(a.setExternalFav('zhiaon:demo', true), true);
  assert.equal(a.setModuleFollow('kolaflow:demo', true, '1.0.0', 'KolaFlow'), true);
  assert.equal(a.setAuthorFollow('  Alice   Smith ', true), true);
  assert.equal(a.addHistory('zhiaon:demo', { version: '1.0.0', author: 'Alice Smith' }), true);

  assert.equal(a.has('zhiaon:demo'), true);
  assert.equal(a.follows('kolaflow:demo'), true);
  assert.equal(a.followsAuthor('Alice Smith'), true);
  assert.deepEqual(a.ids('history'), ['zhiaon:demo']);

  // 另一个账号看不到任何记录，也不会写入同一键
  assert.equal(b.enabled, true);
  assert.equal(b.has('zhiaon:demo'), false);
  assert.equal(b.follows('kolaflow:demo'), false);
  assert.equal(b.followsAuthor('Alice Smith'), false);
  assert.deepEqual(b.ids('history'), []);
  assert.deepEqual(Object.keys(storage.dump()), ['kola-shelf-v1:1001']);

  b.setExternalFav('zhiaon:other', true);
  assert.deepEqual(Object.keys(storage.dump()).sort(), ['kola-shelf-v1:1001', 'kola-shelf-v1:2002']);
  assert.deepEqual(a.ids('externalFavs'), ['zhiaon:demo']);
  assert.deepEqual(b.ids('externalFavs'), ['zhiaon:other']);

  // 只落盘允许的字段，不含任何凭据或链接
  const raw = storage.getItem('kola-shelf-v1:1001');
  assert.equal(/initData|token|https?:\/\/|hash/i.test(raw), false);
  const saved = JSON.parse(raw);
  assert.deepEqual(Object.keys(saved).sort(), ['authors', 'externalFavs', 'following', 'history', 'v']);
  assert.deepEqual(Object.keys(saved.externalFavs[0]).sort(), ['at', 'id']);
  assert.deepEqual(Object.keys(saved.following[0]).sort(), ['at', 'author', 'id', 'version']);
  assert.deepEqual(Object.keys(saved.authors[0]).sort(), ['at', 'name']);
  assert.deepEqual(Object.keys(saved.history[0]).sort(), ['at', 'author', 'id', 'version']);
});

test('损坏数据与非法外部输入：过滤、去重、限额且不抛错', () => {
  const storage = memoryStorage();
  const KS = loadShelf(storage);

  storage.setItem('kola-shelf-v1:3003', '{broken json');
  const s = KS.forUser('3003');
  assert.equal(s.enabled, true);
  assert.deepEqual(s.ids('externalFavs'), []);
  assert.deepEqual(s.ids('history'), []);
  assert.equal(s.has('<script>'), false);

  const corrupt = {
    externalFavs: [
      'zhiaon:ok', 'zhiaon:ok', 'javascript:alert(1)', '<img src=x>', 'has space', 'zhiaon:ok2',
      { id: 'zhiaon:ok3', at: 123 }, { id: 'x'.repeat(200), at: 1 }, null, 42,
    ],
    following: [
      { id: 'kolaflow:a', version: '1.0.0', author: 'A', at: 10 },
      { id: 'kolaflow:a', version: '9.9.9', author: 'B', at: 11 },
      { id: 'bad id', version: '1', at: 12 },
      { id: 'zhiaon:b', version: 'v'.repeat(100), author: '  Bob  ', at: -5 },
    ],
    authors: [
      { name: 'Alice', at: 1 }, { name: '  alice ', at: 2 }, { name: '<b>x</b>' }, { name: '' }, 'Bob',
    ],
    history: [
      { id: 'zhiaon:old', version: '1', at: 100 },
      { id: 'zhiaon:new', version: '2', at: 300 },
      { id: 'zhiaon:old', version: '3', at: 400 },
      { id: 'bad/id', at: 500 },
    ],
  };
  storage.setItem('kola-shelf-v1:3003', JSON.stringify(corrupt));
  assert.deepEqual(s.ids('externalFavs'), ['zhiaon:ok', 'zhiaon:ok2', 'zhiaon:ok3']);
  assert.deepEqual(s.ids('following'), ['kolaflow:a', 'zhiaon:b']);
  assert.equal(s.followingVersion('kolaflow:a'), '1.0.0');
  assert.equal(s.followingVersion('zhiaon:b').length, 48);
  assert.deepEqual(s.ids('authors'), ['Alice', '<b>x</b>', 'Bob']);
  assert.equal(s.followsAuthor('ALICE'), true);
  assert.deepEqual(s.ids('history'), ['zhiaon:old', 'zhiaon:new']);

  // 超长原始数据视为损坏，不影响基础读取
  storage.setItem('kola-shelf-v1:3003', 'x'.repeat(300 * 1024));
  assert.deepEqual(s.ids('externalFavs'), []);
  assert.equal(s.setExternalFav('zhiaon:ok', true), true);
  assert.equal(s.has('zhiaon:ok'), true);

  // 配额/写入异常：不抛出，返回 false
  const failing = {
    getItem: (key) => storage.getItem(key),
    setItem: () => { throw new Error('quota'); },
  };
  const quota = KS.create({ storage: failing }).forUser('3003');
  assert.equal(quota.enabled, true);
  assert.equal(quota.setExternalFav('zhiaon:quota', true), false);
  assert.equal(quota.has('zhiaon:quota'), false);
  assert.doesNotThrow(() => quota.clearHistory());

  // 非法输入直接拒绝
  assert.equal(s.setExternalFav('<bad>', true), false);
  assert.equal(s.setModuleFollow('', true, '1', 'A'), false);
  assert.equal(s.setAuthorFollow('   ', true), false);
  assert.equal(s.addHistory('bad id', { version: '1' }), false);
  assert.equal(s.addHistory('zhiaon:ok', { version: 'v'.repeat(100), author: '\u0000'.repeat(4) }), true);
  const last = s.snapshot().history[0];
  assert.equal(last.version.length, 48);
  assert.equal(last.author, '');

  // 条数上限
  const cap = KS.forUser('5005');
  for (let i = 0; i < 210; i += 1) {
    assert.equal(cap.addHistory(`zhiaon:h${i}`, { version: '1' }), true);
    cap.setExternalFav(`zhiaon:f${i}`, true);
  }
  assert.equal(cap.ids('history').length, KS.limits.history);
  assert.equal(cap.ids('externalFavs').length, KS.limits.externalFavs);
  assert.equal(cap.ids('history')[0], 'zhiaon:h209');
});

test('模块关注版本：只用真实版本号比较，确认后清除更新', () => {
  const storage = memoryStorage();
  const KS = loadShelf(storage);
  const versions = new Map([
    ['kolaflow:a', '1.0.0'],
    ['zhiaon:b', '2.0'],
  ]);
  const s = KS.forUser('4004', { versionOf: (id) => versions.get(id) || '' });

  assert.equal(s.setModuleFollow('kolaflow:a', true, '1.0.0', 'KolaFlow'), true);
  assert.equal(s.setModuleFollow('zhiaon:b', true, '1.5', 'Bob'), true);
  assert.deepEqual(s.ids('updates'), ['zhiaon:b']);
  assert.deepEqual(s.pendingUpdate('zhiaon:b'), { from: '1.5', to: '2.0' });

  // 已经是当前版本时不算更新
  s.confirmModuleVersion('zhiaon:b', '2.0');
  assert.deepEqual(s.ids('updates'), []);

  // v 前缀归一化后版本相同不算更新
  versions.set('kolaflow:a', 'v1.0.0');
  assert.deepEqual(s.ids('updates'), []);
  versions.set('kolaflow:a', '1.2.0');
  assert.deepEqual(s.ids('updates'), ['kolaflow:a']);
  assert.deepEqual(s.pendingUpdate('kolaflow:a'), { from: '1.0.0', to: '1.2.0' });

  // 当前版本缺失时不凭同步时间制造更新
  versions.set('kolaflow:a', '');
  assert.deepEqual(s.ids('updates'), []);
  s.confirmModuleVersion('kolaflow:a', '1.2.0');
  assert.deepEqual(s.ids('updates'), []);

  // 关注、收藏、作者、历史互相独立
  s.setExternalFav('zhiaon:b', true);
  s.setAuthorFollow('Bob', true);
  s.addHistory('zhiaon:b', { version: '2.0', author: 'Bob' });
  assert.deepEqual(s.ids('following').sort(), ['kolaflow:a', 'zhiaon:b']);
  assert.deepEqual(s.ids('externalFavs'), ['zhiaon:b']);
  assert.deepEqual(s.ids('authors'), ['Bob']);
  assert.deepEqual(s.ids('history'), ['zhiaon:b']);

  // 取消关注不清除收藏与历史
  s.setModuleFollow('zhiaon:b', false);
  assert.deepEqual(s.ids('following'), ['kolaflow:a']);
  assert.equal(s.has('zhiaon:b'), true);
  assert.deepEqual(s.ids('history'), ['zhiaon:b']);
  assert.equal(s.followsAuthor('Bob'), true);
});

test('浏览历史：新到旧、去重、单独清除且不影响收藏关注', () => {
  const storage = memoryStorage();
  const KS = loadShelf(storage);
  const s = KS.forUser('6006');

  s.setExternalFav('zhiaon:keep', true);
  s.setModuleFollow('kolaflow:keep', true, '1.0.0', 'KolaFlow');
  s.setAuthorFollow('Keep Author', true);
  s.addHistory('zhiaon:one', { version: '1.0', author: 'A' });
  s.addHistory('kolaflow:two', { version: '2.0', author: 'KolaFlow' });
  s.addHistory('zhiaon:one', { version: '1.1', author: 'A' });
  assert.deepEqual(s.ids('history'), ['zhiaon:one', 'kolaflow:two']);
  assert.equal(s.snapshot().history[0].version, '1.1');

  assert.equal(s.clearHistory(), true);
  assert.deepEqual(s.ids('history'), []);
  assert.equal(s.clearHistory(), true);
  assert.equal(s.has('zhiaon:keep'), true);
  assert.deepEqual(s.ids('following'), ['kolaflow:keep']);
  assert.deepEqual(s.ids('authors'), ['Keep Author']);

  // 未验证身份不能读取或写入任何记录
  const disabled = KS.forUser('6006');
  const off = KS.forUser(null);
  assert.equal(off.enabled, false);
  assert.deepEqual(off.ids('history'), []);
  assert.equal(off.clearHistory(), false);
  assert.equal(disabled.ids('history').length, 0);
});

test('旧收藏按明确别名读取，保留未迁移记录且不在读取时写回', () => {
  const storage = memoryStorage();
  const ks = loadShelf(storage);
  const old = ks.forUser('42');
  old.setExternalFav('zhiaon:known', true);
  old.setExternalFav('zhiaon:unknown', true);
  old.setModuleFollow('zhiaon:known', true, '1', '作者');
  const before = storage.dump();
  const user = ks.forUser('42', { resolveId: id => id === 'zhiaon:known' ? 'demo:known' : id });
  assert.equal(user.has('demo:known'), true);
  assert.equal(user.follows('demo:known'), true);
  assert.deepEqual(storage.dump(), before);
  user.setExternalFav('demo:known', false);
  assert.deepEqual(user.ids('externalFavs'), ['zhiaon:unknown']);
});

test('旧镜像与规范记录折叠后，无关写入不丢失原 ID、顺序或元数据，撤销后可分别读取', () => {
  const target = 'canonical:base';
  const mirror = 'mirror:old';
  const second = 'mirror:other';
  const other = 'outside:another';
  const key = 'kola-shelf-v1:42';
  for (const ids of [[target, other, mirror], [mirror, other, target], [mirror, other, second]]) {
    const following = ids.map((id, i) => ({ id, at: 100 - i, author: '作者' + i, version: String(i + 1) }));
    const original = {
      v: 1, externalFavs: following.map(({ id, at }) => ({ id, at })), following, history: following, authors: [],
    };
    const storage = memoryStorage({ [key]: JSON.stringify(original) });
    const ks = loadShelf(storage);
    const shelf = ks.forUser('42', {
      resolveId: id => id.startsWith('mirror:') ? target : id,
      versionOf: id => id === target ? '5' : '',
    });
    assert.equal(shelf.has(mirror), true);
    assert.equal(shelf.follows(mirror), true);
    assert.equal(shelf.followingVersion(mirror), shelf.followingVersion(target));
    assert.deepEqual(shelf.pendingUpdate(mirror), { from: '1', to: '5' });
    for (const kind of ['externalFavs', 'following', 'history']) {
      assert.deepEqual(shelf.ids(kind), [target, other]);
      assert.equal(shelf.originalId(kind, target), mirror);
    }
    assert.equal(shelf.setAuthorFollow('新作者', true), true);
    const reread = ks.forUser('42').snapshot();
    for (const kind of ['externalFavs', 'following', 'history']) assert.deepEqual(reread[kind], original[kind]);

    assert.equal(shelf.addHistory(target, { version: '5', author: '规范作者' }), true);
    const viewed = ks.forUser('42').snapshot();
    assert.deepEqual(viewed.externalFavs, original.externalFavs);
    assert.deepEqual(viewed.following, original.following);
    assert.equal(viewed.history[0].id, target);
    assert.deepEqual(viewed.history.slice(1), original.history.filter(x => x.id !== target));

    // 用户明确取消整个可见条目后，解除映射不能让镜像重新成为收藏或关注。
    assert.equal(shelf.setExternalFav(target, false), true);
    assert.equal(shelf.setModuleFollow(target, false), true);
    assert.deepEqual(ks.forUser('42').ids('externalFavs'), [other]);
    assert.deepEqual(ks.forUser('42').ids('following'), [other]);
  }
});

test('书架折叠后仍按原记录数检查存储上限，不能静默挤掉末项', () => {
  const storage = memoryStorage();
  const ks = loadShelf(storage);
  const key = 'kola-shelf-v1:42';
  const records = Array.from({ length: ks.limits.externalFavs }, (_, i) => ({ id: 'mirror:' + i, at: i + 1 }));
  storage.setItem(key, JSON.stringify({ v: 1, externalFavs: records, following: records }));
  const before = storage.dump();
  const shelf = ks.forUser('42', { resolveId: id => id.startsWith('mirror:') ? 'canonical:item' : id });
  assert.deepEqual(shelf.ids('externalFavs'), ['canonical:item']);
  assert.equal(shelf.setExternalFav('other:new', true), false);
  assert.equal(shelf.setModuleFollow('other:new', true), false);
  assert.deepEqual(storage.dump(), before);
});
