import schema from '../sync-contract.json';
import { contractValidator } from './lib/schema';

export const RECENT_SEARCHES_KEY = 'tide-next:recent-searches';
export const LOCAL_HISTORY_KEY = 'tide-next:local-history';
export const GUEST_FAVS_KEY = 'tide-next:guest-favs';

export interface SyncFavorite {
  item_id: string;
  updated_at: number;
  revision: number;
}

export interface SyncFollow {
  kind: 'module' | 'author';
  target_id: string;
  version: string;
  author: string;
  updated_at: number;
  revision: number;
}

export interface SyncReadCursor {
  item_id: string;
  catalog_seq: number;
  version: string;
  updated_at: number;
  revision: number;
}

export interface SyncTombstone {
  entity: 'favorite' | 'follow_module' | 'follow_author';
  key: string;
  revision: number;
  updated_at: number;
}

export interface SyncState {
  revision: number;
  favorites: SyncFavorite[];
  follows: SyncFollow[];
  read_cursors: SyncReadCursor[];
  tombstones: SyncTombstone[];
}

export type SyncOperation =
  | { type: 'fav_add'; item_id: string }
  | { type: 'fav_remove'; item_id: string }
  | { type: 'follow_module'; target_id: string; version?: string; author?: string }
  | { type: 'unfollow_module'; target_id: string }
  | { type: 'follow_author'; target_id: string }
  | { type: 'unfollow_author'; target_id: string }
  | { type: 'mark_read'; item_id: string; version: string; catalog_seq?: number };

export interface MutateResponse {
  revision: number;
  op_id: string;
  replayed: boolean;
  state: SyncState;
}

export interface ConflictErrorPayload {
  error: 'revision_conflict';
  server_revision: number;
  diff_preview: Array<{
    entity: 'favorite' | 'follow_module' | 'follow_author' | 'read_cursor';
    key: string;
    reason: 'tombstoned' | 'modified' | 'read_cursor_ahead';
    server_revision: number;
  }>;
  server_state: SyncState;
}

export interface LegacyProjection {
  revision: number;
  truncated: false;
  cloudPrefs: { favs: string[]; seen: Record<string, string> };
  shelf: {
    externalFavs: Array<{ id: string; at: number }>;
    following: Array<{ id: string; version: string; author: string; at: number }>;
    authors: Array<{ name: string; at: number }>;
  };
}

const syncStateSchema = contractValidator<SyncState, typeof schema>(schema, 'syncState');
const mutateResponseSchema = contractValidator<MutateResponse, typeof schema>(
  schema,
  'mutateResponse',
);
const conflictErrorSchema = contractValidator<ConflictErrorPayload, typeof schema>(
  schema,
  'conflictError',
);
const legacyProjectionSchema = contractValidator<LegacyProjection, typeof schema>(
  schema,
  'legacyProjection',
);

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
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-R1-CSRF': '1' },
      body: JSON.stringify(body),
    }),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SyncError('sync_unavailable');
  }
  if (!response.ok) {
    const conflict = conflictErrorSchema.safeParse(payload);
    if (conflict.success) throw new SyncError('revision_conflict', conflict.data);
    const code =
      payload &&
      typeof payload === 'object' &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : 'sync_unavailable';
    throw new SyncError(code);
  }
  return payload;
}

export async function fetchSyncState(embedded = false): Promise<SyncState> {
  return syncStateSchema.parse(await api(embedded ? '/v1/tg/sync/state' : '/v1/sync/state'));
}

export async function mutateSync(
  input: { op_id: string; base_revision: number; operations: SyncOperation[] },
  embedded = false,
): Promise<MutateResponse> {
  return mutateResponseSchema.parse(
    await api(embedded ? '/v1/tg/sync/mutate' : '/v1/sync/mutate', input),
  );
}

export async function fetchLegacyProjection(): Promise<LegacyProjection> {
  return legacyProjectionSchema.parse(await api('/v1/sync/legacy-projection'));
}

export async function reconcileLegacy(input: {
  op_id: string;
  base_revision: number;
  cloudPrefs: LegacyProjection['cloudPrefs'];
  shelf: LegacyProjection['shelf'];
}): Promise<MutateResponse> {
  return mutateResponseSchema.parse(await api('/v1/sync/legacy-reconcile', input));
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
    return parsed
      .values()
      .filter(
        (x): x is LocalHistoryEntry =>
          Boolean(x) && typeof x.id === 'string' && typeof x.at === 'number',
      )
      .toArray();
  } catch {
    return [];
  }
}

export function saveLocalHistory(
  entries: LocalHistoryEntry[],
  storage: Storage = localStorage,
): void {
  try {
    storage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(entries.values().take(60).toArray()));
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
    return parsed
      .values()
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .toArray();
  } catch {
    return [];
  }
}

export function saveRecentSearches(items: string[], storage: Storage = localStorage): void {
  try {
    storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.values().take(20).toArray()));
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
    return [
      ...new Set(parsed.values().filter((x): x is string => typeof x === 'string' && x.length > 0)),
    ];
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
  const active = new Set(serverState.favorites.values().map((f) => f.item_id));
  const tombstonedSet = new Set(
    serverState.tombstones
      .values()
      .filter((t) => t.entity === 'favorite')
      .map((t) => t.key),
  );
  const tombstoned = [...guest.intersection(tombstonedSet)];
  const remaining = guest.difference(tombstonedSet);
  const alreadySynced = [...remaining.intersection(active)];
  const toAdd = [...remaining.difference(active)];
  return { toAdd, alreadySynced, tombstoned };
}
