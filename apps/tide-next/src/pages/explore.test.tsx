import { createHash } from 'node:crypto';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCatalogIndex } from '../catalog';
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

  it('清除导航延迟提交时保留新输入草稿与搜索按钮焦点，不被旧 URL 回写覆盖', async () => {
    const user = userEvent.setup();
    const router = renderExplore('/explore?kw=%E6%94%B6%E8%97%8F');
    const input = await screen.findByRole('searchbox', { name: '搜索模块' });
    const clearBtn = await screen.findByRole('button', { name: '清除' });
    await waitFor(() => expect(router.state.status).toBe('idle'));

    const queued: Array<() => Promise<void>> = [];
    const vtSpy = vi
      .spyOn(router, 'startViewTransition')
      .mockImplementation((fn: () => Promise<void>) => {
        return new Promise<void>((resolve, reject) => {
          queued.push(async () => {
            try {
              await fn();
              resolve();
            } catch (error) {
              reject(error);
            }
          });
        });
      });

    const flushTransitions = async () => {
      for (let tick = 0; tick < 20; tick++) {
        await act(async () => {
          const runs = queued.splice(0);
          for (const run of runs) await run();
          await Promise.resolve();
        });
        if (queued.length === 0 && router.state.status === 'idle') break;
      }
    };

    try {
      await user.click(clearBtn);
      expect(input).toHaveValue('');

      // 在清除导航的 React 提交落地前输入新草稿并聚焦提交按钮
      await user.type(input, '夜航');
      const submit = screen.getByRole('button', { name: '搜索' });
      submit.focus();
      expect(submit).toHaveFocus();

      await flushTransitions();

      await waitFor(() => expect(router.state.location.search).not.toHaveProperty('kw'));
      expect(input).toHaveValue('夜航');
      expect(submit).toBeEnabled();
      expect(submit).toHaveFocus();

      // 提交后关键词正常写入 URL（Space 键盘激活由 Playwright 双引擎用例覆盖）
      await user.click(submit);
      await flushTransitions();
      await waitFor(() => expect(router.state.location.search).toMatchObject({ kw: '夜航' }));
      expect(input).toHaveValue('夜航');
    } finally {
      vtSpy.mockRestore();
    }
  });
});

function mockPublicCatalog(indexDoc: unknown) {
  const indexBytes = new TextEncoder().encode(JSON.stringify(indexDoc));
  const manifestBytes = new TextEncoder().encode(
    JSON.stringify({
      schemaVersion: 1,
      snapshotVersion: 'snap-test',
      files: {
        'catalog-index.json': {
          sha256: createHash('sha256').update(indexBytes).digest('hex'),
          bytes: indexBytes.byteLength,
        },
      },
    }),
  );
  const pointer = {
    schemaVersion: 1,
    snapshotVersion: 'snap-test',
    producerManifestBytes: manifestBytes.byteLength,
    producerManifestSha256: createHash('sha256').update(manifestBytes).digest('hex'),
  };
  return vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (
      url ===
      'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/public-release.json'
    ) {
      return new Response(JSON.stringify(pointer), { status: 200 });
    }
    if (
      url ===
      'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/producer-manifest.json'
    ) {
      return new Response(manifestBytes, { status: 200 });
    }
    if (
      url ===
      'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/catalog-index.json'
    ) {
      return new Response(indexBytes, { status: 200 });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
}

const sampleIndex = {
  schemaVersion: 1,
  snapshotVersion: 'snap-test',
  generatedAt: '2026-12-31T00:00:00Z',
  taxonomyVersion: 'v1',
  taxonomySha256: 'a'.repeat(64),
  categories: [],
  sourceTypes: [],
  shards: [],
  summary: {
    totalModules: 1715,
    totalSources: 88,
    unmappedCount: 0,
    excludedByReview: 0,
    fallbackSources: [],
  },
};

describe('公开目录索引读取（B1 Raw 适配）', () => {
  it('从固定 Raw 地址读取 public-release 与 manifest 校验后的 catalog-index，且 credentials 为 omit', async () => {
    const fetchMock = mockPublicCatalog(sampleIndex);
    vi.stubGlobal('fetch', fetchMock);
    const result = await fetchCatalogIndex();
    expect(result.summary.totalModules).toBe(1715);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).toMatch(
        /^https:\/\/raw\.githubusercontent\.com\/KolaFlow\/catalog\/main\/catalog\/dist\//,
      );
      expect(call[1]).toMatchObject({ mode: 'cors', credentials: 'omit', redirect: 'error' });
    }
  });

  it('指针校验失败时拒绝且不请求 manifest', async () => {
    const fetchMock = vi.fn(async () => new Response('{"schemaVersion":1}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchCatalogIndex()).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('发现页目录降级', () => {
  it('目录接口不可用时优雅降级且筛选仍可用', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).startsWith('https://raw.githubusercontent.com/KolaFlow/catalog/')) {
        return new Response('upstream unavailable', { status: 503 });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderExplore('/explore');
    expect(await screen.findByText(/目录数据暂不可用/)).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/public-release.json');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit' });
    await user.click(await screen.findByRole('link', { name: '新增' }));
    expect(screen.getByRole('link', { name: '新增' })).toHaveAttribute('aria-current', 'page');
  });
});
