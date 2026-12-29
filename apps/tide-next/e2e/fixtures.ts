import { test as base, expect } from '@playwright/test';

// recordEnv：为每个用例自动登记浏览器版本；未显式声明网络条件的用例默认记为无节流。
export const test = base.extend<{ recordEnv?: undefined }>({
  recordEnv: [
    async ({ page, browserName }, use, testInfo) => {
      const version = page.context().browser()?.version() ?? 'unknown';
      testInfo.annotations.unshift({ type: 'browser', description: `${browserName} ${version}` });
      await use(undefined);
      if (!testInfo.annotations.some((a) => a.type === 'network')) {
        testInfo.annotations.push({ type: 'network', description: '正常（无节流）' });
      }
    },
    { auto: true },
  ],
});

export function recordNetwork(
  testInfo: { annotations: { type: string; description?: string }[] },
  condition: string,
) {
  testInfo.annotations.push({ type: 'network', description: condition });
}

export function recordRepro(
  testInfo: { annotations: { type: string; description?: string }[] },
  steps: string,
) {
  testInfo.annotations.push({ type: 'repro', description: steps });
}

export { expect };
