import { TIDE_DATA, icon, tideLogo, tgTopChrome, homeIndicator } from './data.js';

function tidalEditorialArt(w = 82, h = 108, showIssue = false) {
  return `
    <svg width="${w}" height="${h}" viewBox="0 0 180 180" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
      <rect width="180" height="180" fill="#083238"/>
      <circle cx="96" cy="64" r="32" fill="#FF9E5E"/>
      <circle cx="96" cy="64" r="46" stroke="#FFFFFF" stroke-width="1" opacity="0.22"/>
      <path d="M0 118c32-18 64-16 96 4s56 18 84-6v64H0v-62Z" fill="#146460"/>
      <path d="M0 142c36-16 68-12 100 6s52 14 80-4v36H0v-38Z" fill="#5CE0C4" opacity="0.40"/>
      <path d="M36 114l7-26 7 26h-14Z" fill="#FCEEE0" opacity="0.90"/>
      <rect x="40.5" y="84" width="5" height="4" rx="1" fill="#FF8C42"/>
      ${showIssue ? '<text x="90" y="166" text-anchor="middle" fill="#EAF7F5" font-family="SF Mono, Menlo, monospace" font-size="10.5" letter-spacing="2" opacity="0.86">R1 STUDIO · V1.0</text>' : ''}
    </svg>
  `;
}

function renderMobileDock() {
  return `
    <div class="ah-dock-wrap">
      <nav class="ah-dock ah-glass" aria-label="主导航">
        ${TIDE_DATA.nav
          .map(
            (n) => `
          <button class="ah-dock-item ${n.active ? 'is-active' : ''}" type="button" data-audit="touch">
            ${icon(n.icon, 19)}
            <span>${n.label}</span>
            ${n.badge ? '<span class="ah-dock-dot" aria-label="有更新"></span>' : ''}
          </button>`
          )
          .join('')}
      </nav>
    </div>
  `;
}

function renderHero(isDesktop = false) {
  const f = TIDE_DATA.featured;
  return `
    <article class="ah-hero-card ${isDesktop ? 'ah-desk-hero' : ''}">
      <div class="ah-hero-content">
        <div class="ah-hero-top">
          <span class="ah-hero-kicker">${icon('sun', 12)} 今日精选 · ${f.category} · ${f.capability}</span>
          <span class="ah-hero-fav" data-audit="contrast">${icon('bookmarkFill', 11)} ${f.favCount}</span>
        </div>
        <div class="ah-hero-title-row">
          <h2 class="ah-hero-title" data-audit="contrast">${f.title}</h2>
          <span class="ah-hero-ver">${f.version}</span>
        </div>
        <p class="ah-hero-desc" data-audit="contrast">${isDesktop ? f.summary : f.shortSummary + '，将节点延迟与规则自检收拢为清晰晨间概览。'}</p>
        <div class="ah-hero-byline">
          <span class="ah-monogram-sm">RS</span>
          <span class="ah-hero-author">${f.author} · <span class="ah-mono">${f.updatedAt}</span></span>
          <button class="ah-hero-cta" type="button" data-audit="contrast">
            <span>详情</span>
            ${icon('arrowRight', 12)}
          </button>
        </div>
      </div>
      <div class="ah-hero-art-box">
        ${isDesktop ? tidalEditorialArt(196, 178, true) : tidalEditorialArt(82, 108, false)}
      </div>
    </article>
  `;
}

function renderNumberedDispatch(limit = 3) {
  return `
    <div class="ah-group-card">
      ${TIDE_DATA.recentUpdates
        .slice(0, limit)
        .map(
          (u) => `
        <div class="ah-dispatch-row">
          <span class="ah-dispatch-num" data-audit="contrast">${u.index}</span>
          <div style="min-width:0;">
            <div class="clamp-1" style="font-size:12.5px;font-weight:680;color:var(--a-ink);">${u.title}</div>
            <div class="clamp-1" style="font-size:11px;color:var(--a-muted);margin-top:1px;">${u.note}</div>
          </div>
          <div class="ah-row-right" style="gap:2px;">
            <span class="ah-ver-pill" style="font-size:10px;padding:1px 5px;">${u.version}</span>
            <span class="ah-mono" style="font-size:10px;color:var(--a-muted);white-space:nowrap;">${u.time}</span>
          </div>
        </div>`
        )
        .join('')}
    </div>
  `;
}

