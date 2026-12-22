import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('M4: index.html 与模板移除历史聚合源 preconnect 与品牌文案，并统一模块库入口', () => {
  for (const file of ['miniapp/index.html', 'internal/artifact/index.template.html']) {
    const html = read(file);
    assert.ok(!/preconnect[^>]*son\.zhiaon\.top/i.test(html), `${file} 不应保留历史源 preconnect`);
    assert.ok(!/ZHIAON\s*·/i.test(html), `${file} 不应保留历史品牌眉标`);
    assert.ok(html.includes('<section class="discover" id="discover"'), `${file} 应保留 #discover section 语义地标`);
    assert.ok(!html.includes('id="library-source"'), `${file} 不应保留自研/外部三段切换器`);
    assert.ok(!/社区收录\s*·\s*第三方模块/.test(html), `${file} 已淡化来源差异文案`);
  }
});

test('M4: explore.js 与 app.js 淡化来源差异、落地同名自研前置并兼容多源稳定 ID', () => {
  const explore = read('miniapp/explore.js');
  assert.ok(!explore.includes('Zhiaon 外部库'), 'explore.js 不应保留旧品牌分组标题');
  assert.ok(!explore.includes('社区模块库'), 'explore.js 应统一渲染模块列表，不再拆分社区模块库分组');
  assert.ok(explore.includes('mergeUnifiedModules('), 'explore.js 应通过 mergeUnifiedModules 实现方案 B 同名自研前置');
  assert.ok(explore.includes("o.relation === 'same'"), 'mergeUnifiedModules 应显式校验 relation === same');
  assert.ok(!explore.includes('tide-pill is-ext'), 'explore.js 不应在统一列表中显示“外部”来源角标');
  assert.ok(!explore.includes('tide-pill is-own'), 'explore.js 不应在统一列表中显示“自研”来源角标（保持视觉对称）');
  assert.ok(explore.includes('EXT_ID_RE'));

  const app = read('miniapp/app.js');
  assert.ok(!app.includes('Zhiaon 社区索引'), 'app.js 不应保留旧品牌副标题');
  assert.ok(!/EXT_SOURCE\s*=\s*['"]zhiaon['"]/i.test(app), 'app.js 不应保留 zhiaon 默认来源常量');
  assert.ok(!app.includes('tide-pill is-own'), 'app.js 首页列表不应保留“自研”来源角标');
  assert.ok(app.includes('extSourceText('), 'app.js 应统一经 extSourceText 输出外部来源展示文案');
  assert.ok(app.includes('tg.addToHomeScreen'), 'app.js 应支持 Bot API 8.0 添加到主屏幕');
  assert.ok(app.includes('homeScreenAdded'), 'app.js 应监听 homeScreenAdded 实时更新状态');
  assert.ok(app.includes("status === 'unsupported'"), 'app.js 应处理 unsupported 状态隐藏入口');
  assert.ok(app.includes('EXT_ID_RE'));
});

test('外部模块卡片与详情屏蔽历史 zhiaon 来源展示字段', () => {
  const app = read('miniapp/app.js');
  const explore = read('miniapp/explore.js');
  assert.ok(!/第三方\s*·\s*\$\{origin\}\s*索引/.test(app));
  assert.ok(!/来自第三方索引（\$\{esc\(origin\)\}）/.test(app));
  assert.ok(!explore.includes('x.sourceName'), 'extRow 不应直接渲染 sourceName');
  assert.ok(!explore.includes('社区来源'));
});
