import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const catalogUpdatesSrc = fs.readFileSync(path.join(root, 'miniapp/catalog-updates.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'miniapp/app.js'), 'utf8');

test('catalog-updates.js verifies execCommand result and shows failure feedback', () => {
  assert.match(catalogUpdatesSrc, /document\.execCommand\('copy'\) === true/);
  assert.match(catalogUpdatesSrc, /flash\('复制失败', false\)/);
  assert.match(catalogUpdatesSrc, /\.catch\(fallbackCopy\)/);
  assert.doesNotMatch(catalogUpdatesSrc, /\.catch\(\(\) => \{\}\)/);
});

test('app.js ext detail follow buttons use real shelf state and aria-pressed', () => {
  assert.doesNotMatch(appSrc, /KolaShelf\?\.isFollowing/);
  assert.match(appSrc, /data-shelf-follow="\$\{esc\(stableId\)\}" aria-pressed="\$\{isFollow\}">\$\{isFollow \? '已关注' : '关注模块'\}/);
  assert.match(appSrc, /data-shelf-author="\$\{esc\(author\)\}" aria-pressed="\$\{followsAuthor\}">\$\{followsAuthor \? '已关注作者' : '关注作者'\}/);
});
