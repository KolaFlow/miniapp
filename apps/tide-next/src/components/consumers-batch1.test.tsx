import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountPanel } from '../AccountPanel';
import { HomePage } from '../pages/Home';
import { useAppStore } from '../state/app';
import { BROWSER_SESSION } from '../telegram/adapter';

afterEach(() => {
  useAppStore.getState().setSession({ ...BROWSER_SESSION });
  vi.unstubAllGlobals();
});

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('消费点迁移集成', () => {
  it('HomePage 普通浏览器徽章使用 Lucide world/sun 图标且无 sprite 引用', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('manifest.json')) {
          return jsonResponse({
            schemaVersion: 1,
            generator: 'tide-next',
            files: {},
          });
        }
        return jsonResponse({ error: 'login_required' }, 401);
      }),
    );
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('icon-ti-world')).toHaveAttribute('data-icon', 'ti-world');
    expect(screen.getByTestId('icon-ti-sun')).toHaveAttribute('aria-hidden', 'true');
    expect(document.querySelector('use')).toBeNull();
  });

  it('HomePage Telegram 深色会话徽章使用 Telegram 纸飞机与月亮图标', async () => {
    useAppStore.getState().setSession({
      insideTelegram: true,
      colorScheme: 'dark',
      initDataRaw: null,
      platform: 'ios',
      webAppVersion: '8.0',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'login_required' }, 401)),
    );
    renderWithQuery(<HomePage />);
    expect(await screen.findByTestId('icon-ti-brand-telegram')).toBeInTheDocument();
    expect(screen.getByTestId('icon-ti-moon')).toBeInTheDocument();
    expect(screen.getByText(/Telegram 容器/)).toBeInTheDocument();
  });

  it('AccountPanel 真实登录异步期间 loading 阻止重复点击且保留可访问名称', async () => {
    const user = userEvent.setup();
    let release!: (res: Response) => void;
    const gate = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v1/session') && init?.method !== 'POST') {
        return jsonResponse({ error: 'login_required' }, 401);
      }
      return gate;
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithQuery(<AccountPanel />);
    const loginBtn = await screen.findByRole('button', { name: 'Telegram 登录' });
    await user.click(loginBtn);
    await waitFor(() => expect(loginBtn).toHaveAttribute('aria-busy', 'true'));
    expect(loginBtn).toBeDisabled();
    await user.click(loginBtn);
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    release(jsonResponse({ error: 'provider_error' }, 503));
    await waitFor(() => expect(loginBtn).toBeEnabled());
    expect(loginBtn).not.toHaveAttribute('aria-busy');
  });
});
