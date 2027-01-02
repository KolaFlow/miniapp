import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  type ErrorComponentProps,
  Link,
  Outlet,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import { Button } from './components/Button';
import { Card } from './components/Card';
import { Icon } from './components/Icon';
import { isError } from './lib/es-compat';
import { exploreSearchSchema } from './lib/search';
import { HomePage } from './pages/Home';
import { useAppStore } from './state/app';
import { subscribeSystemColorScheme } from './telegram/adapter';

const NAV_LINK_CLASS =
  'inline-flex min-h-[44px] min-w-[44px] max-w-full items-center gap-[5px] whitespace-nowrap rounded-[6px] text-muted no-underline transition-colors duration-tide ease-tide hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:duration-0 aria-[current=page]:font-semibold aria-[current=page]:text-brand';

export interface RouterContext {
  queryClient: QueryClient;
}

function RootLayout() {
  const colorScheme = useAppStore((state) => state.session.colorScheme);
  const insideTelegram = useAppStore((state) => state.session.insideTelegram);

  useEffect(() => {
    document.documentElement.dataset.colorScheme = colorScheme;
  }, [colorScheme]);

  useEffect(() => {
    if (insideTelegram) return;
    return subscribeSystemColorScheme((scheme) => {
      const current = useAppStore.getState().session;
      if (!current.insideTelegram && current.colorScheme !== scheme) {
        useAppStore.getState().setSession({ ...current, colorScheme: scheme });
      }
    });
  }, [insideTelegram]);

  return (
    <div className="mx-auto box-border max-w-[720px] px-[16px] pt-[calc(16px+env(safe-area-inset-top,0px))] pb-[calc(16px+env(safe-area-inset-bottom,0px))] md:max-w-[960px] md:px-[24px]">
      <header className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[8px] border-0 border-b border-solid border-border pt-[8px] pb-[16px]">
        <span className="min-w-0 font-bold text-ink">Tide Next</span>
        <nav
          aria-label="主导航"
          className="flex min-w-0 max-w-full flex-wrap items-center gap-x-[12px] gap-y-[4px]"
        >
          <Link to="/" activeOptions={{ exact: true }} className={NAV_LINK_CLASS}>
            <Icon id="ti-home" />
            首页
          </Link>
          <Link to="/explore" className={NAV_LINK_CLASS}>
            <Icon id="ti-layout-grid" />
            发现
          </Link>
          <Link to="/about" className={NAV_LINK_CLASS}>
            <Icon id="ti-info-circle" />
            关于
          </Link>
        </nav>
      </header>
      <main className="pt-[20px] [view-transition-name:tide-page]">
        <Outlet />
      </main>
    </div>
  );
}

function NotFoundPage() {
  return (
    <Card title="页面未找到">
      <p>请求的路由不存在。</p>
      <Link to="/">返回首页</Link>
    </Card>
  );
}

function RouteErrorPage({ error, reset }: ErrorComponentProps) {
  const message = isError(error) ? error.message : '发生未知错误。';
  return (
    <Card title="页面加载失败" actions={<Button onClick={() => reset()}>重试</Button>}>
      <p role="alert">{message}</p>
    </Card>
  );
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundPage,
  errorComponent: RouteErrorPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const exploreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/explore',
  validateSearch: exploreSearchSchema,
}).lazy(() => import('./pages/Explore').then((m) => m.default));

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/about',
}).lazy(() => import('./pages/About').then((m) => m.default));

export const routeTree = rootRoute.addChildren([indexRoute, exploreRoute, aboutRoute]);
