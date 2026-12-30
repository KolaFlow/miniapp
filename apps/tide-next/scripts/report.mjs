import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const resultsPath = path.resolve('test-results/results.json');
const outPath = path.resolve('test-results/qa-report.md');

const raw = JSON.parse(await readFile(resultsPath, 'utf8'));

const STATUS_LABELS = { passed: '通过', failed: '失败', timedOut: '超时', skipped: '跳过' };

function annotation(test, type) {
  const hit = (test.annotations ?? []).find((a) => a.type === type);
  return hit ? hit.description : '';
}

const rows = [];

function walk(suite, file) {
  for (const spec of suite.specs ?? []) {
    const specFile = suite.file ?? file;
    for (const t of spec.tests ?? []) {
      const attachments = [];
      for (const result of t.results ?? []) {
        for (const att of result.attachments ?? []) {
          if (att.path && (att.name === 'screenshot' || att.name === 'trace')) {
            attachments.push(att.path);
          }
        }
      }
      rows.push({
        project: t.projectName ?? t.projectInfo?.name ?? '?',
        file: specFile,
        title: spec.title,
        status: STATUS_LABELS[t.results?.at(-1)?.status] ?? t.status,
        performance: annotation(t, 'performance'),
        browser: annotation(t, 'browser'),
        network: annotation(t, 'network'),
        repro: annotation(t, 'repro'),
        attachments,
      });
    }
  }
  for (const child of suite.suites ?? []) walk(child, suite.file ?? file);
}

for (const top of raw.suites ?? []) walk(top, top.file);

const byStatus = {};
for (const row of rows) byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;

const lines = [
  '# Tide Next QA 测试报告',
  '',
  `- 生成时间：${new Date(raw.stats?.startTime ?? Date.now()).toISOString()}`,
  `- Playwright：${raw.config?.version ?? raw.version ?? 'unknown'}`,
  `- 项目/浏览器：${[...new Set(rows.map((r) => r.project))].join('、')}`,
  `- 浏览器版本：${[...new Set(rows.map((r) => r.browser).filter(Boolean))].join('；')}`,
  `- 结果统计：${Object.entries(byStatus)
    .map(([k, v]) => `${k} ${v}`)
    .join('，')}`,
  '',
  '| 项目 | 用例 | 状态 | 浏览器 | 网络条件 | 失败截图/trace |',
  '|---|---|---|---|---|---|',
  ...rows.map(
    (r) =>
      `| ${r.project} | ${r.title} | ${r.status} | ${r.browser} | ${r.network || '—'} | ${r.attachments.join('<br>') || '—'} |`,
  ),
  '',
  '## 访客冷启动',
  '',
  ...rows.filter((r) => r.performance).map((r) => `- **[${r.project}]** ${r.performance}`),
  '',
  '## 复现步骤',
  '',
  '> 本地复现：仓库根 `pnpm install --frozen-lockfile && pnpm run build:next && pnpm run test:next:e2e`（需先 `pnpm exec playwright install chromium webkit`）。逐用例步骤如下。',
  '',
  ...rows.filter((r) => r.repro).map((r) => `- **[${r.project}] ${r.title}**：${r.repro}`),
  '',
];

await writeFile(outPath, `${lines.join('\n')}\n`);
console.log(`报告已生成：${outPath}`);
