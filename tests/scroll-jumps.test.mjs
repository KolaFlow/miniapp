import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../miniapp/app.js', import.meta.url), 'utf8');
const start = source.indexOf('  function scrollJumpState(');
const end = source.indexOf('\n  function initScrollJumps(', start);
assert.ok(start >= 0 && end > start);
const context = vm.createContext({});
vm.runInContext(source.slice(start, end) + '; globalThis.measure = scrollJumpState;', context);
const measure = (...args) => ({ ...context.measure(...args) });

test('short pages have no jump controls', () => {
  assert.deepEqual(measure(0, 700, 700), { up: false, down: false, progress: 0 });
  assert.deepEqual(measure(0, 850, 700), { up: false, down: false, progress: 0 });
});
test('controls and ring follow scroll position', () => {
  assert.deepEqual(measure(0, 1700, 700), { up: false, down: true, progress: 0 });
  assert.deepEqual(measure(500, 1700, 700), { up: true, down: true, progress: 0.5 });
  assert.deepEqual(measure(997, 1700, 700), { up: true, down: false, progress: 1 });
});
test('overscroll is clamped', () => {
  assert.equal(measure(-20, 1700, 700).progress, 0);
  assert.equal(measure(1020, 1700, 700).progress, 1);
});
