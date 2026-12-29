import { describe, expect, it } from 'vitest';
import { useAppStore } from './app';

describe('useAppStore', () => {
  it('默认是普通浏览器会话', () => {
    const { session } = useAppStore.getState();
    expect(session.insideTelegram).toBe(false);
    expect(session.colorScheme).toBe('light');
    expect(session.initDataRaw).toBeNull();
  });

  it('setSession 更新会话状态', () => {
    useAppStore.getState().setSession({
      insideTelegram: true,
      colorScheme: 'dark',
      initDataRaw: 'user=test',
      platform: 'ios',
      webAppVersion: '9.1',
    });
    const { session } = useAppStore.getState();
    expect(session.insideTelegram).toBe(true);
    expect(session.colorScheme).toBe('dark');
    expect(session.platform).toBe('ios');
    expect(session.webAppVersion).toBe('9.1');
  });
});
