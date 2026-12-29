import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { compile } from 'json-schema-to-typescript';

const contracts = {
  'auth-contract': 'AuthContract',
  'sync-contract': 'SyncContract',
  'tide-next-api': 'CatalogContract',
};
const check = process.argv.includes('--check');
const dir = new URL('../src/generated/', import.meta.url);
if (!check) await mkdir(dir, { recursive: true });

for (const [file, name] of Object.entries(contracts)) {
  const source = await readFile(new URL(`../${file}.json`, import.meta.url), 'utf8');
  const { $defs } = JSON.parse(source);
  const digest = createHash('sha256').update(source).digest('hex');
  // Expose every definition through one keyed interface, including unreferenced endpoints.
  const keys = Object.keys($defs);
  const output = await compile(
    {
      $defs,
      type: 'object',
      additionalProperties: false,
      required: keys,
      properties: Object.fromEntries(keys.map((key) => [key, { $ref: `#/$defs/${key}` }])),
    },
    name,
    {
      bannerComment: `// Generated from ${file}.json by scripts/contracts.mjs. Do not edit.\n// SHA-256 ${digest}`,
      $refOptions: { resolve: { external: false } },
      // Length constraints are checked at runtime. Avoid tuples of up to 1000 operations.
      ignoreMinAndMaxItems: true,
      style: { singleQuote: true, printWidth: 100 },
    },
  );
  const target = new URL(`${file}.ts`, dir);
  if (check) {
    if ((await readFile(target, 'utf8').catch(() => null)) !== output) {
      console.error(`${file}.ts 与契约不一致，请运行 pnpm run contracts:next`);
      process.exitCode = 1;
    }
  } else {
    await writeFile(target, output);
  }
}
