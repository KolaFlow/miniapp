import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const catalogUpdatesSrc = fs.readFileSync(path.join(root, 'miniapp/catalog-updates.js'), 'utf8');
const catalogUpdatesCss = fs.readFileSync(path.join(root, 'miniapp/catalog-updates.css'), 'utf8');
const appCss = fs.readFileSync(path.join(root, 'miniapp/app.css'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'miniapp/app.js'), 'utf8');
const exploreSrc = fs.readFileSync(path.join(root, 'miniapp/explore.js'), 'utf8');

test('catalog-updates hides sync-status-bar on rulesets/following and scrolls to top on tab switch', () => {
  assert.match(catalogUpdatesSrc, /syncBar\.hidden = state\.tab === 'rulesets' \|\| state\.tab === 'following';/);
  assert.match(catalogUpdatesSrc, /window\.scrollTo\(\{ top: 0, behavior: 'auto' \}\)/);
});

test('catalog-updates opens detail first and confirms external links with ↗ indicator', () => {
  assert.match(catalogUpdatesSrc, /data-cu-open-event=/);
  assert.match(catalogUpdatesSrc, /cu-ext-mark/);
  assert.match(catalogUpdatesSrc, /window\.KolaFlowOpenModule\(id\)/);
  assert.match(catalogUpdatesSrc, /window\.confirm\(/);
  assert.match(catalogUpdatesCss, /button\.cu-event-name/);
});

test('floating scroll-jumps sits in bottom safe corner away from mid-viewport controls', () => {
  assert.doesNotMatch(appCss, /bottom:\s*max\(25%/);
  assert.match(appCss, /bottom:\s*calc\(82px \+ env\(safe-area-inset-bottom\)\)/);
});

test('tapping active explore dock button resets filters and scrolls to top', () => {
  assert.match(exploreSrc, /reset:\s*resetToAll,/);
  assert.match(appSrc, /next === 'explore' && window\.__tideExplore && typeof window\.__tideExplore\.reset === 'function'/);
});
