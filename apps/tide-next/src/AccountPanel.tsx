import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  AuthError,
  callbackError,
  clearAccount,
  createLink,
  finishLink,
  logout,
  readSession,
  signInEmbedded,
  start,
  unlink,
} from './auth';
import { SyncPanel } from './SyncPanel';
import { useAppStore } from './state/app';

const messages: Record<string, string> = {
  cancelled: '已取消授权，可以重新登录。',
  state_mismatch: '登录状态已失效，请重新发起登录。',
  code_expired: '授权码已过期，请重新登录。',
  provider_error: '授权服务暂时不可用，请重试。',
  github_already_bound: 'GitHub 已绑定其他账户，请先在原账户解绑。',
  tg_already_bound: 'Telegram 已绑定其他账户，请先在原账户解绑。',
  reauth_required: '请先重新验证已有登录方式。',
  wrong_identity: '请使用当前账户已绑定的身份验证。',
  binding_required: '请先在网页端登录 Telegram，再用双端绑定码确认身份。',
  unlink_denied: '请重新验证身份，并保留至少一种登录方式。',
  link_conflict: '此 Telegram 身份已被占用。',
  invalid_link: '绑定码无效或已过期。',
  replay: '请重新打开 Telegram 小程序获取新的登录凭据。',
};

export function AccountPanel() {
  const client = useQueryClient();
  const { insideTelegram, initDataRaw } = useAppStore((s) => s.session);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const code = callbackError();
    if (code) setError(code);
  }, []);
  const query = useQuery({
    queryKey: ['r1-session', insideTelegram],
    queryFn: () => readSession(insideTelegram),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
  const account = query.data;
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearAccount(client);
        setTicket('');
        window.location.reload();
      }
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
  }, [client]);
  async function run(operation: () => Promise<void>) {
    setError(null);
    setNotice('');
    setBusy(true);
    try {
      await operation();
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'provider_error');
    } finally {
      setBusy(false);
    }
  }
  const providers = ['telegram', 'github'] as const;
  return (
    <section aria-label="账户">
      {error && <p role="alert">{messages[error] ?? '操作失败，请重试。'}</p>}
      {notice && <p role="status">{notice}</p>}
      {query.isError ? (
        <button type="button" onClick={() => query.refetch()}>
          重试账户检查
        </button>
      ) : query.isFetching ? (
        <p>正在检查登录状态…</p>
      ) : account ? (
        <>
          <p>{account.member ? '会员权益有效' : '无会员权益'}</p>
          <button type="button" onClick={() => query.refetch()}>
            刷新权益
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                setTicket('');
                await logout(client, insideTelegram);
                location.replace('/');
              })
            }
          >
            退出登录
          </button>
          {!insideTelegram &&
            providers.map((provider) => {
              const label = provider === 'github' ? 'GitHub' : 'Telegram';
              return account.providers.includes(provider) ? (
                <div key={provider}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => start(provider, 'reauth'))}
                  >
                    重新验证 {label}
                  </button>
                  {account.providers.length > 1 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await unlink(provider);
                          clearAccount(client);
                          location.replace('/');
                        })
                      }
                    >
                      解绑 {label}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  key={provider}
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => start(provider, 'bind'))}
                >
                  绑定 {label}
                </button>
              );
            })}
          {!insideTelegram && account.providers.includes('telegram') && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await finishLink(ticket);
                  setTicket('');
                  setNotice('双端绑定已确认。');
                  await query.refetch();
                });
              }}
            >
              <label>
                双端绑定码
                <input
                  value={ticket}
                  onChange={(e) => setTicket(e.target.value)}
                  autoComplete="off"
                />
              </label>
              <button type="submit" disabled={busy || !ticket}>
                确认绑定
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <p>未登录</p>
          {insideTelegram && initDataRaw ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await signInEmbedded(initDataRaw);
                    await query.refetch();
                  })
                }
              >
                在 Telegram 登录
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(async () => setTicket(await createLink(initDataRaw)))}
              >
                生成双端绑定码
              </button>
              {ticket && (
                <p>
                  仅在自己的网页账户中使用，五分钟内有效。<code>{ticket}</code>
                </p>
              )}
            </>
          ) : (
            providers.map((provider) => (
              <button
                type="button"
                key={provider}
                disabled={busy}
                onClick={() => run(() => start(provider, 'login'))}
              >
                {provider === 'github' ? 'GitHub' : 'Telegram'} 登录
              </button>
            ))
          )}
        </>
      )}
      {!query.isError && !query.isFetching && (
        <SyncPanel
          key={account?.account_id ?? 'guest'}
          accountId={account?.account_id ?? null}
          embedded={insideTelegram}
        />
      )}
    </section>
  );
}
