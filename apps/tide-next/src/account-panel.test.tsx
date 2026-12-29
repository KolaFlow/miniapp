import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AccountPanel } from './AccountPanel';

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderPanel(fetchImpl: (input: RequestInfo | URL) => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(fetchImpl));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AccountPanel />
    </QueryClientProvider>,
  );
}

describe('AccountPanel 行为', () => {
  it('会话 401 时展示未登录态与双提供方登录按钮', async () => {
    renderPanel(async () => jsonResponse({ error: 'login_required' }, 401));
    expect(await screen.findByText('未登录')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Telegram 登录' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'GitHub 登录' })).toBeEnabled();
    vi.unstubAllGlobals();
  });

  it('授权起点被篡改（非白名单 origin）时拒绝跳转并给出可重试提示', async () => {
    const user = userEvent.setup();
    renderPanel(async (input) =>
      String(input).includes('/v1/session')
        ? jsonResponse({ error: 'login_required' }, 401)
        : jsonResponse({ url: 'https://evil.example/oauth' }),
    );
    await screen.findByText('未登录');
    await user.click(screen.getByRole('button', { name: 'Telegram 登录' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('操作失败，请重试。');
    vi.unstubAllGlobals();
  });

  it('绑定码为空时确认绑定按钮禁用', async () => {
    const accountId = 'a'.repeat(43);
    renderPanel(async (input) =>
      String(input).includes('/v1/session')
        ? jsonResponse({ account_id: accountId, providers: ['telegram'], member: false })
        : jsonResponse({ ok: true }),
    );
    expect(await screen.findByText('无会员权益')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认绑定' })).toBeDisabled();
    vi.unstubAllGlobals();
  });
});
