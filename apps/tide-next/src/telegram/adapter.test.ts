import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { clearAccount } from '../auth';
import { BROWSER_SESSION, bindTelegramSession, initTelegram, telegram } from './adapter';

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

describe('Bot API 10.5 能力层', () => {
  it('webAppVersion 从启动参数透出', () => {
    Object.defineProperty(window, 'TelegramWebviewProxy', {
      configurable: true,
      value: { postEvent() {} },
    });
    window.location.hash =
      '#tgWebAppData=auth_date%3D1767139200&tgWebAppPlatform=ios&tgWebAppVersion=9.1';
    try {
      const session = initTelegram();
      expect(session.webAppVersion).toBe('9.1');
    } finally {
      window.location.hash = '';
      Reflect.deleteProperty(window, 'TelegramWebviewProxy');
    }
  });

  it('浏览器环境下全部能力显式降级', async () => {
    bindTelegramSession(BROWSER_SESSION);
    expect(telegram.hideKeyboard()).toBe(false);
    expect(telegram.impactFeedback('light')).toBe(false);
    expect(await telegram.showPopup({ message: 'x', buttons: [] })).toBeNull();
    expect(await telegram.homeScreenStatus()).toBeNull();
  });

  it('clearAccount 会重置适配器会话引用，避免退出后残留 TG 上下文', () => {
    bindTelegramSession({
      insideTelegram: true,
      colorScheme: 'dark',
      initDataRaw: 'fixture',
      platform: 'ios',
      webAppVersion: '9.1',
    });
    clearAccount(new QueryClient());
    expect(telegram.hideKeyboard()).toBe(false);
    expect(telegram.impactFeedback('light')).toBe(false);
  });
});
