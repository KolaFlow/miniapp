import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import schema from '../../auth-contract.json';
import sync from '../../sync-contract.json';
import type { Account } from '../auth';
import { type CatalogIndex, catalogIndexSchema } from '../catalog';
import type { SyncOperation } from '../sync';
import { contractValidator } from './schema';

describe('contractValidator（ES2026 WeakMap/Map.getOrInsertComputed 缓存）', () => {
  it('同一 schema 与 definition key 返回同一编译后校验器实例', () => {
    const first = contractValidator(schema, 'ok');
    const second = contractValidator(schema, 'ok');
    expect(second).toBe(first);
    expect(first).toBeInstanceOf(z.ZodType);
    expect(first.parse({ ok: true })).toEqual({ ok: true });
  });

  it('按契约及定义键推导账户与同步类型，保留运行时约束', () => {
    const session = contractValidator(schema, 'session');
    const operation = contractValidator(sync, 'operation');
    expectTypeOf(session.parse).returns.toEqualTypeOf<Account>();
    expectTypeOf(operation.parse).returns.toEqualTypeOf<SyncOperation>();
    expectTypeOf(catalogIndexSchema.parse).returns.toEqualTypeOf<CatalogIndex>();
    const account = { account_id: 'a'.repeat(43), member: false, providers: ['telegram'] };
    expect(session.safeParse(account).success).toBe(true);
    expect(session.safeParse({ ...account, providers: ['telegram', 'telegram'] }).success).toBe(
      false,
    );
    expect(operation.safeParse({ type: 'fav_add', item_id: 'alpha' }).success).toBe(true);
    expect(operation.safeParse({ type: 'fav_add', target_id: 'alpha' }).success).toBe(false);
  });

  it('CatalogIndex.summary.fallbackSources 与 tide-next-api.json 数组契约一致', () => {
    const sample: CatalogIndex = {
      schemaVersion: 1,
      snapshotVersion: '2026.12.30',
      generatedAt: '2026-12-30T00:00:00Z',
      taxonomyVersion: '1',
      taxonomySha256: 'a'.repeat(64),
      categories: [],
      sourceTypes: [],
      shards: [],
      summary: {
        totalModules: 0,
        totalSources: 0,
        unmappedCount: 0,
        excludedByReview: 0,
        fallbackSources: [],
      },
    };
    expect(catalogIndexSchema.parse(sample)).toEqual(sample);
    expect(
      catalogIndexSchema.safeParse({
        ...sample,
        summary: { ...sample.summary, fallbackSources: 0 },
      }).success,
    ).toBe(false);
  });
});
