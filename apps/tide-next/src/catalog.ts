import { queryOptions } from '@tanstack/react-query';
import schema from '../tide-next-api.json';
import type { CatalogIndexResponse } from './generated/tide-next-api';
import { contractValidator } from './lib/schema';

export type CatalogIndex = CatalogIndexResponse;
export const catalogIndexSchema = contractValidator(schema, 'catalogIndexResponse');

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
