import { z } from 'zod';
import { getOrInsertComputed, weakGetOrInsertComputed } from './es-compat';

type JsonSchemaDocument = {
  $defs: Record<string, unknown>;
};

const validatorCache = new WeakMap<JsonSchemaDocument, Map<string, z.ZodType>>();

export function contractValidator<T, S extends JsonSchemaDocument>(
  schema: S,
  key: keyof S['$defs'] & string,
): z.ZodType<T> {
  const byKey = weakGetOrInsertComputed(validatorCache, schema, () => new Map());
  return getOrInsertComputed(byKey, key, () => {
    const input = { ...schema, $ref: `#/$defs/${key}` };
    return z.fromJSONSchema(input as unknown as Parameters<typeof z.fromJSONSchema>[0]);
  }) as z.ZodType<T>;
}
