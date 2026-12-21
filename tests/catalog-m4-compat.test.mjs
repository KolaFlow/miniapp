import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('M4: index.html 与模板移除历史聚合源 preconnect 与品牌文案', () => {
  for (const file of ['miniapp/index.html', 'internal/artifact/index.template.html']) {
    const html = read(file);
    assert.ok(!/preconnect[^>]*son\.zhiaon\.top/i.test(html), `${file} 不应保留历史源 preconnect`);
    assert.ok(!/ZHIAON\s*·/i.test(html), `${file} 不应保留历史品牌眉标`);
    assert.match(html, /社区收录\s*·\s*第三方模块/);
  }
});

test('M4: explore.js 与 app.js 使用中性社区文案并兼容多源稳定 ID', () => {
  const explore = read('miniapp/explore.js');
  assert.ok(!explore.includes('Zhiaon 外部库'), 'explore.js 不应保留旧品牌分组标题');
  assert.ok(explore.includes('社区模块库'));
  assert.ok(explore.includes('EXT_ID_RE'));

  const app = read('miniapp/app.js');
  assert.ok(!app.includes('Zhiaon 社区索引'), 'app.js 不应保留旧品牌副标题');
  assert.ok(!/EXT_SOURCE\s*=\s*['"]zhiaon['"]/i.test(app), 'app.js 不应保留 zhiaon 默认来源常量');
  assert.ok(app.includes('extSourceText('), 'app.js 应统一经 extSourceText 输出外部来源展示文案');
  assert.ok(app.includes('社区模块索引'));
  assert.ok(app.includes('EXT_ID_RE'));
});

test('外部模块卡片与详情屏蔽历史 zhiaon 来源展示字段', () => {
  const app = read('miniapp/app.js');
  const explore = read('miniapp/explore.js');
  assert.ok(!/第三方\s*·\s*\$\{origin\}\s*索引/.test(app));
  assert.ok(!/来自第三方索引（\$\{esc\(origin\)\}）/.test(app));
  assert.match(explore, /\/zhiaon\/i\.test/);
});
