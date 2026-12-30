import { TIDE_DATA, icon, tideLogo, tgTopChrome, homeIndicator } from './data.js';

function heroWaveSvg() {
  return `
    <svg class="a-hero-wave" viewBox="0 0 240 160" fill="none" aria-hidden="true">
      <circle cx="176" cy="54" r="30" fill="#FF9E5E" opacity="0.88"/>
      <circle cx="176" cy="54" r="46" fill="#FF9E5E" opacity="0.16"/>
      <path d="M10 128c36-26 68-22 104 4s72 22 126-10v48H10v-42Z" fill="#63E2C6" opacity="0.22"/>
      <path d="M40 144c38-20 76-18 112 2s64 14 96-8v30H40v-24Z" fill="#FFFFFF" opacity="0.12"/>
      <path d="M150 96l8-28 8 28h-16Z" fill="#FCEEE0" opacity="0.85"/>
      <rect x="155" y="64" width="6" height="5" rx="1" fill="#FF8C42"/>
    </svg>
  `;
}

function renderMobileDock() {
  return `
    <div class="a-dock-wrap">
      <nav class="a-dock a-glass" aria-label="主导航">
        ${TIDE_DATA.nav
          .map(
            (n) => `
          <button class="a-dock-item ${n.active ? 'is-active' : ''}" type="button" data-audit="touch">
            ${icon(n.icon, 19)}
            <span>${n.label}</span>
            ${n.badge ? '<span class="a-dock-dot" aria-label="有更新"></span>' : ''}
          </button>`
          )
          .join('')}
      </nav>
    </div>
  `;
}

