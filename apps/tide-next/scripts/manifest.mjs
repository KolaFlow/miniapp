import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

async function walk(dir, rel) {
  const entries = await readdir(path.join(dir, rel), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await walk(dir, child)));
    } else if (entry.isFile()) {
      files.push(child);
    } else {
      throw new Error(`非普通构建文件 ${child}`);
    }
  }
  return files;
}

export async function manifest(dir) {
  const files = {};
  for (const rel of (await walk(dir, '')).sort()) {
    if (rel === 'manifest.json') continue;
    const bytes = await readFile(path.join(dir, rel));
    files[rel] = {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
      gzipBytes: gzipSync(bytes, { level: 9 }).length,
    };
  }

  const doc = { schemaVersion: 1, generator: 'tide-next', files };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
if (import.meta.main) {
  const dir = path.resolve(process.argv[2] ?? '../../dist-next');
  const raw = await manifest(dir);
  await writeFile(path.join(dir, 'manifest.json'), raw);
  console.log(`manifest.json sha256: ${createHash('sha256').update(raw).digest('hex')}`);
}
