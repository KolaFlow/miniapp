import { init, initData, miniApp, retrieveLaunchParams } from '@tma.js/sdk';

export interface TelegramSession {
  insideTelegram: boolean;
  colorScheme: 'light' | 'dark';
  initDataRaw: string | null;
  platform: string | null;
}

export const BROWSER_SESSION: TelegramSession = {
  insideTelegram: false,
  colorScheme: 'light',
  initDataRaw: null,
  platform: null,
};

export function initTelegram(): TelegramSession {
  try {
    const launchParams = retrieveLaunchParams();
    init({ launchParams });
    miniApp.ready();
    return {
      insideTelegram: true,
      colorScheme: miniApp.isDark() ? 'dark' : 'light',
      initDataRaw: initData.raw() ?? null,
      platform: launchParams.tgWebAppPlatform,
    };
  } catch {
    return { ...BROWSER_SESSION };
  }
}
