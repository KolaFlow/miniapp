import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const scriptPath = resolve(import.meta.dirname, '../../scripts/check-slugs.mjs');
let dir = '';

afterEach(() => {
  if (dir) {
    rmSync(dir, { recursive: true, force: true });
    dir = '';
  }
});

describe('check-slugs.mjs', () => {
  it('重复 slug（含大小写不敏感）与非法格式会被构建期阻断', () => {
    dir = mkdtempSync(join(tmpdir(), 'tide-slug-'));
    const file = join(dir, 'catalog.json');
    writeFileSync(
      file,
      JSON.stringify({
        modules: [
          { name: 'A', slug: 'demo-adblock' },
          { name: 'B', slug: 'Demo-Adblock' },
          { name: 'C', slug: 'BAD SLUG' },
        ],
      }),
    );
    let stderr = '';
    let failed = false;
    try {
      execFileSync('node', [scriptPath, file], { encoding: 'utf8', stdio: 'pipe' });
    } catch (err) {
      failed = true;
      stderr = (err as { stderr?: string }).stderr ?? '';
    }
    expect(failed).toBe(true);
    expect(stderr).toContain('重复 slug');
    expect(stderr).toContain('格式非法');
  });

  it('合法且唯一的 slug 通过校验', () => {
    dir = mkdtempSync(join(tmpdir(), 'tide-slug-'));
    const file = join(dir, 'catalog.json');
    writeFileSync(
      file,
      JSON.stringify({
        modules: [
          { name: 'A', slug: 'demo-a' },
          { name: 'B', slug: 'demo-b' },
        ],
      }),
    );
    const out = execFileSync('node', [scriptPath, file], { encoding: 'utf8' });
    expect(out).toContain('slug 检查通过');
  });
});
