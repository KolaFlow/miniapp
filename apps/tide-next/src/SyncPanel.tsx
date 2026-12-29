import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import styles from './SyncPanel.module.css';
import {
  fetchLegacyProjection,
  fetchSyncState,
  loadGuestFavs,
  mutateSync,
  previewGuestImport,
  SyncError,
  type SyncOperation,
  type SyncState,
  saveGuestFavs,
} from './sync';

const modules = [
  { id: 'r1-alpha', label: '晨光', author: 'R1 Studio' },
  { id: 'r1-beta', label: '海风', author: 'R1 Studio' },
  { id: 'r1-gamma', label: '夜航', author: 'R1 Lab' },
];
const version = '1.0.0';

export function SyncPanel({
  accountId,
  embedded,
}: {
  accountId: string | null;
  embedded: boolean;
}) {
  const client = useQueryClient();
  const [guest, setGuest] = useState(() => loadGuestFavs());
  const [preview, setPreview] = useState(false);
  const [message, setMessage] = useState('');
  const key = ['r1-sync', accountId, embedded] as const;
  const query = useQuery({
    queryKey: key,
    enabled: !!accountId,
    queryFn: () => fetchSyncState(embedded),
    refetchOnWindowFocus: 'always',
    retry: false,
  });
  const state = query.data;
  const write = useMutation({
    mutationFn: (input: { op_id: string; base_revision: number; operations: SyncOperation[] }) =>
      mutateSync(input, embedded),
    retry: (n, e) => n < 1 && !(e instanceof SyncError),
    onSuccess: ({ state: updated }, input) => {
      projection.reset();
      client.setQueryData<SyncState>(key, (old) =>
        old && old.revision > updated.revision ? old : updated,
      );
      if (input.operations.every((op) => op.type === 'fav_add')) {
        const saved = new Set(updated.favorites.map((item) => item.item_id));
        const pending = loadGuestFavs().filter((id) => !saved.has(id));
        saveGuestFavs(pending);
        setGuest(pending);
      }
      setPreview(false);
      setMessage('已同步');
    },
    onError: (error) => {
      projection.reset();
      if (error instanceof SyncError && error.conflict) {
        const conflict = error.conflict;
        client.setQueryData(key, conflict.server_state);
        const changed = conflict.diff_preview.map((item) => item.key).join('、');
        setMessage(
          '其他设备已更新，已载入最新状态。' +
            (changed ? `请核对 ${changed} 后重试。` : '请核对后重试。'),
        );
      } else {
        setMessage('同步失败，请刷新后重试。');
        void query.refetch();
      }
      setPreview(false);
    },
  });
  const projection = useMutation({ mutationFn: fetchLegacyProjection });
  const busy = write.isPending || query.isFetching;
  function submit(operations: SyncOperation[]) {
    if (!state || busy || !operations.length) return;
    setMessage('');
    write.mutate({ op_id: crypto.randomUUID(), base_revision: state.revision, operations });
  }
  function toggleFavorite(id: string, active: boolean) {
    if (accountId) {
      submit([{ type: active ? 'fav_remove' : 'fav_add', item_id: id }]);
      return;
    }
    const next = active ? guest.filter((item) => item !== id) : [...guest, id];
    saveGuestFavs(next);
    setGuest(next);
  }
  const pending = state ? previewGuestImport(guest, state) : null;
  return (
    <section className={styles.panel} aria-label="同步测试目录">
      <header>
        <h2>同步测试目录</h2>
        {accountId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setMessage('');
              void query.refetch();
            }}
          >
            刷新同步
          </button>
        )}
      </header>
      {accountId && query.isError ? (
        <p role="alert">无法读取同步状态，请刷新。</p>
      ) : accountId && !state ? (
        <p>正在读取同步状态…</p>
      ) : (
        <>
          <p>{state ? `同步版本 ${state.revision}` : '访客收藏仅保存在本机，登录后可预览导入。'}</p>
          {message && <p role="status">{message}</p>}
          {pending && guest.length > 0 && (
            <div>
              <button type="button" onClick={() => setPreview(!preview)} disabled={busy}>
                预览访客收藏
              </button>
              {preview && (
                <>
                  <p>
                    可导入 {pending.toAdd.join('、') || '无'} · 已收藏{' '}
                    {pending.alreadySynced.length} · 已删除 {pending.tombstoned.length}
                  </p>
                  <button
                    type="button"
                    disabled={busy || !pending.toAdd.length}
                    onClick={() =>
                      submit(pending.toAdd.map((item_id) => ({ type: 'fav_add', item_id })))
                    }
                  >
                    确认导入
                  </button>
                </>
              )}
            </div>
          )}
          {modules.map((item) => {
            const saved = state
              ? state.favorites.some((f) => f.item_id === item.id)
              : guest.includes(item.id);
            const followed = state?.follows.some(
              (f) => f.kind === 'module' && f.target_id === item.id,
            );
            const read = state?.read_cursors.some(
              (c) => c.item_id === item.id && c.version === version,
            );
            return (
              <article key={item.id} aria-label={item.label}>
                <strong>{item.label}</strong>
                <span>
                  {item.author} · v{version}
                </span>
                <div className={styles.actions}>
                  <button
                    type="button"
                    aria-pressed={saved}
                    disabled={busy}
                    onClick={() => toggleFavorite(item.id, saved)}
                  >
                    {saved ? '取消收藏' : '收藏'}
                  </button>
                  {state && (
                    <>
                      <button
                        type="button"
                        aria-pressed={followed}
                        disabled={busy}
                        onClick={() =>
                          submit([
                            followed
                              ? { type: 'unfollow_module', target_id: item.id }
                              : {
                                  type: 'follow_module',
                                  target_id: item.id,
                                  version,
                                  author: item.author,
                                },
                          ])
                        }
                      >
                        {followed ? '取消关注' : '关注模块'}
                      </button>
                      <button
                        type="button"
                        disabled={busy || read}
                        onClick={() => submit([{ type: 'mark_read', item_id: item.id, version }])}
                      >
                        {read ? '已读' : '标为已读'}
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
          {state &&
            [...new Set(modules.map((item) => item.author))].map((author) => {
              const followed = state.follows.some(
                (f) => f.kind === 'author' && f.target_id === author,
              );
              return (
                <button
                  key={author}
                  type="button"
                  disabled={busy}
                  aria-pressed={followed}
                  onClick={() =>
                    submit([
                      { type: followed ? 'unfollow_author' : 'follow_author', target_id: author },
                    ])
                  }
                >
                  {followed ? '取消关注' : '关注作者'} {author}
                </button>
              );
            })}
          {state && !embedded && (
            <div>
              <button
                type="button"
                disabled={projection.isPending || busy}
                onClick={() => projection.mutate()}
              >
                读取旧版投影
              </button>
              {projection.isError && <p role="alert">旧版投影读取失败。</p>}
              {projection.data && (
                <p>
                  版本 {projection.data.revision} · 收藏{' '}
                  {projection.data.cloudPrefs.favs.length +
                    projection.data.shelf.externalFavs.length}{' '}
                  · 关注{' '}
                  {projection.data.shelf.following.length + projection.data.shelf.authors.length} ·
                  已读 {Object.keys(projection.data.cloudPrefs.seen).length}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
