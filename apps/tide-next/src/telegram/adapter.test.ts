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
});
