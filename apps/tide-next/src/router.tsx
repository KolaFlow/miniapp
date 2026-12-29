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
import styles from './Layout.module.css';
import { isError } from './lib/es-compat';
import { exploreSearchSchema } from './lib/search';
import { HomePage } from './pages/Home';
import { useAppStore } from './state/app';
import { subscribeSystemColorScheme } from './telegram/adapter';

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
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>Tide Next</span>
        <nav className={styles.nav}>
          <Link to="/" activeOptions={{ exact: true }} activeProps={{ className: styles.active }}>
            <Icon id="ti-home" />
            首页
          </Link>
          <Link to="/explore" activeProps={{ className: styles.active }}>
            <Icon id="ti-layout-grid" />
            发现
          </Link>
          <Link to="/about" activeProps={{ className: styles.active }}>
            <Icon id="ti-info-circle" />
            关于
          </Link>
        </nav>
      </header>
      <main className={styles.main}>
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
