import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const exploreSrc = fs.readFileSync(path.join(root, 'miniapp/explore.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'miniapp/app.js'), 'utf8');

test('explore.js category grid uses data-explore-cat instead of search suggest', () => {
  assert.match(exploreSrc, /data-explore-cat="\$\{esc\(cat\.id\)\}"/);
  assert.doesNotMatch(exploreSrc, /class="tide-cat-pill[^"]*"[^>]*data-explore-suggest/);
  assert.match(exploreSrc, /aria-pressed="\$\{active\}"\$\{loading \? ' disabled' : ''\}/);
});

test('explore.js category click filters by predicate and does not call saveRecentSearch', () => {
  const catHandler = exploreSrc.match(/const catBtn = e\.target\?\.closest\?\.\('\[data-explore-cat\]'\);[\s\S]*?syncURL\(false\);\s*return;/);
  assert.ok(catHandler, 'category click handler must exist');
  assert.doesNotMatch(catHandler[0], /saveRecentSearch/);
  assert.match(catHandler[0], /state\.cat = state\.cat === catId \? '' : catId;/);
  assert.match(exploreSrc, /const filteredOwn = activeCat \? \(all\.own \|\| \[\]\)\.filter\(\(x\) => activeCat\.match\(x\)\) : \(all\.own \|\| \[\]\);/);
  assert.match(exploreSrc, /const filteredExternal = activeCat \? \(all\.external \|\| \[\]\)\.filter\(\(x\) => activeCat\.match\(x\)\) : \(all\.external \|\| \[\]\);/);
});

test('app.js strips duplicate leading v prefix when rendering versions', () => {
  const coreSrc = fs.readFileSync(path.join(root, 'miniapp/catalog-core.js'), 'utf8');
  assert.match(appSrc, /\$\{extVersionBadgeMarkup\(x\)\}/);
  assert.match(coreSrc, /text: 'v' \+ ver\.replace\(\/\^v\+\/i, ''\)/);
  assert.match(appSrc, /const vb = extVersionBadge\(v\);/);
  assert.match(appSrc, /surge-ver-no">v\$\{esc\(String\(v\.version \?\? ''\)\.replace\(\/\^v\+\/i, ''\)\)\}/);
  assert.match(appSrc, /ver-tag">v\$\{esc\(String\(v\.version \|\| ''\)\.replace\(\/\^v\+\/i, ''\)\)\}/);
});
