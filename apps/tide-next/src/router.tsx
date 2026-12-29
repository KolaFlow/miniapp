import { createRootRoute, createRoute, Link, Outlet } from '@tanstack/react-router';
import { useEffect } from 'react';
import { Icon } from './components/Icon';
import styles from './Layout.module.css';
import { exploreSearchSchema } from './lib/search';
import { HomePage } from './pages/Home';
import { useAppStore } from './state/app';

function RootLayout() {
  const colorScheme = useAppStore((state) => state.session.colorScheme);

  useEffect(() => {
    document.documentElement.dataset.colorScheme = colorScheme;
  }, [colorScheme]);

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <span className={styles.brand}>Tide Next</span>
        <nav className={styles.nav}>
          <Link to="/" activeOptions={{ exact: true }} activeProps={{ className: styles.active }}>
            <Icon id="ti-home" />
            首页
          </Link>
          <Link
            to="/explore"
            activeProps={{ className: styles.active }}
            search={(prev) => ({ ...prev, s: prev.s ?? 'all', ch: prev.ch ?? 'stable' })}
          >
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

const rootRoute = createRootRoute({ component: RootLayout });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: HomePage,
});

const exploreRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/explore',
  validateSearch: exploreSearchSchema.parse,
}).lazy(() => import('./pages/Explore').then((m) => m.default));

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/about',
}).lazy(() => import('./pages/About').then((m) => m.default));

export const routeTree = rootRoute.addChildren([indexRoute, exploreRoute, aboutRoute]);
