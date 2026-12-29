import { QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { callbackError, logout, readSession, start } from './auth';
import { useAppStore } from './state/app';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

it('拒绝失配的授权目标和无效会员字段', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ url: 'https://example.invalid/auth' }))
      .mockResolvedValueOnce(
        Response.json({ account_id: 'a'.repeat(43), providers: ['github'], member: 'true' }),
      ),
  );
  await expect(start('telegram', 'login')).rejects.toThrow('invalid_flow');
  await expect(readSession(false)).rejects.toThrow();
});

it('取消授权后移除回调状态', () => {
  history.replaceState(null, '', '/?auth_error=cancelled');
  expect(callbackError()).toBe('cancelled');
  expect(location.search).toBe('');
});

it('退出清理账户、启动参数和查询缓存', async () => {
  const client = new QueryClient();
  client.setQueryData(['r1-session'], { member: true });
  const fetcher = vi.fn().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal('fetch', fetcher);
  sessionStorage.setItem('tma.js/launch-params', 'fixture');
  sessionStorage.setItem('__telegram__initParams', 'fixture');
  localStorage.setItem('tide-next:recent-searches', JSON.stringify(['surge']));
  useAppStore.getState().setSession({
    insideTelegram: true,
    initDataRaw: 'fixture',
    platform: 'ios',
    colorScheme: 'dark',
    webAppVersion: '9.1',
  });
  await logout(client, true);
  expect(fetcher).toHaveBeenCalledWith(
    '/v1/tg/logout',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'X-R1-CSRF': '1' }),
    }),
  );
  expect(sessionStorage.length).toBe(0);
  expect(localStorage.getItem('tide-next:recent-searches')).toBeNull();
  expect(client.getQueryData(['r1-session'])).toBeUndefined();
  expect(useAppStore.getState().session.initDataRaw).toBeNull();
});