function renderFeaturedHero(isDesktop = false) {
  const f = TIDE_DATA.featured;
  return `
    <article class="a-hero-card ${isDesktop ? 'a-desk-hero' : ''}">
      ${heroWaveSvg()}
      <div class="a-hero-inner">
        <div class="a-hero-top">
          <span class="a-hero-kicker">${icon('sun', 13)} 今日精选 · ${f.category} · ${f.capability}</span>
          <span class="a-hero-fav" data-audit="contrast">${icon('bookmarkFill', 12)} 已收藏 ${f.favCount}</span>
        </div>
        <div class="a-hero-title-row">
          <h2 class="a-hero-title" data-audit="contrast">${f.title}</h2>
          <span class="a-hero-ver">${f.version}</span>
        </div>
        <p class="a-hero-desc" data-audit="contrast">${isDesktop ? f.summary : f.shortSummary + '，将节点延迟、分流命中与规则自检收拢为晨间概览。'}</p>
        <div class="a-hero-foot">
          <span class="a-hero-author">${f.author} · ${f.updatedAt}</span>
          <button class="a-hero-cta" type="button" data-audit="touch">
            <span class="a-hero-cta-face" data-audit="contrast">
              <span>查看详情</span>
              ${icon('arrowRight', 13)}
            </span>
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderModCard(mod, idx, isDesktop = false) {
  const stateClass = isDesktop ? (idx === 0 ? 'is-hover' : 'is-focus') : '';
  return `
    <article class="a-mod-card ${stateClass}">
      <div class="a-mod-squircle ${mod.tone === 'indigo' ? 'tone-indigo' : ''}">
        ${icon(mod.accentIcon, 19)}
      </div>
      <div class="a-mod-main">
        <div class="a-mod-head">
          <h3 class="a-mod-title ${mod.isLongTitle ? 'clamp-2' : ''}" ${mod.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${mod.title}</h3>
          <button class="a-fav-btn ${mod.fav ? 'is-fav' : ''}" type="button" data-audit="touch" aria-label="${mod.fav ? '已收藏，点击取消' : `收藏，当前 ${mod.favCount} 人收藏`}">
            <span class="a-fav-face" data-audit="contrast">
              ${icon(mod.fav ? 'bookmarkFill' : 'bookmark', 12)}
              <span>${mod.fav ? '已收藏' : mod.favCount}</span>
            </span>
          </button>
        </div>
        <p class="a-mod-desc ${isDesktop ? '' : 'clamp-2'}" data-audit="contrast">${isDesktop ? mod.summary : mod.shortSummary}</p>
        <div class="a-mod-meta">
          <span>${mod.author}</span>
          <span class="a-ver-pill">${mod.version}</span>
          <span class="a-chip-soft">${mod.capability}</span>
          ${isDesktop ? `<span style="margin-left:auto" class="a-mono">${mod.updatedAt}</span>` : ''}
        </div>
      </div>
    </article>
  `;
}

function renderUpdatesCard(limit = 3) {
  return `
    <div class="a-updates-card">
      ${TIDE_DATA.recentUpdates
        .slice(0, limit)
        .map(
          (u) => `
        <div class="a-upd-row">
          <div class="a-upd-left">
            <span class="a-upd-title clamp-1">${u.title}</span>
            <span class="a-upd-note clamp-1">${u.note}</span>
          </div>
          <div class="a-upd-right">
            <span class="a-ver-pill">${u.version}</span>
            <span class="a-upd-time">${u.time}</span>
          </div>
        </div>`
        )
        .join('')}
    </div>
  `;
}

function renderDiscoverMobile(isTg) {
  return `
    <div class="artboard dir-a term-${isTg ? 'tg-mobile' : 'web-mobile'}">
      ${
        isTg
          ? tgTopChrome({ leftLabel: '关闭', title: 'Tide', subtitle: '演示目录' })
          : `
        <header class="a-web-header">
          <div class="a-brand">
            ${tideLogo(30, 'spatial')}
            <div>
              <div class="a-brand-name">Tide</div>
              <div class="a-brand-sub">潮汐模块目录</div>
            </div>
          </div>
          <div class="a-web-actions">
            <button class="a-icon-pill" type="button" data-audit="touch" aria-label="分享链接">${icon('share', 17)}</button>
            <button class="a-login-pill" type="button" data-audit="touch" data-audit-label="login">${icon('login', 15)}<span>登录</span></button>
          </div>
        </header>
        <div class="a-guest-banner">
          <span>${TIDE_DATA.brand.guestNotice}</span>
          <button class="a-guest-copy-btn" type="button" data-audit="touch" aria-label="复制当前目录链接">
            <span class="a-guest-copy-face">${icon('link', 12)}<span>复制链接</span></span>
          </button>
        </div>`
      }

      <main class="a-mob-body">
        <div class="a-mob-title-row">
          <h1 class="a-mob-h1" data-audit="contrast">发现</h1>
          <span class="a-demo-pill">${TIDE_DATA.brand.demoLabel}</span>
        </div>

        <button class="a-search-box a-glass" type="button" data-audit="touch" aria-label="搜索模块、作者或用途">
          ${icon('search', 16)}
          <span class="a-search-text">${TIDE_DATA.search.placeholder}</span>
        </button>

        <div class="a-cat-row" role="tablist" aria-label="模块分类">
          ${TIDE_DATA.categories
            .map((c) => `<button class="a-cat-pill ${c.active ? 'is-active' : ''}" type="button" role="tab" aria-selected="${c.active}" data-audit="touch"><span class="a-cat-face" data-audit="contrast">${c.label}</span></button>`)
            .join('')}
        </div>

        ${renderFeaturedHero(false)}

        <div class="a-sec-head">
          <h2 class="a-sec-title">推荐模块</h2>
          <span class="a-sec-meta">稳定通道 · 2 项</span>
        </div>
        <div class="a-rec-list">
          ${TIDE_DATA.recommended.map((m, i) => renderModCard(m, i, false)).join('')}
        </div>

        <div class="a-sec-head">
          <h2 class="a-sec-title">最近更新</h2>
          <span class="a-sec-meta">查看全部</span>
        </div>
        ${renderUpdatesCard(3)}
      </main>

      ${renderMobileDock()}
      ${isTg ? homeIndicator() : ''}
    </div>
  `;
}

function renderDiscoverDesktop() {
  return `
    <div class="artboard dir-a term-web-desktop">
      <div class="a-desk-shell">
        <!-- Left Detached Glass Rail -->
        <aside class="a-desk-rail a-glass" aria-label="侧栏导航">
          <div class="a-brand" style="padding: 2px 6px 6px;">
            ${tideLogo(34, 'spatial')}
            <div>
              <div class="a-brand-name">Tide</div>
              <div class="a-brand-sub">KolaFlow · 潮汐</div>
            </div>
          </div>

          <nav class="a-desk-nav">
            ${TIDE_DATA.nav
              .map(
                (n, i) => `
              <button class="a-desk-nav-item ${n.active ? 'is-active' : i === 1 ? 'is-hover' : ''}" type="button" data-audit="contrast">
                <span class="a-desk-nav-item-l">${icon(n.icon, 18)}<span>${n.label}</span></span>
                ${n.badge ? `<span class="a-badge-count">${n.badge}</span>` : ''}
              </button>`
              )
              .join('')}
          </nav>

          <div class="a-desk-rail-foot">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <strong style="color:var(--a-ink);">访客模式</strong>
              <span class="a-demo-pill">${TIDE_DATA.brand.demoLabel}</span>
            </div>
            <span>收藏仅保存在本地，登录后可跨端同步。</span>
            <button class="a-btn-primary" style="height:38px;border-radius:12px;font-size:13px;" type="button" data-audit="contrast">
              ${icon('login', 14)}<span>登录 / 绑定账号</span>
            </button>
          </div>
        </aside>

        <!-- Center Bento Canvas -->
        <main class="a-desk-center">
          <div class="a-desk-topbar a-glass">
            <div class="a-desk-search" role="search">
              ${icon('search', 17)}
              <span class="a-search-text">${TIDE_DATA.search.placeholder}</span>
              <span class="a-kbd">${TIDE_DATA.search.shortcut}</span>
            </div>
            <button class="a-btn-secondary" style="height:44px;border-radius:999px;" type="button">
              ${icon('share', 15)}<span>分享</span>
            </button>
            <button class="a-login-pill" style="height:44px;" type="button" data-audit="contrast">
              ${icon('login', 15)}<span>登录</span>
            </button>
          </div>

          <div class="a-desk-toolbar">
            <div class="a-cat-row">
              ${TIDE_DATA.categories
                .map((c) => `<button class="a-cat-pill ${c.active ? 'is-active' : ''}" type="button" role="tab" aria-selected="${c.active}"><span class="a-cat-face" data-audit="contrast">${c.label}</span></button>`)
                .join('')}
            </div>
            <div class="a-seg-group" aria-label="通道切换">
              ${TIDE_DATA.channels
                .map((ch) => `<button class="a-seg-btn ${ch.active ? 'is-active' : ''}" type="button">${ch.label}</button>`)
                .join('')}
            </div>
          </div>

          ${renderFeaturedHero(true)}

          <div class="a-sec-head">
            <h2 class="a-sec-title" style="font-size:15px;">推荐模块</h2>
            <span class="a-sec-meta">左卡悬停态 · 右卡键盘焦点态（示意）</span>
          </div>
          <div class="a-desk-rec-grid">
            ${TIDE_DATA.recommended.map((m, i) => renderModCard(m, i, true)).join('')}
          </div>

          <div class="a-desk-hint-bar">
            <span>快捷键：<span class="a-kbd">⌘K</span> 搜索 · <span class="a-kbd">J</span>/<span class="a-kbd">K</span> 切换卡片 · <span class="a-kbd">S</span> 收藏</span>
            <span>${TIDE_DATA.brand.demoNotice}</span>
          </div>
        </main>

        <!-- Right Floating Glass Rail -->
        <aside class="a-desk-right">
          <section class="a-desk-island-card a-glass">
            <div class="a-sec-head" style="padding:0;">
              <h2 class="a-sec-title" style="font-size:15px;">最近更新</h2>
              <span class="a-demo-pill">3 条记录</span>
            </div>
            ${renderUpdatesCard(3)}
          </section>

          <section class="a-desk-island-card a-glass">
            <div class="a-sec-head" style="padding:0;">
              <h2 class="a-sec-title" style="font-size:15px;">作者信息</h2>
              <span class="a-sec-meta">示例工作室</span>
            </div>
            <div>
              ${TIDE_DATA.authors
                .map(
                  (au) => `
                <div class="a-author-item">
                  <span class="a-avatar">${au.initials}</span>
                  <div style="min-width:0;">
                    <div style="font-size:13.5px;font-weight:700;color:var(--a-ink);">${au.name}</div>
                    <div style="font-size:11.5px;color:var(--a-muted);">${au.bio} · ${au.countLabel}</div>
                  </div>
                  <button class="a-follow-pill ${au.followed ? 'is-followed' : ''}" type="button"><span class="a-follow-face" data-audit="contrast">${au.followed ? '已关注' : '关注'}</span></button>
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
    <div class="artboard dir-a term-tg-mobile">
      ${tgTopChrome({ leftLabel: '返回', leftBack: true, title: '模块详情', subtitle: '演示条目' })}
      <div class="a-detail-backdrop">
        <div class="a-detail-peeking">
          <span>发现 · 今日精选</span>
          <span>空间浮层背景层</span>
        </div>

        <main class="a-sheet">
          <div class="a-grabber" aria-hidden="true"></div>

          <div class="a-detail-hero">
            <div class="a-detail-icon">${icon('sun', 28)}</div>
            <div style="flex:1;min-width:0;">
              <div style="display:flex;align-items:center;gap:8px;">
                <h1 class="a-detail-h1" data-audit="contrast">${f.title}</h1>
                <span class="a-ver-pill">${f.version}</span>
                <span class="a-demo-pill">${TIDE_DATA.brand.demoLabel}</span>
              </div>
              <div class="a-detail-sub">
                <span>${f.channel}</span>
                <span>·</span>
                <span>${f.updatedAt}</span>
              </div>
            </div>
          </div>

          <div class="a-author-item" style="padding:2px 4px 2px 12px;min-height:52px;border-radius:16px;background:var(--a-bg);border:1px solid var(--a-border);">
            <span class="a-avatar">RS</span>
            <div>
              <div style="font-size:13.5px;font-weight:700;color:var(--a-ink);">${f.author}</div>
              <div style="font-size:11.5px;color:var(--a-muted);">官方示例工作室 · ${f.authorMeta}</div>
            </div>
            <button class="a-follow-pill is-followed" type="button" data-audit="touch"><span class="a-follow-face">已关注</span></button>
          </div>

          <div class="a-detail-fav-bar">
            <div style="display:flex;align-items:center;gap:7px;font-size:13px;font-weight:650;color:var(--a-coral);">
              ${icon('bookmarkFill', 16)}
              <span>已收藏 · ${f.favCount}</span>
            </div>
            <button class="a-follow-pill a-unfav-btn" type="button" data-audit="touch"><span class="a-follow-face">取消收藏</span></button>
          </div>

          <section>
            <h2 class="a-sec-title" style="margin-bottom:5px;">用途说明</h2>
            <p style="margin:0;font-size:13px;line-height:1.58;color:var(--a-ink);" data-audit="contrast">${f.detailSummary}</p>
          </section>

          <section class="a-cap-grid">
            ${f.capabilities
              .map(
                (cap, i) => `
              <div class="a-cap-chip">
                ${icon(i === 0 ? 'sliders' : i === 1 ? 'shield' : i === 2 ? 'sparkles' : 'circleCheck', 15)}
                <span>${cap}</span>
              </div>`
              )
              .join('')}
          </section>

          <section class="a-changelog-card">
            <div class="a-sec-head" style="padding:0;">
              <h2 class="a-sec-title">更新说明</h2>
              <span class="a-ver-pill">${f.version}</span>
            </div>
            ${f.changelog
              .map(
                (line) => `
              <div class="a-changelog-item">
                <span style="color:var(--a-accent);margin-top:2px;">${icon('check', 14)}</span>
                <span>${line}</span>
              </div>`
              )
              .join('')}
          </section>
        </main>

        <div class="a-detail-actions a-glass">
          <button class="a-btn-primary" type="button" data-audit="touch" data-audit-contrast="true">
            ${icon('download', 17)}
            <span>${f.actions.primary}</span>
          </button>
          <button class="a-btn-secondary" type="button" data-audit="touch">
            ${icon('link', 15)}
            <span>深链</span>
          </button>
          <button class="a-btn-secondary" type="button" data-audit="touch" aria-label="分享">
            ${icon('share', 16)}
          </button>
        </div>
      </div>
      ${homeIndicator()}
    </div>
  `;
}

export function renderSpatial({ term, page }) {
  if (page === 'detail') return renderDetailTgMobile();
  if (term === 'web-desktop') return renderDiscoverDesktop();
  return renderDiscoverMobile(term === 'tg-mobile');
}
