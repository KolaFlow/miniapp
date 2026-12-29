import { createRootRoute, createRoute, Link, Outlet } from '@tanstack/react-router';
import { lazy, Suspense, useEffect } from 'react';
import styles from './Layout.module.css';
import { HomePage } from './pages/Home';
import { useAppStore } from './state/app';

const AboutPage = lazy(() => import('./pages/About'));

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
            首页
          </Link>
          <Link to="/about" activeProps={{ className: styles.active }}>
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

const aboutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/about',
  component: () => (
    <Suspense fallback={<p>加载中…</p>}>
      <AboutPage />
    </Suspense>
  ),
});

export const routeTree = rootRoute.addChildren([indexRoute, aboutRoute]);
