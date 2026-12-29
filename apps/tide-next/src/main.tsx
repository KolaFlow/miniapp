import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { legacyBounceUrl } from './lib/legacy';
import { routeTree } from './router';
import { useAppStore } from './state/app';
import { bindTelegramSession, initTelegram } from './telegram/adapter';
import './styles/tokens.css';

const bounce = legacyBounceUrl(window.location.href);
if (bounce) {
  window.location.replace(bounce);
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
    },
  },
});
const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultViewTransition: true,
  scrollRestoration: true,
  defaultPendingMs: 0,
  defaultPendingComponent: () => <p role="status">加载中…</p>,
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

if (!bounce) {
  const session = initTelegram();
  bindTelegramSession(session);
  useAppStore.getState().setSession(session);

  const container = document.getElementById('root');
  if (!container) {
    throw new Error('缺少 #root 挂载点');
  }

  createRoot(container).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );
}
