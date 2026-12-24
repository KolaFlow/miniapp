import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const catalogUpdatesSrc = fs.readFileSync(path.join(root, 'miniapp/catalog-updates.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'miniapp/app.js'), 'utf8');

test('catalog-updates.js does not scan localStorage across accounts', () => {
  assert.doesNotMatch(catalogUpdatesSrc, /localStorage\.length/);
  assert.doesNotMatch(catalogUpdatesSrc, /localStorage\.key\(/);
  assert.doesNotMatch(catalogUpdatesSrc, /const READ_KEY = 'kolaflow:updates:lastReadAt';/);
});

test('catalog-updates.js scopes read state and followed IDs to verified UID', () => {
  assert.match(catalogUpdatesSrc, /const READ_KEY_PREFIX = 'kolaflow:updates:lastReadAt:';/);
  assert.match(catalogUpdatesSrc, /function currentVerifiedUid\(\)/);
  assert.match(catalogUpdatesSrc, /function readKeyForCurrentUser\(\)/);
  assert.match(catalogUpdatesSrc, /if \(!currentVerifiedUid\(\)\) return ids;/);
  assert.match(catalogUpdatesSrc, /kolaflow:identity-change/);
});

test('catalog-updates.js requires verified UID in markAllRead and renderFollowingTab', () => {
  assert.match(catalogUpdatesSrc, /const key = readKeyForCurrentUser\(\);\s*if \(!key\) return;/);
  assert.match(catalogUpdatesSrc, /const uid = currentVerifiedUid\(\);\s*if \(!uid\)/);
});

test('app.js exposes KolaFlowShelf scoped to verified identity and dispatches identity change', () => {
  assert.match(appSrc, /window\.KolaFlowShelf\s*=/);
  assert.match(appSrc, /uid:\s*\(\)\s*=>\s*\(hasVerifiedIdentity\(\)\s*\?\s*verifiedUid\s*:\s*null\)/);
  assert.match(appSrc, /new CustomEvent\('kolaflow:identity-change'/);
});

test('app.js hardens officialUrl and external attribute escaping against XSS', () => {
  assert.match(appSrc, /release-notes#v\$\{encodeURIComponent\(String\(version \?\? ''\)\)\}/);
  assert.match(appSrc, /href="\$\{esc\(officialUrl\(p\.id, v\.version\)\)\}"/);
  assert.match(appSrc, /data-ext-install-id="\$\{esc\(extItemId\(item\)\)\}"/);
  assert.match(appSrc, /data-ext-copy-id="\$\{esc\(key\)\}"/);
});

test('catalog-updates.js esc() neutralizes HTML/script payloads', () => {
  // Verify esc helper escapes &, <, >, ", '
  assert.match(catalogUpdatesSrc, /replace\(\/\[&<>"'\]\/g/);
  // Verify event card escapes name, summary, author, commitUrl
  assert.match(catalogUpdatesSrc, /\$\{esc\(ev\.name \|\| ev\.id\)\}/);
  assert.match(catalogUpdatesSrc, /\$\{esc\(ev\.changeSummary\)\}/);
  assert.match(catalogUpdatesSrc, /\$\{esc\(ev\.commitMessage\)\}/);
  assert.match(catalogUpdatesSrc, /safeUrl\(ev\.commitUrl\)/);
});
