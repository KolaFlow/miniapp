import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const dir = path.resolve(process.argv[2] ?? '../../dist-next');

async function walk(rel) {
  const entries = await readdir(path.join(dir, rel), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await walk(child)));
    } else {
      files.push(child);
    }
  }
  return files;
}

const files = {};
for (const rel of (await walk('')).sort()) {
  if (rel === 'manifest.json') continue;
  const bytes = await readFile(path.join(dir, rel));
  files[rel] = {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    gzipBytes: gzipSync(bytes, { level: 9 }).length,
  };
}

const doc = { schemaVersion: 1, generator: 'tide-next', files };
const raw = `${JSON.stringify(doc, null, 2)}\n`;
await writeFile(path.join(dir, 'manifest.json'), raw);
console.log(`manifest.json sha256: ${createHash('sha256').update(raw).digest('hex')}`);
