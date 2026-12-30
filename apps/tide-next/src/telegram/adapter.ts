import {
  hapticFeedback,
  hideKeyboard,
  init,
  miniApp,
  popup,
  retrieveLaunchParams,
  safeCheckHomeScreenStatus,
} from '@tma.js/sdk';

// Telegram Bot API 基线（#80 技术栈核对，2026-12-30 最新为 10.5）。
// Mini Apps 客户端能力按 SDK 的 isSupported 逐能力探测，Web 环境一律显式降级。
export const TELEGRAM_BOT_API_BASELINE = '10.5';

export interface TelegramSession {
  insideTelegram: boolean;
  colorScheme: 'light' | 'dark';
  initDataRaw: string | null;
  platform: string | null;
  webAppVersion: string | null;
}

export const BROWSER_SESSION: TelegramSession = {
  insideTelegram: false,
  colorScheme: 'light',
  initDataRaw: null,
  platform: null,
  webAppVersion: null,
};

type OfficialWebApp = { colorScheme?: string };

function officialColorScheme(): 'light' | 'dark' | null {
  const webApp = (globalThis as { Telegram?: { WebApp?: OfficialWebApp } }).Telegram?.WebApp;
  return webApp?.colorScheme === 'dark' ? 'dark' : webApp?.colorScheme === 'light' ? 'light' : null;
}

export function detectBrowserColorScheme(): 'light' | 'dark' {
  return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export type DisposableCleanup = (() => void) & Disposable;

export function subscribeSystemColorScheme(
  onChange: (scheme: 'light' | 'dark') => void,
): DisposableCleanup {
  const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
  const listener = (event: MediaQueryListEvent) => onChange(event.matches ? 'dark' : 'light');
  media?.addEventListener('change', listener);
  const dispose = () => {
    media?.removeEventListener('change', listener);
  };
  if (typeof Symbol.dispose === 'symbol') {
    Object.defineProperty(dispose, Symbol.dispose, { value: dispose });
  }
  return dispose as DisposableCleanup;
}

export function initTelegram(): TelegramSession {
  try {
    const launchParams = retrieveLaunchParams();
    init({ launchParams });
    miniApp.ready();
    return {
      insideTelegram: true,
      colorScheme: officialColorScheme() ?? (miniApp.isDark() ? 'dark' : 'light'),
      initDataRaw: launchParams.tgWebAppData ?? null,
      platform: launchParams.tgWebAppPlatform,
      webAppVersion: launchParams.tgWebAppVersion ?? null,
    };
  } catch {
    return { ...BROWSER_SESSION, colorScheme: detectBrowserColorScheme() };
  }
}

export type PopupButton = {
  id: string;
  text: string;
  type?: 'default' | 'destructive';
};

export type PopupRequest = {
  title?: string;
  message: string;
  buttons: PopupButton[];
};

export interface TelegramCapabilities {
  /** Mini Apps v9.1（Bot API 10.1） */
  hideKeyboard(): boolean;
  impactFeedback(style: 'light' | 'medium' | 'heavy'): boolean;
  /** Bot API 6.2+ 原生弹层，支持 destructive 二次确认 */
  showPopup(request: PopupRequest): Promise<string | null>;
  /** Mini Apps v8.0（Bot API 8.0）主屏幕安装状态 */
  homeScreenStatus(): Promise<string | null>;
}

let sessionRef: TelegramSession = BROWSER_SESSION;

export function bindTelegramSession(session: TelegramSession): void {
  sessionRef = session;
}

function insideTelegram(): boolean {
  return sessionRef.insideTelegram;
}

export const telegram: TelegramCapabilities = {
  hideKeyboard() {
    if (!insideTelegram() || !hideKeyboard.isSupported()) return false;
    hideKeyboard();
    return true;
  },
  impactFeedback(style) {
    if (!insideTelegram() || !hapticFeedback.isSupported()) return false;
    hapticFeedback.impactOccurred(style);
    return true;
  },
  async showPopup(request) {
    if (!insideTelegram() || !popup.isSupported()) return null;
    const result = await popup.safeShow({
      title: request.title,
      message: request.message,
      buttons: request.buttons.map((button) => ({
        id: button.id,
        text: button.text,
        type: button.type ?? 'default',
      })),
    });
    return result.ok ? (result.data ?? null) : null;
  },
  async homeScreenStatus() {
    if (!insideTelegram() || !safeCheckHomeScreenStatus.isSupported()) return null;
    const result = await safeCheckHomeScreenStatus();
    return result.ok ? result.data : null;
  },
};

// Bind requests to this launch without sending the raw Telegram payload on reads.
export async function launchHeaders(path: string): Promise<Record<string, string>> {
  if (!path.startsWith('/v1/tg/')) return {};
  const hash = new URLSearchParams(sessionRef.initDataRaw ?? '').get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return {};
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hash.toLowerCase())),
  );
  return {
    'X-R1-Launch': btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, ''),
  };
}