function renderDiscoverMobile(isTg) {
  return `
    <div class="artboard dir-ah term-${isTg ? 'tg-mobile' : 'web-mobile'}">
      ${
        isTg
          ? tgTopChrome({ leftLabel: '关闭', title: 'Tide', subtitle: 'A+ 融合预览' })
          : `
        <header class="ah-web-header">
          <div class="ah-brand">
            ${tideLogo(30, 'spatial')}
            <div>
              <div class="ah-brand-name">Tide</div>
              <div class="ah-brand-sub">潮汐模块目录</div>
            </div>
          </div>
          <div class="ah-web-actions">
            <button class="ah-icon-pill" type="button" data-audit="touch" aria-label="分享链接">${icon('share', 17)}</button>
            <button class="ah-login-pill" type="button" data-audit="touch">${icon('login', 15)}<span>登录</span></button>
          </div>
        </header>
        <div class="ah-guest-banner">
          <span>${TIDE_DATA.brand.guestNotice}</span>
          <button type="button">${icon('link', 12)}<span>复制链接</span></button>
        </div>`
      }

      <main class="ah-mob-body">
        <div class="ah-mob-title-row">
          <h1 class="ah-mob-h1" data-audit="contrast">发现</h1>
          <span class="ah-demo-pill">${TIDE_DATA.brand.demoLabel}</span>
        </div>

        <div class="ah-search-box ah-glass" role="search">
          ${icon('search', 16)}
          <span class="ah-search-text">${TIDE_DATA.search.placeholder}</span>
          <span class="ah-kbd">/</span>
        </div>

        <div class="ah-cat-row" role="tablist" aria-label="模块分类">
          ${TIDE_DATA.categories
            .map((c) => `<button class="ah-cat-pill ${c.active ? 'is-active' : ''}" type="button" data-audit="contrast">${c.label}</button>`)
            .join('')}
        </div>

        ${renderHero(false)}

        <div class="ah-sec-head">
          <h2 class="ah-sec-title">推荐模块</h2>
          <div class="ah-density-switch" aria-label="列表密度切换">
            <span class="ah-density-btn">舒适</span>
            <span class="ah-density-btn is-active">紧凑</span>
          </div>
        </div>
        <div class="ah-group-card">
          ${TIDE_DATA.recommended
            .map(
              (m) => `
            <article class="ah-compact-row">
              <div class="ah-row-main">
                <h3 class="ah-row-title ${m.isLongTitle ? 'clamp-2' : ''}" ${m.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${m.title}</h3>
                <p class="ah-row-desc clamp-1" data-audit="contrast">${m.shortSummary}</p>
                <div class="ah-row-meta">
                  <span style="font-weight:600;color:var(--a-ink);">${m.author}</span>
                  <span>·</span>
                  <span>${m.category}</span>
                  <span class="ah-cap-code">${m.capability}</span>
                </div>
              </div>
              <div class="ah-row-right">
                <span class="ah-ver-pill">${m.version}</span>
                <span class="ah-fav-pill ${m.fav ? 'is-fav' : ''}" data-audit="contrast">
                  ${icon(m.fav ? 'bookmarkFill' : 'bookmark', 11)}
                  <span>${m.favCount}</span>
                </span>
              </div>
            </article>`
            )
            .join('')}
        </div>

        <div class="ah-sec-head">
          <h2 class="ah-sec-title">最近更新</h2>
          <span class="ah-mono" style="font-size:10.5px;color:var(--a-muted);">01–0${isTg ? 3 : 2}</span>
        </div>
        ${renderNumberedDispatch(isTg ? 3 : 2)}
      </main>

      ${renderMobileDock()}
      ${isTg ? homeIndicator() : ''}
    </div>
  `;
}

function renderDiscoverDesktop() {
  return `
    <div class="artboard dir-ah term-web-desktop">
      <div class="ah-desk-shell">
        <!-- Left Detached Glass Rail (A) + Quick Views (B) -->
        <aside class="ah-desk-rail ah-glass" aria-label="侧栏导航">
          <div class="ah-brand" style="padding: 2px 6px 6px;">
            ${tideLogo(34, 'spatial')}
            <div>
              <div class="ah-brand-name">Tide</div>
              <div class="ah-brand-sub">KolaFlow · A+ 融合版</div>
            </div>
          </div>

          <nav class="ah-desk-nav">
            ${TIDE_DATA.nav
              .map(
                (n, i) => `
              <button class="ah-desk-nav-item ${n.active ? 'is-active' : i === 1 ? 'is-hover' : ''}" type="button" data-audit="contrast">
                <span class="ah-desk-nav-item-l">${icon(n.icon, 18)}<span>${n.label}</span></span>
                ${n.badge ? `<span class="ah-badge-count">${n.badge}</span>` : ''}
              </button>`
              )
              .join('')}
          </nav>

          <div class="ah-desk-quick">
            <div style="font-size:10.5px;font-weight:720;color:var(--a-muted);padding:0 10px 2px;letter-spacing:0.04em;">快捷视图</div>
            <div class="ah-desk-quick-item"><span>已收藏模块</span><span class="ah-mono">2</span></div>
            <div class="ah-desk-quick-item"><span>通道：稳定</span><span class="ah-mono" style="color:var(--a-accent);">●</span></div>
            <div class="ah-desk-quick-item"><span>免 MITM</span><span class="ah-mono">2</span></div>
          </div>

          <div class="ah-desk-rail-foot">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <strong style="color:var(--a-ink);">访客模式</strong>
              <span class="ah-demo-pill">${TIDE_DATA.brand.demoLabel}</span>
            </div>
            <span>收藏仅保存在本地，登录后可跨端同步。</span>
            <button class="ah-btn-primary" style="height:38px;border-radius:12px;font-size:13px;" type="button" data-audit="contrast">
              ${icon('login', 14)}<span>登录 / 绑定账号</span>
            </button>
          </div>
        </aside>

        <!-- Center Spatial Bento + Compact Table Canvas -->
        <main class="ah-desk-center">
          <div class="ah-desk-topbar ah-glass">
            <div class="ah-desk-search" role="search">
              ${icon('search', 17)}
              <span class="ah-search-text">${TIDE_DATA.search.placeholder}</span>
              <span class="ah-kbd">${TIDE_DATA.search.shortcut}</span>
            </div>
            <button class="ah-btn-secondary" style="height:44px;border-radius:999px;" type="button">
              ${icon('share', 15)}<span>分享</span>
            </button>
            <button class="ah-login-pill" type="button" data-audit="contrast">
              ${icon('login', 15)}<span>登录</span>
            </button>
          </div>

          <div class="ah-desk-toolbar">
            <div class="ah-cat-row">
              ${TIDE_DATA.categories
                .map((c) => `<button class="ah-cat-pill ${c.active ? 'is-active' : ''}" type="button" data-audit="contrast">${c.label} <span class="ah-mono" style="opacity:0.78;">${c.count}</span></button>`)
                .join('')}
            </div>
            <div class="ah-seg-group" aria-label="通道切换">
              ${TIDE_DATA.channels
                .map((ch) => `<button class="ah-seg-btn ${ch.active ? 'is-active' : ''}" type="button">${ch.label}</button>`)
                .join('')}
            </div>
          </div>

          ${renderHero(true)}

          <div class="ah-sec-head" style="padding-top:2px;">
            <h2 class="ah-sec-title" style="font-size:15px;">推荐模块 <span class="ah-sec-meta" style="font-weight:500;">· 首行悬停态 / 次行键盘焦点态（示意）</span></h2>
            <div class="ah-density-switch" aria-label="视图切换">
              <span class="ah-density-btn" style="padding:3px 10px;font-size:11.5px;">卡片</span>
              <span class="ah-density-btn is-active" style="padding:3px 10px;font-size:11.5px;">紧凑表</span>
            </div>
          </div>

          <div class="ah-group-card" style="border-radius:20px;">
            <div class="ah-table-head">
              <span>模块 / 用途</span>
              <span>作者</span>
              <span>分类 / 能力</span>
              <span>版本</span>
              <span style="text-align:right;">收藏</span>
            </div>
            ${TIDE_DATA.recommended
              .map(
                (m, i) => `
              <article class="ah-table-row ${i === 0 ? 'is-hover' : 'is-focus'}">
                <div style="min-width:0;">
                  <div class="ah-row-title" style="font-size:14.5px;" ${m.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${m.title}</div>
                  <div class="ah-row-desc" style="margin-bottom:0;font-size:12.5px;" data-audit="contrast">${m.summary}</div>
                </div>
                <span style="font-size:12.5px;color:var(--a-ink);font-weight:620;">${m.author}</span>
                <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                  <span style="font-size:11.5px;color:var(--a-muted);">${m.category}</span>
                  <span class="ah-cap-code">${m.capability}</span>
                </div>
                <div style="display:flex;flex-direction:column;gap:3px;">
                  <span class="ah-ver-pill" style="align-self:flex-start;">${m.version}</span>
                  <span class="ah-mono" style="font-size:10.5px;color:var(--a-muted);">${m.updatedAt}</span>
                </div>
                <div style="text-align:right;">
                  <span class="ah-fav-pill ${m.fav ? 'is-fav' : ''}" style="font-size:11.5px;padding:3px 8px;" data-audit="contrast">
                    ${icon(m.fav ? 'bookmarkFill' : 'bookmark', 12)} ${m.favCount}
                  </span>
                </div>
              </article>`
              )
              .join('')}
          </div>

          <div class="ah-desk-hint-bar">
            <span>快捷键：<span class="ah-kbd">⌘K</span> 搜索 · <span class="ah-kbd">↑</span>/<span class="ah-kbd">↓</span> 移动焦点 · <span class="ah-kbd">Enter</span> 打开详情 · <span class="ah-kbd">S</span> 收藏</span>
            <span>${TIDE_DATA.brand.demoNotice}</span>
          </div>
        </main>

        <!-- Right Floating Glass Rail: C-style Numbered Dispatch + Author Spotlight -->
        <aside class="ah-desk-right">
          <section class="ah-desk-island-card ah-glass">
            <div class="ah-sec-head" style="padding:0;">
              <h2 class="ah-sec-title" style="font-size:15px;">最近更新</h2>
              <span class="ah-demo-pill ah-mono">01–03</span>
            </div>
            ${renderNumberedDispatch(3)}
          </section>

          <section class="ah-desk-island-card ah-glass">
            <div class="ah-sec-head" style="padding:0;">
              <h2 class="ah-sec-title" style="font-size:15px;">作者聚焦</h2>
              <span class="ah-sec-meta">代表作索引</span>
            </div>
            <div class="ah-group-card" style="box-shadow:none;">
              ${TIDE_DATA.authors
                .map(
                  (au) => `
                <div class="ah-author-card">
                  <span class="ah-monogram">${au.initials}</span>
                  <div style="min-width:0;flex:1;">
                    <div style="font-size:13.5px;font-weight:720;color:var(--a-ink);">${au.name}</div>
                    <div style="font-size:11.5px;color:var(--a-muted);">${au.bio} · ${au.countLabel}</div>
                    <div style="font-size:11px;color:var(--a-accent);font-weight:600;margin-top:2px;">代表作：${au.modules}</div>
                  </div>
                  <button class="ah-follow-pill ${au.followed ? 'is-followed' : ''}" type="button" data-audit="contrast">${au.followed ? '已关注' : '关注'}</button>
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
    <div class="artboard dir-ah term-tg-mobile">
      ${tgTopChrome({ leftLabel: '返回', leftBack: true, title: '模块详情', subtitle: 'A+ 融合预览' })}
      <div class="ah-detail-backdrop">
        <div class="ah-detail-peeking">
          <span>发现 · 今日精选</span>
          <span>空间浮层背景层</span>
        </div>

        <main class="ah-sheet">
          <div class="ah-grabber" aria-hidden="true"></div>

          <div class="ah-detail-hero">
            <div class="ah-detail-art">${tidalEditorialArt(56, 56, false)}</div>
            <div style="flex:1;min-width:0;">
              <div style="display:flex;align-items:center;gap:7px;">
                <h1 style="margin:0;font-size:23px;font-weight:800;letter-spacing:-0.03em;line-height:1.15;" data-audit="contrast">${f.title}</h1>
                <span class="ah-ver-pill">${f.version}</span>
                <span class="ah-demo-pill">${TIDE_DATA.brand.demoLabel}</span>
              </div>
              <div style="margin-top:3px;font-size:11.5px;color:var(--a-muted);">
                ${f.channel} · <span class="ah-mono">${f.updatedAt}</span>
              </div>
            </div>
            <span class="ah-fav-pill is-fav" style="padding:5px 9px;font-size:11.5px;" data-audit="contrast">
              ${icon('bookmarkFill', 12)} ${f.favCount}
            </span>
          </div>

          <!-- C-style Author Byline Strip -->
          <div style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:16px;background:var(--a-bg);border:1px solid var(--a-border);">
            <span class="ah-monogram" style="width:36px;height:36px;font-size:12px;">RS</span>
            <div style="min-width:0;">
              <div style="font-size:13.5px;font-weight:720;color:var(--a-ink);">${f.author}</div>
              <div style="font-size:11.5px;color:var(--a-muted);">官方示例工作室 · 代表作：晨光 · 海风</div>
            </div>
            <button class="ah-follow-pill is-followed" style="height:44px;padding:0 14px;" type="button" data-audit="touch">已关注</button>
          </div>

          <!-- B-style 2x2 Key-Value Specification Grid -->
          <section class="ah-spec-grid" aria-label="核心规格">
            <div class="ah-spec-cell">
              <div class="ah-spec-k">版本 / 通道</div>
              <div class="ah-spec-v ah-mono">${f.version} · 稳定</div>
            </div>
            <div class="ah-spec-cell">
              <div class="ah-spec-k">分类 / 能力</div>
              <div class="ah-spec-v">${f.category} · ${f.capability}</div>
            </div>
            <div class="ah-spec-cell">
              <div class="ah-spec-k">运行特征</div>
              <div class="ah-spec-v">深浅色 · 无需真账</div>
            </div>
            <div class="ah-spec-cell">
              <div class="ah-spec-k">最近更新</div>
              <div class="ah-spec-v ah-mono">${f.updatedAt}</div>
            </div>
          </section>

          <section>
            <h2 class="ah-sec-title" style="margin-bottom:4px;">用途说明</h2>
            <p style="margin:0;font-size:12.5px;line-height:1.58;color:var(--a-ink);" data-audit="contrast">${f.detailSummary}</p>
          </section>

          <!-- C-style Numbered Editorial Changelog inside Spatial rounded card -->
          <section>
            <div class="ah-sec-head" style="padding:0 0 6px;">
              <h2 class="ah-sec-title">更新说明</h2>
              <span class="ah-ver-pill">${f.version}</span>
            </div>
            <div class="ah-group-card" style="box-shadow:none;background:var(--a-bg);border-radius:16px;">
              ${f.changelog
                .map(
                  (line, idx) => `
                <div class="ah-dispatch-row" style="grid-template-columns:24px 1fr;padding:8px 12px;">
                  <span class="ah-dispatch-num">0${idx + 1}</span>
                  <span style="font-size:12.5px;line-height:1.45;color:var(--a-ink);">${line}</span>
                </div>`
                )
                .join('')}
            </div>
          </section>
        </main>

        <div class="ah-detail-actions ah-glass">
          <button class="ah-btn-primary" style="flex:1;" type="button" data-audit="touch" data-audit-contrast="true">
            ${icon('download', 17)}
            <span>${f.actions.primary}</span>
          </button>
          <button class="ah-btn-secondary" type="button" data-audit="touch">
            ${icon('link', 15)}
            <span>深链</span>
          </button>
          <button class="ah-btn-secondary" type="button" data-audit="touch" aria-label="分享">
            ${icon('share', 16)}
          </button>
        </div>
      </div>
      ${homeIndicator()}
    </div>
  `;
}

export function renderHybrid({ term, page }) {
  if (page === 'detail') return renderDetailTgMobile();
  if (term === 'web-desktop') return renderDiscoverDesktop();
  return renderDiscoverMobile(term === 'tg-mobile');
}
