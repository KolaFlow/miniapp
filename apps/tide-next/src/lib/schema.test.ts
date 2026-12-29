import { describe, expect, it } from 'vitest';
import { z } from 'zod';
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
});
