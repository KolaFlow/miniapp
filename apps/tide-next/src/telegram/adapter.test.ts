import { describe, expect, it } from 'vitest';
import { BROWSER_SESSION, initTelegram } from './adapter';

describe('initTelegram', () => {
  it('无 Telegram 环境时回退到浏览器会话', () => {
    expect(initTelegram()).toEqual(BROWSER_SESSION);
  });

  it('非法启动参数同样回退，不抛异常', () => {
    window.location.hash = '#tgWebAppPlatform=';
    try {
      expect(initTelegram()).toEqual(BROWSER_SESSION);
    } finally {
      window.location.hash = '';
    }
  });

  it('TG 环境中优先采用官方脚本的 colorScheme', () => {
    const events: string[][] = [];
    Object.defineProperty(window, 'TelegramWebviewProxy', {
      configurable: true,
      value: {
        postEvent(event: string, data: string) {
          events.push([event, data]);
        },
      },
    });
    Object.defineProperty(window, 'Telegram', {
      configurable: true,
      value: { WebApp: { colorScheme: 'dark' } },
    });
    window.location.hash =
      '#tgWebAppData=auth_date%3D1767139200&tgWebAppPlatform=ios&tgWebAppVersion=8.0';
    try {
      const session = initTelegram();
      expect(session.insideTelegram).toBe(true);
      expect(session.colorScheme).toBe('dark');
      expect(session.platform).toBe('ios');
      expect(events.map(([event]) => event)).toContain('web_app_ready');
    } finally {
      window.location.hash = '';
      Reflect.deleteProperty(window, 'TelegramWebviewProxy');
      Reflect.deleteProperty(window, 'Telegram');
    }
  });
});
