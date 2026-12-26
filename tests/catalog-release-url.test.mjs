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

const catalog = loadCore();

function makeModernEntry(id, rawUrl, overrides = {}) {
  const source = id.split(':')[0];
  return {
    id,
    sourceId: source,
    sourceName: 'Test Release Source',
    name: 'Test Module',
    rawUrl,
    reviewStatus: 'approved',
    status: 'active',
    ...overrides,
  };
}

test('normalizeExternalModules 接受 raw.githubusercontent.com 与官方 releases/latest/download/*.sgmodule', () => {
  const cases = [
    {
      id: 'ext-raw:sample',
      rawUrl: 'https://raw.githubusercontent.com/example-org/example-repo/main/modules/sample.sgmodule',
    },
    {
      id: 'tvkit:core',
      rawUrl: 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule',
    },
    {
      id: 'tvkit:rewrite',
      rawUrl: 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.Rewrite.sgmodule',
    },
    {
      id: 'tvkit:upper-ext',
      rawUrl: 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.SGMODULE',
    },
  ];

  const normalized = catalog.normalizeExternalModules(cases.map((c) => makeModernEntry(c.id, c.rawUrl)));
  assert.equal(normalized.length, cases.length);
  for (let i = 0; i < cases.length; i++) {
    assert.equal(normalized[i].id, cases[i].id, `expected accepted id for ${cases[i].rawUrl}`);
    assert.equal(normalized[i].rawUrl, cases[i].rawUrl, `expected accepted rawUrl for ${cases[i].rawUrl}`);
    assert.equal(normalized[i].source, cases[i].id.split(':')[0]);
    assert.equal(normalized[i].reviewStatus, 'approved');
  }
});

test('normalizeExternalModules 拒绝非稳定/篡改/穿越的 github-release URL', () => {
  const rejected = [
    ['tag-pinned', 'https://github.com/NSRingo/TVKit/releases/download/v4.0.0/iRingo.TVKit.sgmodule'],
    ['query-string', 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule?x=1'],
    ['fragment', 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule#frag'],
    ['non-sgmodule', 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.plugin'],
    ['bare-ext', 'https://github.com/NSRingo/TVKit/releases/latest/download/.sgmodule'],
    ['dotdot-owner', 'https://github.com/../TVKit/releases/latest/download/iRingo.TVKit.sgmodule'],
    ['dotdot-repo', 'https://github.com/NSRingo/../releases/latest/download/iRingo.TVKit.sgmodule'],
    ['dotdot-asset-prefix', 'https://github.com/NSRingo/TVKit/releases/latest/download/../iRingo.TVKit.sgmodule'],
    ['encoded-dotdot', 'https://github.com/NSRingo/TVKit/releases/latest/download/%2e%2e.sgmodule'],
    ['encoded-dotdot-segment', 'https://github.com/NSRingo/%2e%2e/releases/latest/download/iRingo.TVKit.sgmodule'],
    ['nested-path', 'https://github.com/NSRingo/TVKit/releases/latest/download/a/b.sgmodule'],
    ['encoded-slash', 'https://github.com/NSRingo/TVKit/releases/latest/download/a%2fb.sgmodule'],
    ['encoded-backslash', 'https://github.com/NSRingo/TVKit/releases/latest/download/a%5cb.sgmodule'],
    ['http-downgrade', 'http://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule'],
    ['foreign-host', 'https://evil.example/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule'],
    ['subdomain-spoof', 'https://github.com.evil.example/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule'],
    ['backslash', 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo\\TVKit.sgmodule'],
    ['raw-dotdot', 'https://raw.githubusercontent.com/NSRingo/TVKit/main/../secret.sgmodule'],
    ['raw-encoded-dotdot', 'https://raw.githubusercontent.com/NSRingo/TVKit/main/%2e%2e/secret.sgmodule'],
    ['raw-query', 'https://raw.githubusercontent.com/NSRingo/TVKit/main/a.sgmodule?x=1'],
    ['raw-fragment', 'https://raw.githubusercontent.com/NSRingo/TVKit/main/a.sgmodule#frag'],
    ['raw-backslash', 'https://raw.githubusercontent.com/NSRingo/TVKit/main/a\\b.sgmodule'],
  ];

  const input = rejected.map(([slug, rawUrl]) => makeModernEntry(`tvkit:${slug}`, rawUrl));
  const normalized = catalog.normalizeExternalModules(input);
  assert.equal(normalized.length, rejected.length);
  for (let i = 0; i < rejected.length; i++) {
    const [label, rawUrl] = rejected[i];
    assert.equal(normalized[i].id, undefined, `${label} should drop id for ${rawUrl}`);
    assert.equal(normalized[i].rawUrl, undefined, `${label} should drop rawUrl for ${rawUrl}`);
    assert.equal(normalized[i].source, 'zhiaon', `${label} should fall back to untrusted source`);
  }
});

test('normalizeExternalModules 对 github-release URL 仍强制 reviewStatus 与 status 门禁', () => {
  const url = 'https://github.com/NSRingo/TVKit/releases/latest/download/iRingo.TVKit.sgmodule';
  const [pending, removed, mismatch] = catalog.normalizeExternalModules([
    makeModernEntry('tvkit:pending', url, { reviewStatus: 'pending' }),
    makeModernEntry('tvkit:removed', url, { status: 'removed' }),
    makeModernEntry('other:mismatch', url, { sourceId: 'tvkit' }),
  ]);
  for (const item of [pending, removed, mismatch]) {
    assert.equal(item.id, undefined);
    assert.equal(item.rawUrl, undefined);
  }
});
