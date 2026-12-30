import { z } from 'zod';
import type auth from '../../auth-contract.json';
import type sync from '../../sync-contract.json';
import type catalog from '../../tide-next-api.json';
import type { AuthContract } from '../generated/auth-contract';
import type { SyncContract } from '../generated/sync-contract';
import type { CatalogContract } from '../generated/tide-next-api';
import { getOrInsertComputed, weakGetOrInsertComputed } from './es-compat';

type JsonSchemaDocument = typeof auth | typeof sync | typeof catalog;
type Definitions<S> = S extends typeof auth
  ? AuthContract
  : S extends typeof sync
    ? SyncContract
    : CatalogContract;

const validatorCache = new WeakMap<JsonSchemaDocument, Map<string, z.ZodType>>();

export function contractValidator<
  S extends JsonSchemaDocument,
  K extends keyof Definitions<S> & keyof S['$defs'] & string,
>(schema: S, key: K): z.ZodType<Definitions<S>[K]> {
  const byKey = weakGetOrInsertComputed(validatorCache, schema, () => new Map());
  return getOrInsertComputed(byKey, key, () => {
    const input = { ...schema, $ref: `#/$defs/${key}` };
    return z.fromJSONSchema(input as unknown as Parameters<typeof z.fromJSONSchema>[0]);
  }) as z.ZodType<Definitions<S>[K]>;
}
