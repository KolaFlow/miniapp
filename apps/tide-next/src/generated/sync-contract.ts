// Generated from sync-contract.json by scripts/contracts.mjs. Do not edit.
// SHA-256 4e09d14eb8a8125a234add1d9695e9ecdd7b22f29f52b921b31fb9006b9d6601

export type Id = string;
export type AuthorName = string;
export type OpId = string;
export type Revision = number;
export type Timestamp = number;
export type Operation =
  | {
      type: 'fav_add';
      item_id: Id;
    }
  | {
      type: 'fav_remove';
      item_id: Id;
    }
  | {
      type: 'follow_module';
      target_id: Id;
      version?: string;
      author?: string;
    }
  | {
      type: 'unfollow_module';
      target_id: Id;
    }
  | {
      type: 'follow_author';
      target_id: AuthorName;
    }
  | {
      type: 'unfollow_author';
      target_id: AuthorName;
    }
  | {
      type: 'mark_read';
      item_id: Id;
      version: string;
      catalog_seq?: number;
    };

export interface SyncContract {
  id: Id;
  authorName: AuthorName;
  opId: OpId;
  revision: Revision;
  timestamp: Timestamp;
  favoriteItem: FavoriteItem;
  followItem: FollowItem;
  readCursor: ReadCursor;
  tombstone: Tombstone;
  syncState: SyncState;
  operation: Operation;
  mutateRequest: MutateRequest;
  mutateResponse: MutateResponse;
  conflictItem: ConflictItem;
  conflictError: ConflictError;
  legacyCloudPrefs: LegacyCloudPrefs;
  legacyShelf: LegacyShelf;
  legacyProjection: LegacyProjection;
  legacyReconcileRequest: LegacyReconcileRequest;
  error: Error;
}
export interface FavoriteItem {
  item_id: Id;
  updated_at: Timestamp;
  revision: Revision;
}
export interface FollowItem {
  kind: 'module' | 'author';
  target_id: string;
  version: string;
  author: string;
  updated_at: Timestamp;
  revision: Revision;
}
export interface ReadCursor {
  item_id: Id;
  catalog_seq: number;
  version: string;
  updated_at: Timestamp;
  revision: Revision;
}
export interface Tombstone {
  entity: 'favorite' | 'follow_module' | 'follow_author';
  key: string;
  revision: Revision;
  updated_at: Timestamp;
}
export interface SyncState {
  revision: Revision;
  favorites: FavoriteItem[];
  follows: FollowItem[];
  read_cursors: ReadCursor[];
  tombstones: Tombstone[];
}
export interface MutateRequest {
  op_id: OpId;
  base_revision: Revision;
  /**
   * @minItems 1
   * @maxItems 1000
   */
  operations: Operation[];
}
export interface MutateResponse {
  revision: Revision;
  op_id: OpId;
  replayed: boolean;
  state: SyncState;
}
export interface ConflictItem {
  entity: 'favorite' | 'follow_module' | 'follow_author' | 'read_cursor';
  key: string;
  reason: 'tombstoned' | 'modified' | 'read_cursor_ahead';
  server_revision: Revision;
}
export interface ConflictError {
  error: 'revision_conflict';
  server_revision: Revision;
  diff_preview: ConflictItem[];
  server_state: SyncState;
}
export interface LegacyCloudPrefs {
  favs: Id[];
  seen: {
    [k: string]: string;
  };
}
export interface LegacyShelf {
  externalFavs: {
    id: Id;
    at: Timestamp;
  }[];
  following: {
    id: Id;
    version: string;
    author: string;
    at: Timestamp;
  }[];
  authors: {
    name: AuthorName;
    at: Timestamp;
  }[];
}
export interface LegacyProjection {
  revision: Revision;
  truncated: false;
  cloudPrefs: LegacyCloudPrefs;
  shelf: LegacyShelf;
}
export interface LegacyReconcileRequest {
  op_id: OpId;
  base_revision: Revision;
  cloudPrefs: LegacyCloudPrefs;
  shelf: LegacyShelf;
}
export interface Error {
  error:
    | 'forbidden'
    | 'csrf'
    | 'login_required'
    | 'invalid_body'
    | 'not_found'
    | 'op_id_payload_mismatch'
    | 'sync_unavailable';
}
