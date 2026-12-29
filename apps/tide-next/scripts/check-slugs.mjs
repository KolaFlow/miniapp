import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function checkDuplicateSlugs(catalogPath) {
  const raw = JSON.parse(readFileSync(catalogPath, 'utf8'));
  const modules = Array.isArray(raw.modules) ? raw.modules : [];
  const seen = new Map();
  const errors = [];
  for (const mod of modules) {
    const slug = typeof mod?.slug === 'string' ? mod.slug.trim() : '';
    const name = typeof mod?.name === 'string' ? mod.name : '<unknown>';
    if (!slug) {
      errors.push(`模块 "${name}" 缺少 slug`);
      continue;
    }
    const key = slug.toLowerCase();
    if (seen.has(key)) {
      errors.push(`重复 slug "${slug}"：同时属于 "${seen.get(key)}" 与 "${name}"`);
    } else {
      seen.set(key, name);
    }
    if (!SLUG_RE.test(slug)) {
      errors.push(`模块 "${name}" slug "${slug}" 格式非法`);
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = process.argv[2]
    ? resolve(process.argv[2])
    : fileURLToPath(new URL('../../../miniapp/module-catalog.json', import.meta.url));
  const errors = checkDuplicateSlugs(target);
  if (errors.length > 0) {
    console.error('slug 检查失败：');
    for (const err of errors) console.error(' -', err);
    process.exit(1);
  }
  console.log(`slug 检查通过：${target}`);
}
