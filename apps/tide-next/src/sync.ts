import type { SyncContract } from './generated/sync-contract';
import { setDifference, setIntersection } from './lib/es-compat';
import { contractValidator } from './lib/schema';
import { launchHeaders } from './telegram/adapter';

export const RECENT_SEARCHES_KEY = 'tide-next:recent-searches';
export const LOCAL_HISTORY_KEY = 'tide-next:local-history';
export const GUEST_FAVS_KEY = 'tide-next:guest-favs';

export type SyncFavorite = SyncContract['favoriteItem'];
export type SyncFollow = SyncContract['followItem'];
export type SyncReadCursor = SyncContract['readCursor'];
export type SyncTombstone = SyncContract['tombstone'];
export type SyncState = SyncContract['syncState'];
export type SyncOperation = SyncContract['operation'];
export type MutateRequest = SyncContract['mutateRequest'];
export type MutateResponse = SyncContract['mutateResponse'];
export type ConflictErrorPayload = SyncContract['conflictError'];
export type LegacyProjection = SyncContract['legacyProjection'];

type SyncSchema = typeof import('../sync-contract.json');

let syncSchemaPromise: Promise<SyncSchema> | null = null;

async function loadSyncSchema(): Promise<SyncSchema> {
  if (!syncSchemaPromise) {
    syncSchemaPromise = import('../sync-contract.json').then((m) => {
      const mod = m as SyncSchema & { default?: SyncSchema };
      return mod.default ?? mod;
    });
  }
  const pending = syncSchemaPromise;
  try {
    return await pending;
  } catch {
    if (syncSchemaPromise === pending) syncSchemaPromise = null;
    throw new SyncError('sync_unavailable');
  }
}

export class SyncError extends Error {
  readonly conflict?: ConflictErrorPayload;
  constructor(message: string, conflict?: ConflictErrorPayload) {
    super(message);
    this.conflict = conflict;
  }
}

async function api(path: string, body?: object) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: {
      ...(await launchHeaders(path)),
      ...(body && { 'Content-Type': 'application/json', 'X-R1-CSRF': '1' }),
    },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SyncError('sync_unavailable');
  }
  if (!response.ok) {
    const schema = await loadSyncSchema();
    const conflict = contractValidator(schema, 'conflictError').safeParse(payload);
    if (conflict.success) throw new SyncError('revision_conflict', conflict.data);
    const error = contractValidator(schema, 'error').safeParse(payload);
    throw new SyncError(error.success ? error.data.error : 'sync_unavailable');
  }
  return payload;
}

export async function fetchSyncState(embedded = false): Promise<SyncState> {
  const schemaPromise = loadSyncSchema();
  schemaPromise.catch(() => {});
  const payload = await api(embedded ? '/v1/tg/sync/state' : '/v1/sync/state');
  return contractValidator(await schemaPromise, 'syncState').parse(payload);
}

export async function mutateSync(input: MutateRequest, embedded = false): Promise<MutateResponse> {
  const schema = await loadSyncSchema();
  const payload = await api(embedded ? '/v1/tg/sync/mutate' : '/v1/sync/mutate', input);
  return contractValidator(schema, 'mutateResponse').parse(payload);
}

export async function fetchLegacyProjection(): Promise<LegacyProjection> {
  const schemaPromise = loadSyncSchema();
  schemaPromise.catch(() => {});
  const payload = await api('/v1/sync/legacy-projection');
  return contractValidator(await schemaPromise, 'legacyProjection').parse(payload);
}

export async function reconcileLegacy(
  input: SyncContract['legacyReconcileRequest'],
): Promise<MutateResponse> {
  const schema = await loadSyncSchema();
  const payload = await api('/v1/sync/legacy-reconcile', input);
  return contractValidator(schema, 'mutateResponse').parse(payload);
}

// Local-only history (never sent to server).
export interface LocalHistoryEntry {
  id: string;
  at: number;
}

export function loadLocalHistory(storage: Storage = localStorage): LocalHistoryEntry[] {
  try {
    const raw = storage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is LocalHistoryEntry =>
        Boolean(x) && typeof x.id === 'string' && typeof x.at === 'number',
    );
  } catch {
    return [];
  }
}

export function saveLocalHistory(
  entries: LocalHistoryEntry[],
  storage: Storage = localStorage,
): void {
  try {
    storage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(entries.slice(0, 60)));
  } catch {
    // 隐私模式或存储配额耗尽时忽略
  }
}

// Recent searches (cleared on logout).
export function loadRecentSearches(storage: Storage = localStorage): string[] {
  try {
    const raw = storage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveRecentSearches(items: string[], storage: Storage = localStorage): void {
  try {
    storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // 隐私模式或存储配额耗尽时忽略
  }
}

export function clearRecentSearches(storage: Storage = localStorage): void {
  try {
    storage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // 隐私模式或禁用存储时忽略
  }
}

// Guest temporary favorites: preview before user explicitly confirms import after login.
export function loadGuestFavs(storage: Storage = localStorage): string[] {
  try {
    const raw = storage.getItem(GUEST_FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((x): x is string => typeof x === 'string' && x.length > 0))];
  } catch {
    return [];
  }
}

export function saveGuestFavs(ids: string[], storage: Storage = localStorage): void {
  try {
    storage.setItem(GUEST_FAVS_KEY, JSON.stringify([...new Set(ids)]));
  } catch {
    // 隐私模式或存储配额耗尽时忽略
  }
}

export interface GuestImportPreview {
  toAdd: string[];
  alreadySynced: string[];
  tombstoned: string[];
}

export function previewGuestImport(
  guestFavs: string[],
  serverState: SyncState,
): GuestImportPreview {
  const guest = new Set(guestFavs);
  const active = new Set(serverState.favorites.map((f) => f.item_id));
  const tombstonedSet = new Set(
    serverState.tombstones.filter((t) => t.entity === 'favorite').map((t) => t.key),
  );
  const tombstoned = [...setIntersection(guest, tombstonedSet)];
  const remaining = setDifference(guest, tombstonedSet);
  const alreadySynced = [...setIntersection(remaining, active)];
  const toAdd = [...setDifference(remaining, active)];
  return { toAdd, alreadySynced, tombstoned };
}
