import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../miniapp/app.js', import.meta.url), 'utf8');
const start = source.indexOf('  async function execCopy(text) {');
const end = source.indexOf('\n  function copyAllowed(', start);
assert.ok(start >= 0 && end > start);
const helper = source.slice(start, end);

function setup({ clipboard, command = true } = {}) {
  const events = [];
  const dialog = { appendChild: () => events.push('append-dialog') };
  const active = { isConnected: true, closest: () => dialog, focus: () => events.push('restore') };
  const textarea = {
    style: {}, setAttribute() {}, focus: () => events.push('focus'),
    select() {}, setSelectionRange() {}, remove: () => events.push('remove')
  };
  const document = {
    activeElement: active, body: { appendChild: () => events.push('append-body') },
    querySelectorAll: () => [dialog], createElement: () => textarea,
    execCommand: () => command
  };
  const context = vm.createContext({ document, navigator: { clipboard } });
  vm.runInContext(helper + '; globalThis.copy = execCopy;', context);
  return { copy: context.copy, events, textarea };
}

test('uses system clipboard during the click', async () => {
  let value;
  const { copy, events } = setup({ clipboard: { writeText: text => { value = text; return Promise.resolve(); } } });
  assert.equal(await copy('config'), true);
  assert.equal(value, 'config');
  assert.deepEqual(events, []);
});

test('falls back inside the active modal and restores focus', async () => {
  const { copy, events, textarea } = setup({ clipboard: { writeText: () => Promise.reject(Error('denied')) } });
  assert.equal(await copy('config'), true);
  assert.equal(textarea.value, 'config');
  assert.deepEqual(events, ['append-dialog', 'focus', 'remove', 'restore']);
});

test('reports failure when compatibility copy fails', async () => {
  const { copy, events } = setup({ command: false });
  assert.equal(await copy('config'), false);
  assert.ok(events.includes('remove'));
});
