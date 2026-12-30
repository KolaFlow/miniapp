import { TIDE_DATA, icon, tideLogo, tgTopChrome, homeIndicator } from './data.js';

function renderTabBar(hasHomeInd) {
  return `
    <nav class="b-tabbar ${hasHomeInd ? 'has-home-ind' : ''}" aria-label="主导航">
      ${TIDE_DATA.nav
        .map(
          (n) => `
        <button class="b-tab ${n.active ? 'is-active' : ''}" type="button" data-audit="touch">
          ${icon(n.icon, 18)}
          <span>${n.label}</span>
          ${n.badge ? `<span class="b-tab-count">${n.badge}</span>` : ''}
        </button>`
        )
        .join('')}
    </nav>
  `;
}

function renderDiscoverMobile(isTg) {
  const f = TIDE_DATA.featured;
  return `
    <div class="artboard dir-b term-${isTg ? 'tg-mobile' : 'web-mobile'}">
      ${
        isTg
          ? tgTopChrome({ leftLabel: '关闭', title: 'Tide', subtitle: '发现' })
          : `
        <header class="b-web-header">
          <div class="b-brand">
            ${tideLogo(24, 'minimal')}
            <span class="b-brand-name">Tide</span>
            <span class="b-tag-demo">${TIDE_DATA.brand.demoLabel}</span>
          </div>
          <div class="b-web-actions">
            <button class="b-btn-ghost" type="button" data-audit="touch" aria-label="分享">${icon('share', 15)}</button>
            <button class="b-btn-accent" type="button" data-audit="touch">登录</button>
          </div>
        </header>
        <div class="b-guest-strip">
          <span>${TIDE_DATA.brand.guestNotice}</span>
          <button type="button">复制链接</button>
        </div>`
      }

      <main class="b-mob-body">
        <div class="b-title-row">
          <h1 class="b-h1" data-audit="contrast">发现</h1>
          <span class="b-tag-demo">${isTg ? '演示数据 · 稳定通道' : '稳定通道'}</span>
        </div>

        <div class="b-search" role="search">
          ${icon('search', 15)}
          <span class="b-search-text">${TIDE_DATA.search.placeholder}</span>
          <span class="b-kbd">/</span>
        </div>

        <div class="b-filter-strip" role="tablist" aria-label="模块分类">
          ${TIDE_DATA.categories
            .map((c) => `<button class="b-filter-tab ${c.active ? 'is-active' : ''}" type="button" data-audit="contrast">${c.label}</button>`)
            .join('')}
        </div>

        <div class="b-sec-label">
          <span>今日精选 · PINNED</span>
          <span class="b-mono">${f.updatedAt}</span>
        </div>
        <article class="b-pinned">
          <div class="b-pinned-top">
            <div class="b-pinned-title-wrap">
              <h2 class="b-pinned-title" data-audit="contrast">${f.title}</h2>
              <span class="b-ver">${f.version}</span>
              <span class="b-cap-code">${f.capability}</span>
            </div>
            <span class="b-fav-inline is-fav" data-audit="contrast">${icon('bookmarkFill', 12)} ${f.favCount}</span>
          </div>
          <p class="b-pinned-desc" data-audit="contrast">${f.summary}</p>
          <div class="b-pinned-meta">
            <span>${f.author} · ${f.category}</span>
            <span style="color:var(--b-accent);font-weight:650;">查看详情 →</span>
          </div>
        </article>

        <div class="b-sec-label">
          <span>推荐模块</span>
          <span class="b-mono">2 项</span>
        </div>
        <div class="b-row-list">
          ${TIDE_DATA.recommended
            .map(
              (m) => `
            <article class="b-row">
              <div class="b-row-main">
                <h3 class="b-row-title ${m.isLongTitle ? 'clamp-2' : ''}" ${m.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${m.title}</h3>
                <p class="b-row-desc clamp-1" data-audit="contrast">${m.shortSummary}</p>
                <div class="b-row-meta">
                  <span>${m.author}</span>
                  <span>·</span>
                  <span>${m.category}</span>
                  <span class="b-cap-code">${m.capability}</span>
                </div>
              </div>
              <div class="b-row-right">
                <span class="b-ver">${m.version}</span>
                <span class="b-fav-inline ${m.fav ? 'is-fav' : ''}" data-audit="contrast">
                  ${icon(m.fav ? 'bookmarkFill' : 'bookmark', 12)}
                  <span>${m.favCount}</span>
                </span>
              </div>
            </article>`
            )
            .join('')}
        </div>

        <div class="b-sec-label">
          <span>最近更新</span>
          <span class="b-mono">3 条</span>
        </div>
        <div class="b-row-list">
          ${TIDE_DATA.recentUpdates
            .map(
              (u) => `
            <div class="b-row" style="padding:7px 4px;align-items:center;">
              <div class="b-row-main">
                <div class="b-row-title clamp-1" style="font-size:12.5px;">${u.title}</div>
                <div class="b-row-desc clamp-1" style="margin:1px 0 0;font-size:11px;">${u.note}</div>
              </div>
              <div class="b-row-right" style="gap:2px;">
                <span class="b-ver" style="font-size:10.5px;">${u.version}</span>
                <span class="b-mono" style="font-size:10px;color:var(--b-muted);">${u.time}</span>
              </div>
            </div>`
            )
            .join('')}
        </div>
      </main>

      ${renderTabBar(isTg)}
      ${isTg ? homeIndicator() : ''}
    </div>
  `;
}

function renderDiscoverDesktop() {
  const f = TIDE_DATA.featured;
  return `
    <div class="artboard dir-b term-web-desktop">
      <div class="b-desk-shell">
        <!-- Fixed Left Docked Sidebar -->
        <aside class="b-desk-sidebar" aria-label="工作区导航">
          <div class="b-brand" style="padding:2px 6px 4px;">
            ${tideLogo(24, 'minimal')}
            <span class="b-brand-name">Tide</span>
            <span class="b-tag-demo" style="margin-left:auto;">演示</span>
          </div>

          <button class="b-search" style="height:36px;background:var(--b-bg);" type="button">
            ${icon('search', 14)}
            <span class="b-search-text" style="font-size:12.5px;">快速跳转…</span>
            <span class="b-kbd">${TIDE_DATA.search.shortcut}</span>
          </button>

          <nav class="b-desk-nav">
            ${TIDE_DATA.nav
              .map(
                (n, i) => `
              <button class="b-desk-nav-item ${n.active ? 'is-active' : i === 1 ? 'is-hover' : ''}" type="button" data-audit="contrast">
                <span class="b-desk-nav-l">${icon(n.icon, 16)}<span>${n.label}</span></span>
                ${n.badge ? `<span class="b-mono" style="font-size:11px;color:var(--b-accent);font-weight:700;">${n.badge}</span>` : ''}
              </button>`
              )
              .join('')}
          </nav>

          <div class="b-desk-quick">
            <div style="font-size:10.5px;font-weight:700;color:var(--b-muted);padding:0 8px 3px;letter-spacing:0.04em;">快捷视图</div>
            <div class="b-desk-quick-item"><span>已收藏模块</span><span class="b-mono">2</span></div>
            <div class="b-desk-quick-item"><span>通道：稳定</span><span class="b-mono">●</span></div>
            <div class="b-desk-quick-item"><span>免 MITM</span><span class="b-mono">2</span></div>
          </div>

          <div class="b-desk-side-foot">
            <div style="font-size:11.5px;color:var(--b-muted);padding:0 4px;">访客模式 · 仅本地收藏</div>
            <button class="b-btn-accent" style="height:36px;justify-content:center;" type="button" data-audit="contrast">
              ${icon('login', 14)}<span>登录账户</span>
            </button>
            <button class="b-btn-ghost" style="height:34px;justify-content:center;" type="button">
              ${icon('link', 13)}<span>复制目录链接</span>
            </button>
          </div>
        </aside>

        <!-- Center Dense List / Table Pane -->
        <main class="b-desk-center">
          <header class="b-desk-topbar">
            <h1 class="b-h1" style="font-size:16px;" data-audit="contrast">发现</h1>
            <span style="color:var(--b-line-strong);">/</span>
            <span style="font-size:13px;color:var(--b-muted);">稳定通道</span>
            <div class="b-search" style="flex:1;max-width:440px;height:36px;margin-left:12px;">
              ${icon('search', 14)}
              <span class="b-search-text" style="font-size:12.5px;">${TIDE_DATA.search.placeholder}</span>
              <span class="b-kbd">${TIDE_DATA.search.shortcut}</span>
            </div>
            <div style="margin-left:auto;display:flex;align-items:center;gap:8px;">
              <span class="b-tag-demo">${TIDE_DATA.brand.demoNotice}</span>
              <button class="b-btn-ghost" style="height:34px;" type="button">${icon('share', 14)}<span>分享</span></button>
            </div>
          </header>

          <div class="b-desk-content">
            <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--b-line);padding-bottom:10px;">
              <div style="display:flex;align-items:center;gap:6px;">
                ${TIDE_DATA.categories
                  .map((c) => `<button class="b-filter-tab ${c.active ? 'is-active' : ''}" type="button" data-audit="contrast">${c.label} <span class="b-mono" style="opacity:0.7;">${c.count}</span></button>`)
                  .join('')}
              </div>
              <div style="display:flex;gap:6px;">
                ${TIDE_DATA.channels
                  .map((ch) => `<button class="b-filter-tab ${ch.active ? 'is-active' : ''}" style="${ch.active ? 'background:var(--b-accent-soft);color:var(--b-accent);' : 'border:1px solid var(--b-line);'}" type="button">${ch.label}</button>`)
                  .join('')}
              </div>
            </div>

            <!-- Pinned Highlight Bar -->
            <section>
              <div class="b-sec-label" style="margin-bottom:8px;">
                <span>今日精选 · PINNED</span>
                <span class="b-mono">${f.updatedAt}</span>
              </div>
              <article class="b-pinned" style="padding:16px 18px;">
                <div class="b-pinned-top">
                  <div class="b-pinned-title-wrap">
                    <h2 class="b-pinned-title" style="font-size:20px;" data-audit="contrast">${f.title}</h2>
                    <span class="b-ver">${f.version}</span>
                    <span class="b-cap-code">${f.category}</span>
                    <span class="b-cap-code">${f.capability}</span>
                  </div>
                  <div style="display:flex;align-items:center;gap:10px;">
                    <span class="b-fav-inline is-fav" data-audit="contrast">${icon('bookmarkFill', 13)} 已收藏 ${f.favCount}</span>
                    <button class="b-btn-accent" style="height:32px;padding:0 12px;font-size:12px;" type="button" data-audit="contrast">打开详情</button>
                  </div>
                </div>
                <p class="b-pinned-desc" style="font-size:13px;" data-audit="contrast">${f.summary}</p>
                <div class="b-pinned-meta">
                  <span>作者：<strong style="color:var(--b-ink);">${f.author}</strong> · ${f.authorMeta}</span>
                  <span class="b-mono">按 Enter 打开 · 按 S 切换收藏</span>
                </div>
              </article>
            </section>

            <!-- High-density Module Table -->
            <section>
              <div class="b-sec-label" style="margin-bottom:2px;">
                <span>推荐模块</span>
                <span class="b-mono">首行悬停态 · 次行键盘焦点态（示意）</span>
              </div>
              <div class="b-table-head">
                <span>模块 / 用途</span>
                <span>作者</span>
                <span>分类 / 能力</span>
                <span>版本</span>
                <span style="text-align:right;">收藏</span>
              </div>
              ${TIDE_DATA.recommended
                .map(
                  (m, i) => `
                <article class="b-table-row ${i === 0 ? 'is-hover' : 'is-focus'}">
                  <div style="min-width:0;">
                    <div class="b-row-title" ${m.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${m.title}</div>
                    <div class="b-row-desc" style="margin-bottom:0;" data-audit="contrast">${m.summary}</div>
                  </div>
                  <span style="font-size:12.5px;color:var(--b-ink);font-weight:550;">${m.author}</span>
                  <div style="display:flex;flex-direction:column;gap:3px;align-items:flex-start;">
                    <span style="font-size:11.5px;color:var(--b-muted);">${m.category}</span>
                    <span class="b-cap-code">${m.capability}</span>
                  </div>
                  <div style="display:flex;flex-direction:column;gap:2px;">
                    <span class="b-ver" style="color:var(--b-ink);">${m.version}</span>
                    <span class="b-mono" style="font-size:10.5px;color:var(--b-muted);">${m.updatedAt}</span>
                  </div>
                  <div style="text-align:right;">
                    <span class="b-fav-inline ${m.fav ? 'is-fav' : ''}" data-audit="contrast">
                      ${icon(m.fav ? 'bookmarkFill' : 'bookmark', 13)} ${m.favCount}
                    </span>
                  </div>
                </article>`
                )
                .join('')}
            </section>

            <div style="margin-top:auto;padding:10px 12px;background:var(--b-surface);border:1px solid var(--b-line);border-radius:6px;display:flex;justify-content:space-between;font-size:11.5px;color:var(--b-muted);">
              <span>键盘导航：<span class="b-kbd">↑</span>/<span class="b-kbd">↓</span> 移动焦点 · <span class="b-kbd">Enter</span> 详情 · <span class="b-kbd">S</span> 收藏 · <span class="b-kbd">⌘K</span> 搜索</span>
              <span>零阴影 · 零模糊 · 高对比等宽排版</span>
            </div>
          </div>
        </main>

        <!-- Right Docked Updates & Authors Rail -->
        <aside class="b-desk-right">
          <section>
            <div class="b-sec-label" style="margin-bottom:6px;">
              <span>最近更新</span>
              <span class="b-mono">3 条</span>
            </div>
            <div class="b-row-list">
              ${TIDE_DATA.recentUpdates
                .map(
                  (u) => `
                <div class="b-row" style="padding:11px 2px;">
                  <div class="b-row-main">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <span class="b-row-title clamp-1" style="font-size:13px;">${u.title}</span>
                      <span class="b-ver" style="font-size:10.5px;">${u.version}</span>
                    </div>
                    <p class="b-row-desc" style="margin:3px 0 4px;">${u.note}</p>
                    <div class="b-row-meta">
                      <span>${u.author}</span>
                      <span class="b-mono" style="margin-left:auto;">${u.time}</span>
                    </div>
                  </div>
                </div>`
                )
                .join('')}
            </div>
          </section>

          <section>
            <div class="b-sec-label" style="margin-bottom:8px;">
              <span>作者索引</span>
              <span class="b-mono">2 个</span>
            </div>
            <div class="b-row-list">
              ${TIDE_DATA.authors
                .map(
                  (au) => `
                <div class="b-row" style="padding:10px 2px;align-items:center;">
                  <div class="b-row-main">
                    <div style="font-size:13px;font-weight:700;color:var(--b-ink);">${au.name}</div>
                    <div style="font-size:11.5px;color:var(--b-muted);">${au.bio} · ${au.countLabel}</div>
                    <div class="b-mono" style="font-size:10.5px;color:var(--b-muted);margin-top:2px;">${au.modules}</div>
                  </div>
                  <button class="b-btn-ghost" style="height:28px;padding:0 10px;font-size:11.5px;${au.followed ? 'color:var(--b-accent);border-color:var(--b-accent);background:var(--b-accent-soft);' : ''}" type="button" data-audit="contrast">${au.followed ? '已关注' : '关注'}</button>
                </div>`
                )
                .join('')}
            </div>
          </section>
        </aside>
      </div>
    </div>
  `;
}

function renderDetailTgMobile() {
  const f = TIDE_DATA.featured;
  return `
    <div class="artboard dir-b term-tg-mobile">
      ${tgTopChrome({ leftLabel: '返回', leftBack: true, title: f.title, subtitle: `${f.version} · ${f.channel}` })}
      <main class="b-detail-body">
        <div class="b-detail-head">
          <div>
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
              <h1 class="b-detail-title" data-audit="contrast">${f.title}</h1>
              <span class="b-tag-demo">${TIDE_DATA.brand.demoLabel}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--b-muted);">
              <span class="b-ver" style="color:var(--b-ink);font-weight:600;">${f.version}</span>
              <span>·</span>
              <span>${f.category}</span>
              <span>·</span>
              <span class="b-cap-code">${f.capability}</span>
            </div>
          </div>
          <button class="b-btn-ghost" style="height:44px;color:var(--b-amber);border-color:var(--b-amber);background:var(--b-amber-soft);" type="button" data-audit="touch">
            ${icon('bookmarkFill', 14)}
            <span>${f.favCount}</span>
          </button>
        </div>

        <section class="b-spec-grid" aria-label="模块规格">
          <div class="b-spec-cell">
            <div class="b-spec-k">作者</div>
            <div class="b-spec-v">${f.author}（已关注）</div>
          </div>
          <div class="b-spec-cell">
            <div class="b-spec-k">发布通道</div>
            <div class="b-spec-v">${f.channel}</div>
          </div>
          <div class="b-spec-cell">
            <div class="b-spec-k">运行特征</div>
            <div class="b-spec-v">免 MITM · 深浅色</div>
          </div>
          <div class="b-spec-cell">
            <div class="b-spec-k">最近更新</div>
            <div class="b-spec-v b-mono">${f.updatedAt}</div>
          </div>
        </section>

        <section>
          <div class="b-sec-label" style="margin-bottom:7px;">
            <span>用途说明</span>
            <span class="b-mono">OVERVIEW</span>
          </div>
          <p style="margin:0;font-size:13px;line-height:1.6;color:var(--b-ink);" data-audit="contrast">${f.detailSummary}</p>
        </section>

        <section>
          <div class="b-sec-label" style="margin-bottom:7px;">
            <span>更新说明 · ${f.version}</span>
            <span class="b-mono">CHANGELOG</span>
          </div>
          <div class="b-detail-notes">
            ${f.changelog
              .map(
                (line, idx) => `
              <div class="b-note-row">
                <span class="b-mono" style="font-size:11px;color:var(--b-muted);padding-top:2px;">0${idx + 1}</span>
                <span style="color:var(--b-ink);">${line}</span>
              </div>`
              )
              .join('')}
          </div>
        </section>

        <div style="padding:9px 11px;background:var(--b-surface);border:1px solid var(--b-line);border-radius:6px;font-size:11.5px;color:var(--b-muted);line-height:1.45;">
          本页仅展示演示设计状态，不触发实际模块安装、权限申请或账户授权。
        </div>
      </main>

      <div class="b-detail-cta-bar">
        <button class="b-btn-accent" style="flex:1;height:44px;justify-content:center;font-size:13.5px;" type="button" data-audit="touch">
          ${icon('download', 16)}<span>${f.actions.primary}</span>
        </button>
        <button class="b-btn-ghost" style="height:44px;" type="button" data-audit="touch">
          ${icon('link', 15)}<span>深链</span>
        </button>
        <button class="b-btn-ghost" style="height:44px;width:44px;padding:0;justify-content:center;" type="button" data-audit="touch" aria-label="分享">
          ${icon('share', 16)}
        </button>
      </div>
      ${homeIndicator()}
    </div>
  `;
}

export function renderMinimal({ term, page }) {
  if (page === 'detail') return renderDetailTgMobile();
  if (term === 'web-desktop') return renderDiscoverDesktop();
  return renderDiscoverMobile(term === 'tg-mobile');
}
