import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { clearAccount } from '../auth';
import {
  BROWSER_SESSION,
  bindTelegramSession,
  initTelegram,
  subscribeSystemColorScheme,
  telegram,
} from './adapter';

describe('initTelegram', () => {
  it('无 Telegram 环境时回退到浏览器会话', () => {
    expect(initTelegram()).toEqual(BROWSER_SESSION);
  });

  it('非法启动参数同样回退，不抛异常', () => {
    using cleanup = new DisposableStack();
    cleanup.defer(() => {
      window.location.hash = '';
    });
    window.location.hash = '#tgWebAppPlatform=';
    expect(initTelegram()).toEqual(BROWSER_SESSION);
  });

  it('TG 环境中优先采用官方脚本的 colorScheme', () => {
    using cleanup = new DisposableStack();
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
    cleanup.defer(() => {
      window.location.hash = '';
      Reflect.deleteProperty(window, 'TelegramWebviewProxy');
      Reflect.deleteProperty(window, 'Telegram');
    });
    const session = initTelegram();
    expect(session.insideTelegram).toBe(true);
    expect(session.colorScheme).toBe('dark');
    expect(session.platform).toBe('ios');
    expect(events.map(([event]) => event)).toContain('web_app_ready');
  });
});

describe('Bot API 10.5 能力层', () => {
  it('webAppVersion 从启动参数透出', () => {
    using cleanup = new DisposableStack();
    Object.defineProperty(window, 'TelegramWebviewProxy', {
      configurable: true,
      value: { postEvent() {} },
    });
    window.location.hash =
      '#tgWebAppData=auth_date%3D1767139200&tgWebAppPlatform=ios&tgWebAppVersion=9.1';
    cleanup.defer(() => {
      window.location.hash = '';
      Reflect.deleteProperty(window, 'TelegramWebviewProxy');
    });
    const session = initTelegram();
    expect(session.webAppVersion).toBe('9.1');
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

  it('subscribeSystemColorScheme 支持 ES2026 using 显式资源释放', () => {
    using cleanup = new DisposableStack();
    const removeEventListener = vi.fn();
    const addEventListener = vi.fn();
    const original = globalThis.matchMedia;
    Object.defineProperty(globalThis, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        addEventListener,
        removeEventListener,
      }),
    });
    cleanup.defer(() => {
      Object.defineProperty(globalThis, 'matchMedia', {
        configurable: true,
        value: original,
      });
    });

    {
      using _sub = subscribeSystemColorScheme(() => {});
      expect(addEventListener).toHaveBeenCalledTimes(1);
    }
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });
});
