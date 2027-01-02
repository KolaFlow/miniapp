import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from './components/Button';
import { Card } from './components/Card';
import { clearPendingDetail, formatDeepLinkQuery, pendingDetail } from './lib/legacy';
import {
  fetchLegacyProjection,
  fetchSyncState,
  loadGuestFavs,
  type MutateRequest,
  mutateSync,
  previewGuestImport,
  SyncError,
  type SyncOperation,
  type SyncState,
  saveGuestFavs,
} from './sync';

const PRESSED_CLASS = 'aria-[pressed=true]:border-brand aria-[pressed=true]:text-brand';

const modules = [
  { id: 'r1-alpha', label: '晨光', author: 'R1 Studio' },
  { id: 'r1-beta', label: '海风', author: 'R1 Studio' },
  { id: 'r1-gamma', label: '夜航', author: 'R1 Lab' },
];
const version = '1.0.0';

export function SyncPanel({
  accountId,
  embedded,
  member,
}: {
  accountId: string | null;
  embedded: boolean;
  member: boolean;
}) {
  const [detailId, setDetailId] = useState(pendingDetail);
  const detail = modules.find((item) => item.id === detailId);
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
    mutationFn: ({ request }: { request: MutateRequest; importIds?: string[] }) =>
      mutateSync(request, embedded),
    retry: (n, e) => n < 1 && e instanceof TypeError,
    onSuccess: ({ state: updated }, { importIds }) => {
      if (!client.getQueryState(key)) return;
      projection.reset();
      client.setQueryData<SyncState>(key, (old) =>
        old && old.revision > updated.revision ? old : updated,
      );
      if (importIds) {
        const saved = new Set(updated.favorites.map((item) => item.item_id));
        const imported = new Set(importIds.filter((id) => saved.has(id)));
        const pending = loadGuestFavs().filter((id) => !imported.has(id));
        saveGuestFavs(pending);
        setGuest(pending);
      }
      setPreview(false);
      setMessage('已同步');
    },
    onError: (error) => {
      if (!client.getQueryState(key)) return;
      projection.reset();
      if (error instanceof SyncError && error.conflict) {
        const conflict = error.conflict;
        client.setQueryData<SyncState>(key, (old) =>
          old && old.revision > conflict.server_state.revision ? old : conflict.server_state,
        );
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
  function submit(operations: SyncOperation[], importIds?: string[]) {
    if (!state || busy || !operations.length) return;
    setMessage('');
    write.mutate({
      request: { op_id: crypto.randomUUID(), base_revision: state.revision, operations },
      importIds,
    });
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
    <Card
      className="wrap-anywhere [&_p]:m-0 [&_p]:py-[8px] [&_p]:text-muted"
      title="同步测试目录"
      label="同步测试目录"
      actions={
        accountId && (
          <Button
            disabled={busy}
            onClick={() => {
              setMessage('');
              projection.reset();
              setPreview(false);
              void query.refetch();
            }}
          >
            刷新同步
          </Button>
        )
      }
    >
      {detail && (
        <section aria-label="待查看详情">
          {!accountId ? (
            <p>登录后核验权益并查看详情。</p>
          ) : !member ? (
            <p>当前账户无查看权益。</p>
          ) : (
            <>
              <h3>{detail.label} · 模块详情</h3>
              <p>
                {detail.author} · v{version}
              </p>
            </>
          )}
          <Button
            onClick={() => {
              clearPendingDetail();
              setDetailId(null);
            }}
          >
            关闭详情
          </Button>
        </section>
      )}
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
              <Button onClick={() => setPreview(!preview)} disabled={busy}>
                预览访客收藏
              </Button>
              {preview && (
                <>
                  <p>
                    可导入 {pending.toAdd.join('、') || '无'} · 已收藏{' '}
                    {pending.alreadySynced.length} · 已删除 {pending.tombstoned.length}
                  </p>
                  <Button
                    disabled={busy || !pending.toAdd.length}
                    onClick={() =>
                      submit(
                        pending.toAdd.map((item_id) => ({ type: 'fav_add', item_id })),
                        pending.toAdd,
                      )
                    }
                  >
                    确认导入
                  </Button>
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
              <article
                key={item.id}
                aria-label={item.label}
                className="border-0 border-t border-solid border-border py-[12px]"
              >
                <strong>{item.label}</strong>
                <a
                  href={`/?${formatDeepLinkQuery({ pending: `/detail/${item.id}` }).query}`}
                  className="ml-[10px] rounded-[4px] text-brand underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  查看详情
                </a>
                <span className="ml-[10px] text-[0.9rem] text-muted">
                  {item.author} · v{version}
                </span>
                <div className="mt-[8px] flex flex-wrap items-center gap-[8px]">
                  <Button
                    aria-pressed={saved}
                    className={PRESSED_CLASS}
                    disabled={busy}
                    onClick={() => toggleFavorite(item.id, saved)}
                  >
                    {saved ? '取消收藏' : '收藏'}
                  </Button>
                  {state && (
                    <>
                      <Button
                        aria-pressed={followed}
                        className={PRESSED_CLASS}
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
                      </Button>
                      <Button
                        disabled={busy || read}
                        onClick={() => submit([{ type: 'mark_read', item_id: item.id, version }])}
                      >
                        {read ? '已读' : '标为已读'}
                      </Button>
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
                <Button
                  key={author}
                  className={`mr-[8px] mb-[10px] ${PRESSED_CLASS}`}
                  disabled={busy}
                  aria-pressed={followed}
                  onClick={() =>
                    submit([
                      { type: followed ? 'unfollow_author' : 'follow_author', target_id: author },
                    ])
                  }
                >
                  {followed ? '取消关注' : '关注作者'} {author}
                </Button>
              );
            })}
          {state && !embedded && (
            <div>
              <Button disabled={projection.isPending || busy} onClick={() => projection.mutate()}>
                读取旧版投影
              </Button>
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
    </Card>
  );
}
