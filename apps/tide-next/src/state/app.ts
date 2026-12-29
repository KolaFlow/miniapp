import { create } from 'zustand';
import { BROWSER_SESSION, type TelegramSession } from '../telegram/adapter';

interface AppState {
  session: TelegramSession;
  setSession: (session: TelegramSession) => void;
}

export const useAppStore = create<AppState>()((set) => ({
  session: { ...BROWSER_SESSION },
  setSession: (session) => set({ session }),
}));
