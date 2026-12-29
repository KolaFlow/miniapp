import { describe, expect, it, vi } from 'vitest';
import {
  getOrInsertComputed,
  isError,
  isValidIsoCalendarDate,
  prependUnique,
  promiseTry,
  setDifference,
  setIntersection,
  weakGetOrInsertComputed,
} from './es-compat';

function overrideProperty(
  stack: DisposableStack,
  target: object,
  key: PropertyKey,
  value: unknown,
) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor && !descriptor.configurable) {
    throw new Error(`属性不可配置：${String(key)}`);
  }
  Object.defineProperty(target, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: descriptor?.enumerable ?? false,
  });
  stack.defer(() => {
    if (descriptor) {
      Object.defineProperty(target, key, descriptor);
    } else {
      Reflect.deleteProperty(target, key);
    }
  });
}

async function runSuite() {
  const map = new Map<string, number>();
  const computeMap = vi.fn(() => 42);
  expect(getOrInsertComputed(map, 'a', computeMap)).toBe(42);
  expect(getOrInsertComputed(map, 'a', computeMap)).toBe(42);
  expect(computeMap).toHaveBeenCalledTimes(1);

  const weakMap = new WeakMap<object, { id: number }>();
  const key = {};
  const computeWeak = vi.fn(() => ({ id: 7 }));
  const firstWeak = weakGetOrInsertComputed(weakMap, key, computeWeak);
  const secondWeak = weakGetOrInsertComputed(weakMap, key, computeWeak);
  expect(secondWeak).toBe(firstWeak);
  expect(computeWeak).toHaveBeenCalledTimes(1);

  expect(isError(new TypeError('boom'))).toBe(true);
  expect(isError({ message: 'fake' })).toBe(false);

  expect(await promiseTry(() => 'sync')).toBe('sync');
  expect(await promiseTry(async () => 'async')).toBe('async');
  await expect(
    promiseTry(() => {
      throw new Error('sync throw');
    }),
  ).rejects.toThrow('sync throw');

  expect(isValidIsoCalendarDate('2026-12-30')).toBe(true);
  expect(isValidIsoCalendarDate('2024-02-29')).toBe(true);
  expect(isValidIsoCalendarDate('2026-02-31')).toBe(false);
  expect(isValidIsoCalendarDate('2026-2-1')).toBe(false);

  const a = new Set(['x', 'y', 'z']);
  const b = new Set(['y', 'w']);
  expect([...setIntersection(a, b)]).toEqual(['y']);
  expect([...setDifference(a, b)]).toEqual(['x', 'z']);

  expect(prependUnique('b', ['a', 'b', 'c', 'd'], 3)).toEqual(['b', 'a', 'c']);
}

describe('es-compat（原生 ES2026 与旧版 iOS 17.5 回退双路径）', () => {
  it('原生 ES2026 路径行为正确', async () => {
    await runSuite();
  });

  it('缺失 ES2025/ES2026 API 时安全回退且结果一致', async () => {
    using cleanup = new DisposableStack();
    overrideProperty(cleanup, Map.prototype, 'getOrInsertComputed', undefined);
    overrideProperty(cleanup, WeakMap.prototype, 'getOrInsertComputed', undefined);
    overrideProperty(cleanup, Error, 'isError', undefined);
    overrideProperty(cleanup, Promise, 'try', undefined);
    overrideProperty(cleanup, globalThis, 'Temporal', undefined);
    overrideProperty(cleanup, Set.prototype, 'intersection', undefined);
    overrideProperty(cleanup, Set.prototype, 'difference', undefined);
    overrideProperty(cleanup, globalThis.Iterator, 'concat', undefined);

    await runSuite();
  });
});
