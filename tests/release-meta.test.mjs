// R2-D：公开演示的版本元数据与集成产物保持同一事实源，并校验资源缓存键。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const here = path.dirname(url.fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const miniappDir = path.join(root, 'miniapp');
const read = (name) => fs.readFileSync(path.join(miniappDir, name), 'utf8');
const readJSON = (name) => JSON.parse(read(name));
const sha12 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);

test('app-meta.json 与兼容 modules-data.js 的版本和日志完全一致', () => {
  const meta = readJSON('app-meta.json');
  const legacy = read('modules-data.js');
  const versions = [...legacy.matchAll(/^window\.APP_VERSION = (.+);$/gm)];
  const changelogs = [...legacy.matchAll(/^window\.APP_CHANGELOG = (.+);$/gm)];
  assert.equal(versions.length, 1, 'APP_VERSION 必须恰好声明一次');
  assert.equal(changelogs.length, 1, 'APP_CHANGELOG 必须恰好声明一次');
  const appVersion = JSON.parse(versions[0][1]);
  const appChangelog = JSON.parse(changelogs[0][1]);
  assert.equal(appVersion, meta.version);
  assert.deepEqual(appChangelog, meta.changelog);
  assert.match(meta.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Array.isArray(meta.changelog) && meta.changelog.length > 0);
  assert.equal(meta.changelog[0].version, meta.version, '最新日志必须对应当前版本');
  const seen = new Set();
  for (const entry of meta.changelog) {
    assert.match(entry.version, /^\d+\.\d+\.\d+$/);
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(Array.isArray(entry.items) && entry.items.length > 0);
    assert.ok(entry.items.every((item) => typeof item === 'string' && item.trim().length > 0));
    assert.ok(!seen.has(entry.version), `日志版本重复：${entry.version}`);
    seen.add(entry.version);
  }
});

test('公开演示元数据保持合成样例且不携带私仓标识', () => {
  const meta = readJSON('app-meta.json');
  assert.deepEqual(Object.keys(meta).sort(), ['changelog', 'installBase', 'links', 'schemaVersion', 'version']);
  assert.equal(meta.schemaVersion, 1);
  assert.equal(meta.installBase, 'https://miniapp.example.invalid');
  assert.deepEqual(Object.keys(meta.links).sort(), ['bot', 'channel', 'channel_id', 'group', 'group_id']);
  assert.equal(meta.links.group, '');
  assert.equal(meta.links.channel, '');
  assert.equal(meta.links.group_id, '');
  assert.equal(meta.links.channel_id, '');
  assert.match(meta.links.bot, /^https:\/\/t\.me\/kolaflow_miniapp_demo_bot$/);
  const raw = read('app-meta.json') + read('modules-data.js') + read('module-catalog.json');
  assert.doesNotMatch(raw, /kolaflow\.workers\.dev|BaiduriYe|KolaFlow-ops|t\.me\/kolaflow_bot/);
  assert.doesNotMatch(raw, /t\.me\/\+[A-Za-z0-9_-]{8,}/);
  assert.doesNotMatch(raw, /-100\d{9,}/);
});

test('index.html 引用与构建号、脚本及样式内容哈希一致', () => {
  const manifest = readJSON('release-manifest.json');
  const catalog = readJSON('module-catalog.json');
  const meta = readJSON('app-meta.json');
  assert.equal(catalog.build, manifest.build);
  const index = read('index.html');
  const legacy = read('modules-data.js');
  assert.ok(legacy.includes(`window.MODULES_BUILD = "${manifest.build}";`));
  assert.equal((index.match(/<script src="modules-data\.js\?v=([0-9A-Za-z._-]+)"/g) || []).length, 1);
  assert.ok(index.includes(`<script src="modules-data.js?v=${manifest.build}"`));

  const refs = [...index.matchAll(/(?:src|href)="\/?([A-Za-z0-9._/-]+\.(?:js|css))\?v=([0-9A-Za-z._-]+)"/g)];
  assert.ok(refs.length >= 10, 'index.html 应包含本地脚本与样式版本化引用');
  for (const [, name, version] of refs) {
    const file = path.join(miniappDir, name);
    assert.ok(fs.existsSync(file), `引用的资源不存在：${name}`);
    const expected = name === 'modules-data.js' ? manifest.build : sha12(file);
    assert.equal(version, expected, `${name} 的缓存键与内容哈希不一致`);
  }
  const artifact = manifest.artifacts.find((item) => item.path === 'miniapp/app-meta.json');
  assert.ok(artifact, 'release-manifest 应记录 app-meta.json');
  assert.equal(artifact.sha256, createHash('sha256').update(fs.readFileSync(path.join(miniappDir, 'app-meta.json'))).digest('hex'));
  assert.equal(artifact.bytes, Buffer.byteLength(read('app-meta.json')));
  assert.ok(meta.version.length > 0);
});

test('公开构建产物不包含私有管理员入口与私有集成产物', () => {
  assert.equal(fs.existsSync(path.join(miniappDir, 'admin-console.js')), false);
  const manifest = readJSON('release-manifest.json');
  const inputs = manifest.inputs.map((item) => item.path);
  const artifacts = manifest.artifacts.map((item) => item.path);
  for (const list of [inputs, artifacts]) {
    assert.ok(!list.some((name) => name.includes('admin-console')));
    assert.ok(!list.some((name) => name.includes('production') && name.includes('wrangler')));
  }
  const template = fs.readFileSync(path.join(root, 'internal', 'artifact', 'index.template.html'), 'utf8');
  assert.doesNotMatch(template, /admin-console/);
});
