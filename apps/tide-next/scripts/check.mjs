import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { manifest } from './manifest.mjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const committedDir = path.resolve(appDir, '../../dist-next');

async function cleanBuild(label) {
  await using cleanup = new AsyncDisposableStack();
  const dir = await mkdtemp(path.join(os.tmpdir(), `tide-next-${label}-`));
  cleanup.defer(() => rm(dir, { recursive: true, force: true }));
  await build({
    root: appDir,
    configFile: path.join(appDir, 'vite.config.ts'),
    logLevel: 'warn',
    build: { outDir: dir, emptyOutDir: true },
  });
  return createHash('sha256')
    .update(await manifest(dir))
    .digest('hex');
}

function fail(message) {
  console.error(`build:check 失败：${message}`);
  process.exit(1);
}

const first = await cleanBuild('a');
const second = await cleanBuild('b');
if (first !== second) {
  fail(`两次干净构建摘要不一致：${first} vs ${second}`);
}

const committedRaw = await readFile(path.join(committedDir, 'manifest.json'), 'utf8');
if (createHash('sha256').update(committedRaw).digest('hex') !== first) {
  fail('dist-next/manifest.json 与干净构建不一致，请运行 pnpm run build:next 更新产物');
}
if ((await manifest(committedDir)) !== committedRaw) {
  fail('dist-next 实际文件与清单不一致，请运行 pnpm run build:next 更新产物');
}

console.log(`build:check 通过：两次干净构建摘要一致 ${first}`);
