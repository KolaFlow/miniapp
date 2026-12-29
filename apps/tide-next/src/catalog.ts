import { queryOptions } from '@tanstack/react-query';
import schema from '../tide-next-api.json';
import { contractValidator } from './lib/schema';

export interface CatalogIndex {
  schemaVersion: number;
  snapshotVersion: string;
  generatedAt: string;
  taxonomyVersion: string;
  taxonomySha256: string;
  categories: unknown[];
  sourceTypes: unknown[];
  shards: unknown[];
  summary: {
    totalModules: number;
    totalSources: number;
    unmappedCount: number;
    excludedByReview: number;
    fallbackSources: unknown[];
  };
}

export const catalogIndexSchema = contractValidator<CatalogIndex, typeof schema>(
  schema,
  'catalogIndexResponse',
);

export async function fetchCatalogIndex(): Promise<CatalogIndex> {
  const response = await fetch('/catalog/index', {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`catalog/index HTTP ${response.status}`);
  return catalogIndexSchema.parse(await response.json());
}

export const catalogIndexQueryOptions = queryOptions({
  queryKey: ['catalog-index'],
  queryFn: fetchCatalogIndex,
  retry: false,
  staleTime: 60_000,
});
