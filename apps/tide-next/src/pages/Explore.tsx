import { useQuery } from '@tanstack/react-query';
import { createLazyRoute, getRouteApi, Link, useRouterState } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { catalogIndexQueryOptions } from '../catalog';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { TextField } from '../components/TextField';
import { prependUnique } from '../lib/es-compat';
import type { ExploreSearch } from '../lib/search';
import { loadRecentSearches, saveRecentSearches } from '../sync';
import { telegram } from '../telegram/adapter';
import styles from './Explore.module.css';

const routeApi = getRouteApi('/explore');

const STATUS_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'new', label: '新增' },
  { value: 'updated', label: '更新' },
  { value: 'beta', label: 'Beta' },
  { value: 'favs', label: '收藏' },
] as const;

function ExplorePage() {
  const search = routeApi.useSearch();
  const navigate = routeApi.useNavigate();
  const href = useRouterState({ select: (state) => state.location.href });
  const [keyword, setKeyword] = useState(search.kw ?? '');
  const [prevKw, setPrevKw] = useState(search.kw);
  // 记录本组件刚发起、尚未落地到 search.kw 的目标 kw。
  // TanStack Router 先更新浏览器 URL、再在视图转换/transition 回调中提交 React search，
  // 落地时不能把用户此后继续输入的本地草稿重置回旧的 URL 快照。
  const localNavKwRef = useRef<{ kw: string | undefined } | null>(null);
  if (prevKw !== search.kw) {
    setPrevKw(search.kw);
    const localNav = localNavKwRef.current;
    localNavKwRef.current = null;
    if (!localNav || localNav.kw !== search.kw) {
      setKeyword(search.kw ?? '');
    }
  }

  const catalog = useQuery(catalogIndexQueryOptions);

  function setSearch(patch: Partial<ExploreSearch>) {
    if ('kw' in patch) {
      localNavKwRef.current = { kw: patch.kw };
    }
    void navigate({
      to: '/explore',
      search: (prev) => {
        const next: ExploreSearch = { ...prev, ...patch };
        if (next.ch !== 'beta') next.day = undefined;
        return next;
      },
    });
  }

  return (
    <section className={styles.explore}>
      <h1>发现</h1>

      <nav className={styles.filters} aria-label="筛选状态">
        {STATUS_OPTIONS.map((option) => (
          <Link
            key={option.value}
            to="/explore"
            search={(prev) => ({
              s: option.value,
              ch: prev.ch ?? 'stable',
              kw: prev.kw,
              day: prev.ch === 'beta' ? prev.day : undefined,
            })}
            className={styles.filter}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      <div className={styles.row}>
        {(['stable', 'beta'] as const).map((channel) => (
          <Button
            key={channel}
            variant={search.ch === channel ? 'primary' : 'ghost'}
            aria-pressed={search.ch === channel}
            onClick={() => setSearch({ ch: channel })}
          >
            {channel === 'beta' ? 'Beta 通道' : '稳定通道'}
          </Button>
        ))}
        {search.ch === 'beta' ? (
          <TextField
            label="更新日期"
            type="date"
            value={search.day ?? ''}
            onChange={(event) => setSearch({ day: event.target.value || undefined })}
          />
        ) : null}
      </div>

      <search>
        <form
          className={styles.row}
          onSubmit={(event) => {
            event.preventDefault();
            const value = keyword.trim();
            setSearch({ kw: value || undefined });
            if (value) {
              saveRecentSearches(prependUnique(value, loadRecentSearches(), 20));
              telegram.hideKeyboard();
              telegram.impactFeedback('light');
            }
          }}
        >
          <TextField
            label="搜索模块"
            type="search"
            name="kw"
            enterKeyHint="search"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={keyword}
            placeholder="关键词"
            onChange={(event) => setKeyword(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={keyword.trim() === (search.kw ?? '')}>
            搜索
          </Button>
          {search.kw ? (
            <Button
              onClick={() => {
                setKeyword('');
                setSearch({ kw: undefined });
              }}
            >
              清除
            </Button>
          ) : null}
        </form>
      </search>

      <p className={styles.share} data-testid="explore-href">
        当前筛选可分享深链：<code>{href}</code>
      </p>

      <Card
        title="目录索引"
        actions={
          catalog.isError ? <Button onClick={() => void catalog.refetch()}>重试</Button> : null
        }
      >
        {catalog.isPending ? <p>读取目录索引…</p> : null}
        {catalog.isError ? <p>目录数据暂不可用（静态预览无后端，属预期降级）。</p> : null}
        {catalog.data ? (
          <ul className={styles.summary}>
            <li>模块总数：{catalog.data.summary.totalModules}</li>
            <li>来源总数：{catalog.data.summary.totalSources}</li>
            <li>分片数：{catalog.data.shards.length}</li>
            <li>快照版本：{catalog.data.snapshotVersion}</li>
          </ul>
        ) : null}
      </Card>
    </section>
  );
}

export default createLazyRoute('/explore')({ component: ExplorePage });
