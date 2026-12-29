// 零依赖 ES2025/ES2026 运行期特性检测与回退层。
// 新引擎（Chrome 134+、Safari 26.2–27.3+、Node 26）直走原生快路径；
// 旧引擎（iOS Safari / Telegram WKWebView 17.5+）安全回退，避免首屏崩溃。

export function getOrInsertComputed<K, V>(map: Map<K, V>, key: K, compute: (key: K) => V): V {
  if (typeof map.getOrInsertComputed === 'function') {
    return map.getOrInsertComputed(key, compute);
  }
  if (map.has(key)) {
    return map.get(key) as V;
  }
  const value = compute(key);
  map.set(key, value);
  return value;
}

export function weakGetOrInsertComputed<K extends WeakKey, V>(
  map: WeakMap<K, V>,
  key: K,
  compute: (key: K) => V,
): V {
  if (typeof map.getOrInsertComputed === 'function') {
    return map.getOrInsertComputed(key, compute);
  }
  if (map.has(key)) {
    return map.get(key) as V;
  }
  const value = compute(key);
  map.set(key, value);
  return value;
}

export function isError(value: unknown): value is Error {
  return typeof Error.isError === 'function' ? Error.isError(value) : value instanceof Error;
}

export function promiseTry<T>(fn: () => T | PromiseLike<T>): Promise<T> {
  return typeof Promise.try === 'function'
    ? Promise.try(fn)
    : new Promise<T>((resolve) => {
        resolve(fn());
      });
}

export function isValidIsoCalendarDate(raw: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return false;
  if (typeof globalThis.Temporal?.PlainDate?.from === 'function') {
    try {
      Temporal.PlainDate.from(raw, { overflow: 'reject' });
      return true;
    } catch {
      return false;
    }
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function setIntersection<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): Set<T> {
  const native = (a as Set<T>).intersection;
  if (typeof native === 'function') {
    return native.call(a, b);
  }
  const out = new Set<T>();
  for (const item of a) {
    if (b.has(item)) out.add(item);
  }
  return out;
}

export function setDifference<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): Set<T> {
  const native = (a as Set<T>).difference;
  if (typeof native === 'function') {
    return native.call(a, b);
  }
  const out = new Set<T>();
  for (const item of a) {
    if (!b.has(item)) out.add(item);
  }
  return out;
}

export function prependUnique(head: string, items: readonly string[], limit: number): string[] {
  if (
    typeof globalThis.Iterator?.concat === 'function' &&
    typeof globalThis.Iterator.prototype?.filter === 'function'
  ) {
    return Iterator.concat(
      [head],
      items.values().filter((item) => item !== head),
    )
      .take(limit)
      .toArray();
  }
  return [head, ...items.filter((item) => item !== head)].slice(0, limit);
}
