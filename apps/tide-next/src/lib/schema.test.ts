import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type CatalogIndex, catalogIndexSchema } from '../catalog';
import { contractValidator } from './schema';

describe('contractValidator（ES2026 WeakMap/Map.getOrInsertComputed 缓存）', () => {
  it('同一 schema 与 definition key 返回同一编译后校验器实例', () => {
    const schema = {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $defs: {
        ok: {
          type: 'object',
          required: ['ok'],
          additionalProperties: false,
          properties: { ok: { const: true } },
        },
      },
    };
    const first = contractValidator<{ ok: true }, typeof schema>(schema, 'ok');
    const second = contractValidator<{ ok: true }, typeof schema>(schema, 'ok');
    expect(second).toBe(first);
    expect(first).toBeInstanceOf(z.ZodType);
    expect(first.parse({ ok: true })).toEqual({ ok: true });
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
