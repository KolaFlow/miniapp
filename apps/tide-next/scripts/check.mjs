import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const committedDir = path.resolve(appDir, '../../dist-next');
const manifestScript = path.join(appDir, 'scripts/manifest.mjs');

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
  execFileSync(process.execPath, [manifestScript, dir], { cwd: appDir, stdio: 'inherit' });
  const manifestRaw = await readFile(path.join(dir, 'manifest.json'));
  return {
    digest: createHash('sha256').update(manifestRaw).digest('hex'),
    files: JSON.parse(manifestRaw.toString('utf8')).files,
  };
}

function fail(message) {
  console.error(`build:check 失败：${message}`);
  process.exit(1);
}

const first = await cleanBuild('a');
const second = await cleanBuild('b');
if (first.digest !== second.digest) {
  fail(`两次干净构建摘要不一致：${first.digest} vs ${second.digest}`);
}

const committedRaw = await readFile(path.join(committedDir, 'manifest.json'));
const committed = JSON.parse(committedRaw.toString('utf8')).files;
const committedKeys = Object.keys(committed).sort().join('\n');
const freshKeys = Object.keys(first.files).sort().join('\n');
if (committedKeys !== freshKeys) {
  fail('dist-next 文件清单与干净构建不一致，请运行 pnpm run build:next 更新产物');
}
for (const key of Object.keys(first.files)) {
  if (committed[key].sha256 !== first.files[key].sha256) {
    fail(`${key} 内容与干净构建不一致，请运行 pnpm run build:next 更新产物`);
  }
}

console.log(`build:check 通过：两次干净构建摘要一致 ${first.digest}`);
