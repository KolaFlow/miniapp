import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routeTree } from '../router';

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderExplore(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    routeTree,
    context: { queryClient: client },
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

describe('发现页 URL 筛选参数', () => {
  it('深链 ?s=favs 直接激活收藏筛选', async () => {
    renderExplore('/explore?s=favs');
    expect(await screen.findByRole('link', { name: '收藏' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('非法 status 值经 zod catch 回退为全部', async () => {
    renderExplore('/explore?s=bogus');
    expect(await screen.findByRole('link', { name: '全部' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('点击筛选写入 URL，可分享深链随状态更新', async () => {
    const user = userEvent.setup();
    const router = renderExplore('/explore');
    await screen.findByRole('link', { name: '全部' });
    await user.click(screen.getByRole('link', { name: '更新' }));
    expect(router.state.location.pathname).toBe('/explore');
    expect(router.state.location.search).toMatchObject({ s: 'updated' });
    expect(screen.getByTestId('explore-href')).toHaveTextContent('s=updated');
  });

  it('Beta 通道显示日期筛选，切回稳定通道后 day 参数被清除且 aria-pressed 同步', async () => {
    const user = userEvent.setup();
    const router = renderExplore('/explore?ch=beta&day=2026-12-01');
    expect(await screen.findByLabelText('更新日期')).toHaveValue('2026-12-01');
    expect(screen.getByRole('button', { name: 'Beta 通道' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: '稳定通道' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await user.click(screen.getByRole('button', { name: '稳定通道' }));
    expect(router.state.location.search).not.toHaveProperty('day');
    expect(screen.queryByLabelText('更新日期')).not.toBeInTheDocument();
  });

  it('非法日历日期（如 2026-02-31）经 z.iso.date() 丢弃', async () => {
    const router = renderExplore('/explore?ch=beta&day=2026-02-31');
    expect(await screen.findByLabelText('更新日期')).toHaveValue('');
    expect(router.state.location.search).not.toHaveProperty('day');
  });

  it('稳定通道深链携带 day 参数时自动规范化移除', async () => {
    const router = renderExplore('/explore?ch=stable&day=2026-12-01');
    await screen.findByRole('button', { name: '稳定通道' });
    expect(router.state.location.search).not.toHaveProperty('day');
  });

  it('搜索关键词写入 URL 并可通过清除按钮移除', async () => {
    const user = userEvent.setup();
    const router = renderExplore('/explore');
    const input = await screen.findByRole('searchbox', { name: '搜索模块' });
    await user.type(input, 'surge');
    await user.click(screen.getByRole('button', { name: '搜索' }));
    expect(router.state.location.search).toMatchObject({ kw: 'surge' });

    await user.click(screen.getByRole('button', { name: '清除' }));
    expect(router.state.location.search).not.toHaveProperty('kw');
    expect(input).toHaveValue('');
  });
});

describe('发现页目录降级', () => {
  it('目录接口不可用时优雅降级且筛选仍可用', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/catalog/index')) {
          return new Response('{"error":"login_required"}', { status: 401 });
        }
        return new Response('{}', { status: 200 });
      }),
    );
    renderExplore('/explore');
    expect(await screen.findByText(/目录数据暂不可用/)).toBeInTheDocument();
    await user.click(await screen.findByRole('link', { name: '新增' }));
    expect(screen.getByRole('link', { name: '新增' })).toHaveAttribute('aria-current', 'page');
  });
});
