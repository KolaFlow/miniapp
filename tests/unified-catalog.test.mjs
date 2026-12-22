import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function loadMergeUnifiedModules() {
  const src = readFileSync(new URL('../miniapp/explore.js', import.meta.url), 'utf8');
  const stubEl = {
    hidden: false,
    value: '',
    innerHTML: '',
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; },
    focus() {},
  };
  const context = {
    window: {
      __tideHost: null,
      addEventListener() {},
      scrollTo() {},
      scrollY: 0,
    },
    document: {
      getElementById: () => stubEl,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    history: { state: null, replaceState() {}, pushState() {} },
    location: { href: 'https://example.invalid/', search: '', hash: '' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    setTimeout,
    clearTimeout,
    URL,
    URLSearchParams,
    Intl,
    Map,
    Set,
    WeakMap,
    console,
  };
  vm.runInNewContext(src, context, { filename: 'explore.js' });
  return context.window.__tideExplore.mergeUnifiedModules;
}

const mergeUnifiedModules = loadMergeUnifiedModules();

test('方案 B：同名自研与外部模块均保留，且自研强制排在前面', () => {
  const own = [
    { id: 'kolaflow:xhs', name: '小红书去广告', abilities: ['Rule'] },
    { id: 'kolaflow:net', name: '网络状态面板', abilities: ['Panel'] },
  ];
  const external = [
    { id: 'ext:other', name: '微信轻净化', author: 'A' },
    { id: 'ext:xhs-1', name: '小红书去广告', author: 'B' },
    { id: 'ext:xhs-2', name: '小红书 去广告', author: 'C' },
  ];
  const merged = mergeUnifiedModules(own, external, null);
  assert.deepEqual(
    [...merged.map((e) => `${e.type}:${e.item.id}`)],
    [
      'own:kolaflow:xhs',
      'ext:ext:xhs-1',
      'ext:ext:xhs-2',
      'own:kolaflow:net',
      'ext:ext:other',
    ],
  );
});

test('方案 B：显式 relation=same 归入自研模块之后，relation=related 不归入', () => {
  const own = [{ id: 'kolaflow:bili', name: '哔哩哔哩净化' }];
  const external = [
    { id: 'ext:bili-same', name: 'BiliPure' },
    { id: 'ext:bili-related', name: 'B站辅助工具' },
  ];
  const index = {
    owners: (id) => {
      if (id === 'ext:bili-same') return [{ relation: 'same', module: own[0] }];
      if (id === 'ext:bili-related') return [{ relation: 'related', module: own[0] }];
      return [];
    },
  };
  const merged = mergeUnifiedModules(own, external, index);
  assert.deepEqual(
    [...merged.map((e) => `${e.type}:${e.item.id}`)],
    [
      'own:kolaflow:bili',
      'ext:ext:bili-same',
      'ext:ext:bili-related',
    ],
  );
});

test('纯外部模块列表保持原始相对顺序，多个同名外部模块保序', () => {
  const external = [
    { id: 'ext:a', name: ' Alpha ' },
    { id: 'ext:b', name: 'Beta' },
    { id: 'ext:a2', name: 'alpha' },
  ];
  const merged = mergeUnifiedModules([], external, null);
  assert.deepEqual(
    [...merged.map((e) => e.item.id)],
    ['ext:a', 'ext:b', 'ext:a2'],
  );
});
