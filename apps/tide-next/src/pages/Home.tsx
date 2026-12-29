import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { AccountPanel } from '../AccountPanel';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Icon } from '../components/Icon';
import { parseLaunchQuery } from '../lib/launch';
import { useAppStore } from '../state/app';
import styles from './Home.module.css';

const manifestSchema = z.object({
  schemaVersion: z.literal(1),
  generator: z.literal('tide-next'),
  files: z.record(
    z.string(),
    z.object({
      sha256: z.string().length(64),
      bytes: z.number().int().nonnegative(),
      gzipBytes: z.number().int().nonnegative(),
    }),
  ),
});

async function fetchManifest() {
  const response = await fetch('./manifest.json');
  if (!response.ok) {
    throw new Error(`manifest.json HTTP ${response.status}`);
  }
  return manifestSchema.parse(await response.json());
}

export function HomePage() {
  const session = useAppStore((state) => state.session);
  const launch = parseLaunchQuery(window.location.hash);
  const manifest = useQuery({ queryKey: ['build-manifest'], queryFn: fetchManifest, retry: false });

  const entry = manifest.data?.files['index.html'];
  const asyncChunks = Object.entries(manifest.data?.files ?? {})
    .values()
    .filter(([name, file]) => name.startsWith('assets/') && name.endsWith('.js') && file.bytes > 0)
    .toArray();

  return (
    <section className={styles.home}>
      <h1>Tide Next</h1>
      <AccountPanel />
      <p className={styles.subtitle}>R1 隔离 PoC 脚手架 · 独立入口，不影响旧版 Tide</p>

      <ul className={styles.badges}>
        <li>
          <Icon id={session.insideTelegram ? 'ti-brand-telegram' : 'ti-world'} />
          {session.insideTelegram ? ' Telegram 容器' : ' 普通浏览器'}
        </li>
        <li>
          <Icon id={session.colorScheme === 'dark' ? 'ti-moon' : 'ti-sun'} />
          {' 配色 '}
          {session.colorScheme === 'dark' ? '深色' : '浅色'}
        </li>
        {session.platform ? <li>平台 {session.platform}</li> : null}
        {session.webAppVersion ? <li>WebApp {session.webAppVersion}</li> : null}
        {launch.tgWebAppStartParam ? <li>startapp {launch.tgWebAppStartParam}</li> : null}
      </ul>

      <Card
        title="构建产物"
        actions={
          manifest.isError ? <Button onClick={() => void manifest.refetch()}>重试</Button> : null
        }
      >
        {manifest.isPending ? <p>读取产物清单…</p> : null}
        {manifest.isError ? <p>产物清单不可用（开发模式或清单缺失）。</p> : null}
        {entry ? (
          <p data-testid="entry-gzip">
            入口 index.html：gzip {entry.gzipBytes} B（原始 {entry.bytes} B）
          </p>
        ) : null}
        {asyncChunks.length > 0 ? (
          <ul data-testid="async-chunks" className={styles.chunkList}>
            {asyncChunks.map(([name, file]) => (
              <li key={name}>
                {name}：gzip {file.gzipBytes} B
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    </section>
  );
}
