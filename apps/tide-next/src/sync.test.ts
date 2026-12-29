import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearRecentSearches,
  fetchLegacyProjection,
  fetchSyncState,
  loadGuestFavs,
  loadLocalHistory,
  loadRecentSearches,
  mutateSync,
  previewGuestImport,
  reconcileLegacy,
  SyncError,
  type SyncState,
  saveGuestFavs,
  saveLocalHistory,
  saveRecentSearches,
} from './sync';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const baseState: SyncState = {
  revision: 2,
  favorites: [{ item_id: 'own-alpha', updated_at: 1700000000, revision: 1 }],
  follows: [],
  read_cursors: [
    { item_id: 'own-alpha', catalog_seq: 2, version: '1.1.0', updated_at: 1700000000, revision: 2 },
  ],
  tombstones: [{ entity: 'favorite', key: 'own-deleted', revision: 2, updated_at: 1700000000 }],
};

describe('sync client', () => {
  it('校验同步状态与冲突预览', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(baseState))
        .mockResolvedValueOnce(
          Response.json(
            {
              error: 'revision_conflict',
              server_revision: 2,
              diff_preview: [
                {
                  entity: 'favorite',
                  key: 'own-deleted',
                  reason: 'tombstoned',
                  server_revision: 2,
                },
              ],
              server_state: baseState,
            },
            { status: 409 },
          ),
        ),
    );
    const state = await fetchSyncState(false);
    expect(state.revision).toBe(2);
    await expect(
      mutateSync({
        op_id: 'op-stale',
        base_revision: 0,
        operations: [{ type: 'fav_add', item_id: 'own-deleted' }],
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof SyncError &&
        err.message === 'revision_conflict' &&
        err.conflict?.diff_preview[0]?.reason === 'tombstoned'
      );
    });
  });

  it('校验旧格式投影不截断且回传对账', async () => {
    const proj = {
      revision: 3,
      truncated: false as const,
      cloudPrefs: { favs: ['own-alpha'], seen: { 'own-alpha': '1.1.0' } },
      shelf: { externalFavs: [{ id: 'ext:one', at: 1700000000 }], following: [], authors: [] },
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(proj))
        .mockResolvedValueOnce(
          Response.json({ revision: 3, op_id: 'op-rec', replayed: false, state: baseState }),
        ),
    );
    const loaded = await fetchLegacyProjection();
    expect(loaded.truncated).toBe(false);
    const rec = await reconcileLegacy({
      op_id: 'op-rec',
      base_revision: 3,
      cloudPrefs: loaded.cloudPrefs,
      shelf: loaded.shelf,
    });
    expect(rec.state.revision).toBe(2);
  });

  it('访客临时收藏预览区分新增、已同步与已删除墓碑', () => {
    saveGuestFavs(['own-alpha', 'own-deleted', 'own-new', 'own-new']);
    const preview = previewGuestImport(loadGuestFavs(), baseState);
    expect(preview).toEqual({
      toAdd: ['own-new'],
      alreadySynced: ['own-alpha'],
      tombstoned: ['own-deleted'],
    });
  });

  it('本机历史与最近搜索隔离保存，最近搜索可独立清理', () => {
    saveLocalHistory([{ id: 'own-alpha', at: 1700000000 }]);
    saveRecentSearches(['adblock', 'youtube']);
    expect(loadLocalHistory()).toHaveLength(1);
    expect(loadRecentSearches()).toEqual(['adblock', 'youtube']);
    clearRecentSearches();
    expect(loadRecentSearches()).toEqual([]);
    expect(loadLocalHistory()).toHaveLength(1);
  });
});
