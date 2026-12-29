import { z } from 'zod';
import schema from '../tide-next-api.json';

function validator<T>(key: keyof typeof schema.$defs) {
  const input = { ...schema, $ref: `#/$defs/${key}` };
  return z.fromJSONSchema(input as Parameters<typeof z.fromJSONSchema>[0]) as z.ZodType<T>;
}

export interface CatalogIndex {
  schemaVersion: number;
  snapshotVersion: string;
  generatedAt: string;
  taxonomyVersion: string;
  categories: unknown[];
  sourceTypes: unknown[];
  shards: unknown[];
  summary: {
    totalModules: number;
    totalSources: number;
    unmappedCount: number;
    excludedByReview: number;
    fallbackSources: number;
  };
}

const catalogIndexSchema = validator<CatalogIndex>('catalogIndexResponse');

export async function fetchCatalogIndex(): Promise<CatalogIndex> {
  const response = await fetch('/catalog/index', {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`catalog/index HTTP ${response.status}`);
  return catalogIndexSchema.parse(await response.json());
}
