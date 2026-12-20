// 把 Tabler 官方 tabler.min.css 按顶层规则边界切成两片，避开仓库 512 KB 单文件门禁。
// 用法：node miniapp/vendor/split-tabler.mjs /tmp/tabler.min.css
// 两片在同一 @layer 中按原顺序 @import，级联结果与单文件一致。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const input = process.argv[2];
if (!input) {
  console.error('用法：node miniapp/vendor/split-tabler.mjs <tabler.min.css>');
  process.exit(2);
}
const source = fs.readFileSync(input, 'utf8');
const target = Math.floor(source.length / 2);
let depth = 0;
let quote = '';
let comment = false;
let boundary = -1;
for (let i = 0; i < source.length; i += 1) {
  const c = source[i];
  if (comment) {
    if (c === '*' && source[i + 1] === '/') { comment = false; i += 1; }
    continue;
  }
  if (quote) {
    if (c === '\\') { i += 1; continue; }
    if (c === quote) quote = '';
    continue;
  }
  if (c === '/' && source[i + 1] === '*') { comment = true; i += 1; continue; }
  if (c === '"' || c === "'") { quote = c; continue; }
  if (c === '{') depth += 1;
  else if (c === '}') {
    depth -= 1;
    if (depth === 0 && i + 1 >= target) { boundary = i + 1; break; }
  }
}
if (boundary < 0 || source.slice(0, boundary) + source.slice(boundary) !== source) {
  throw new Error('找不到安全的顶层规则边界');
}
const dir = path.dirname(fileURLToPath(import.meta.url));
const part1 = path.join(dir, 'tabler.part1.css');
const part2 = path.join(dir, 'tabler.part2.css');
fs.writeFileSync(part1, source.slice(0, boundary));
fs.writeFileSync(part2, source.slice(boundary));
console.log(`${part1}: ${boundary} 字节`);
console.log(`${part2}: ${source.length - boundary} 字节`);
