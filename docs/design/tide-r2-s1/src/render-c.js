import { TIDE_DATA, icon, tideLogo, tgTopChrome, homeIndicator } from './data.js';

function editorialArt(w = 84, h = 98) {
  return `
    <svg width="${w}" height="${h}" viewBox="0 0 180 200" fill="none" aria-hidden="true">
      <rect width="180" height="200" fill="#0B3B3F"/>
      <circle cx="90" cy="76" r="34" fill="#E88660"/>
      <circle cx="90" cy="76" r="48" stroke="#F6E9DC" stroke-width="1" opacity="0.28"/>
      <path d="M0 132c30-16 58-14 90 4s60 18 90-4v68H0v-68Z" fill="#175D5C"/>
      <path d="M0 156c36-14 66-10 96 6s54 14 84-4v42H0v-44Z" fill="#52C7B8" opacity="0.38"/>
      <path d="M40 128h100" stroke="#F6E9DC" stroke-width="1.2" opacity="0.45"/>
      <text x="90" y="182" text-anchor="middle" fill="#FAF8F4" font-family="Georgia, serif" font-size="11" letter-spacing="2.4" opacity="0.88">ISSUE 01</text>
    </svg>
  `;
}

function renderBottomNav(hasHomeInd) {
  return `
    <nav class="c-bottom-nav ${hasHomeInd ? 'has-home-ind' : ''}" aria-label="主导航">
      ${TIDE_DATA.nav
        .map(
          (n) => `
        <button class="c-bnav-item ${n.active ? 'is-active' : ''}" type="button" data-audit="touch">
          ${icon(n.icon, 18)}
          <span>${n.label}</span>
        </button>`
        )
        .join('')}
    </nav>
  `;
}

function renderDispatchList(limit = 3, compact = false) {
  return `
    <div class="c-dispatch-list">
      ${TIDE_DATA.recentUpdates
        .slice(0, limit)
        .map(
          (u) => `
        <article class="c-dispatch-row" style="${compact ? 'padding:5px 0;' : 'padding:12px 0;'}">
          <span class="c-dispatch-num">${u.index}</span>
          <div style="min-width:0;">
            <div class="c-serif clamp-1" style="font-size:${compact ? '12.5px' : '15px'};font-weight:700;color:var(--c-ink);">${u.title}</div>
            <div class="clamp-1" style="font-size:${compact ? '10.5px' : '12.5px'};color:var(--c-muted);margin-top:2px;">${u.note}</div>
            ${compact ? '' : `<div style="font-size:11px;color:var(--c-muted);margin-top:4px;">${u.author} · <span class="c-mono">${u.version}</span></div>`}
          </div>
          <span class="c-mono" style="font-size:10.5px;color:var(--c-muted);white-space:nowrap;">${u.time}</span>
        </article>`
        )
        .join('')}
    </div>
  `;
}

function renderDiscoverMobile(isTg) {
  const f = TIDE_DATA.featured;
  return `
    <div class="artboard dir-c term-${isTg ? 'tg-mobile' : 'web-mobile'}">
      ${
        isTg
          ? tgTopChrome({ leftLabel: '关闭', title: 'Tide · 潮汐刊', subtitle: '演示目录' })
          : `
        <header class="c-web-masthead">
          <div class="c-brand">
            ${tideLogo(28, 'editorial')}
            <div>
              <div class="c-brand-title">Tide</div>
              <div class="c-brand-sub">潮汐刊 · 演示</div>
            </div>
          </div>
          <div style="display:flex;gap:7px;">
            <button class="c-btn-outline" style="height:44px;width:44px;padding:0;justify-content:center;" type="button" data-audit="touch" aria-label="分享">${icon('share', 15)}</button>
            <button class="c-btn-solid" style="height:44px;padding:0 14px;" type="button" data-audit="touch">登录</button>
          </div>
        </header>
        <div class="c-colophon-strip">
          <span>${TIDE_DATA.brand.guestNotice}</span>
          <button type="button">复制链接</button>
        </div>`
      }

      <main class="c-mob-body">
        <div class="c-search" role="search">
          ${icon('search', 15)}
          <span class="c-search-text">${TIDE_DATA.search.placeholder}</span>
          <span class="c-kicker" style="color:var(--c-muted);font-size:10px;">${TIDE_DATA.brand.demoLabel}</span>
        </div>

        <nav class="c-tabs" role="tablist" aria-label="栏目筛选">
          ${TIDE_DATA.categories
            .map((c) => `<button class="c-tab-item ${c.active ? 'is-active' : ''}" type="button" data-audit="contrast">${c.label}</button>`)
            .join('')}
        </nav>

        <article class="c-cover">
          <div style="min-width:0;">
            <div class="c-kicker" data-audit="contrast">今日精选 · ${f.category}</div>
            <h1 class="c-cover-title" data-audit="contrast">${f.title}</h1>
            <p class="c-cover-desc clamp-2" data-audit="contrast">${f.shortSummary}，收拢节点延迟与规则自检。</p>
            <div class="c-byline">
              <span>${f.author}</span>
              <span style="color:var(--c-muted);">·</span>
              <span class="c-mono" style="color:var(--c-muted);">${f.version}</span>
              <span class="c-fav-pill is-fav" style="margin-left:auto;">${icon('bookmarkFill', 11)} ${f.favCount}</span>
            </div>
          </div>
          <div class="c-cover-art">${editorialArt(84, 98)}</div>
        </article>

        <div class="c-sec-head">
          <h2 class="c-sec-title">编辑推荐</h2>
          <span class="c-kicker" style="color:var(--c-muted);">稳定通道</span>
        </div>
        <div class="c-story-grid">
          ${TIDE_DATA.recommended
            .map(
              (m) => `
            <article class="c-story-card">
              <div class="c-story-top">
                <span class="c-kicker" style="font-size:10px;color:var(--c-ocean);">${m.category} · ${m.capability}</span>
                <span class="c-fav-pill ${m.fav ? 'is-fav' : ''}" data-audit="contrast">
                  ${icon(m.fav ? 'bookmarkFill' : 'bookmark', 11)} ${m.fav ? '已收藏' : m.favCount}
                </span>
              </div>
              <h3 class="c-story-title ${m.isLongTitle ? 'clamp-2' : ''}" ${m.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${m.title}</h3>
              <p class="c-story-desc clamp-1" data-audit="contrast">${m.shortSummary}</p>
              <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--c-muted);">
                <span>${m.author}</span>
                <span class="c-mono">${m.version} · ${m.updatedAt}</span>
              </div>
            </article>`
            )
            .join('')}
        </div>

        <div class="c-sec-head">
          <h2 class="c-sec-title">最近更新</h2>
          <span class="c-mono" style="font-size:10.5px;color:var(--c-muted);">VOL.01</span>
        </div>
        ${renderDispatchList(2, true)}
      </main>

      ${renderBottomNav(isTg)}
      ${isTg ? homeIndicator() : ''}
    </div>
  `;
}

function renderDiscoverDesktop() {
  const f = TIDE_DATA.featured;
  return `
    <div class="artboard dir-c term-web-desktop">
      <div class="c-desk-shell">
        <!-- Top Horizontal Editorial Masthead (NO left sidebar) -->
        <header class="c-desk-masthead">
          <div class="c-brand">
            ${tideLogo(32, 'editorial')}
            <div>
              <div class="c-brand-title" style="font-size:22px;">Tide · 潮汐</div>
              <div class="c-brand-sub">${TIDE_DATA.brand.vol}</div>
            </div>
          </div>

          <nav class="c-desk-nav" aria-label="主导航">
            ${TIDE_DATA.nav
              .map(
                (n) => `
              <button class="c-desk-nav-item ${n.active ? 'is-active' : ''}" type="button" data-audit="contrast">${n.label}</button>`
              )
              .join('')}
          </nav>

          <div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;">
            <button class="c-btn-outline" style="height:36px;border-color:var(--c-rule);color:var(--c-muted);font-weight:500;" type="button">
              ${icon('search', 14)}<span>搜索…</span><span class="c-mono" style="font-size:10.5px;opacity:0.75;">${TIDE_DATA.search.shortcut}</span>
            </button>
            <button class="c-btn-outline" style="height:36px;" type="button">${icon('share', 14)}</button>
            <button class="c-btn-solid" style="height:36px;" type="button" data-audit="contrast">登录</button>
          </div>
        </header>

        <!-- Sub-bar with underline categories -->
        <div class="c-desk-subbar">
          <div style="display:flex;gap:24px;align-items:center;height:100%;">
            ${TIDE_DATA.categories
              .map((c) => `<button class="c-tab-item ${c.active ? 'is-active' : ''}" style="height:100%;padding:0;" type="button" data-audit="contrast">${c.label}</button>`)
              .join('')}
          </div>
          <div style="display:flex;align-items:center;gap:14px;font-size:12px;color:var(--c-muted);">
            <span>通道：<strong style="color:var(--c-ink);">稳定通道</strong> / Beta</span>
            <span>·</span>
            <span>${TIDE_DATA.brand.demoNotice}</span>
          </div>
        </div>

        <!-- Centered 12-Col Editorial Spread -->
        <main class="c-desk-main">
          <!-- Row 1: 7:5 Asymmetric Spread -->
          <section class="c-spread-top">
            <article class="c-desk-cover">
              <div>
                <div class="c-kicker" data-audit="contrast">今日主推 · FEATURED · ${f.category}</div>
                <h1 class="c-cover-title" data-audit="contrast">${f.title}</h1>
                <p class="c-cover-desc" data-audit="contrast">${f.summary}</p>
                <div class="c-byline" style="font-size:13px;margin-bottom:16px;">
                  <span class="c-author-monogram" style="width:30px;height:30px;font-size:11px;">RS</span>
                  <span>${f.author}</span>
                  <span style="color:var(--c-muted);">·</span>
                  <span class="c-mono" style="color:var(--c-muted);">${f.version} · ${f.capability}</span>
                </div>
                <div style="display:flex;align-items:center;gap:12px;">
                  <button class="c-btn-solid" style="height:40px;padding:0 18px;font-size:13px;" type="button" data-audit="contrast">阅读详情 →</button>
                  <button class="c-btn-outline" style="height:40px;border-color:var(--c-terra);color:var(--c-terra);" type="button" data-audit="contrast">
                    ${icon('bookmarkFill', 14)}<span>已收藏 · ${f.favCount}</span>
                  </button>
                </div>
              </div>
              <div class="c-cover-art">${editorialArt(220, 236)}</div>
            </article>

            <section style="display:flex;flex-direction:column;">
              <div class="c-sec-head" style="margin-bottom:4px;">
                <h2 class="c-sec-title" style="font-size:19px;">最近更新</h2>
                <span class="c-kicker" style="color:var(--c-muted);">DISPATCH</span>
              </div>
              ${renderDispatchList(3, false)}
            </section>
          </section>

          <!-- Row 2: 8:4 Curated Modules + Author Spotlight -->
          <section class="c-spread-bottom">
            <div>
              <div class="c-sec-head">
                <h2 class="c-sec-title" style="font-size:19px;">推荐模块</h2>
                <span class="c-mono" style="font-size:11px;color:var(--c-muted);">左卡悬停态 · 右卡键盘焦点态（示意）</span>
              </div>
              <div class="c-desk-story-grid">
                ${TIDE_DATA.recommended
                  .map(
                    (m, i) => `
                  <article class="c-story-card ${i === 0 ? 'is-hover' : 'is-focus'}">
                    <div class="c-story-top">
                      <span class="c-kicker" style="color:var(--c-ocean);">${m.category} · ${m.capability}</span>
                      <span class="c-fav-pill ${m.fav ? 'is-fav' : ''}" data-audit="contrast">
                        ${icon(m.fav ? 'bookmarkFill' : 'bookmark', 12)} ${m.fav ? '已收藏' : m.favCount}
                      </span>
                    </div>
                    <h3 class="c-story-title" ${m.isLongTitle ? 'data-audit="long-title"' : ''} data-audit="contrast">${m.title}</h3>
                    <p class="c-story-desc" data-audit="contrast">${m.summary}</p>
                    <div style="margin-top:auto;padding-top:10px;border-top:1px solid var(--c-rule);display:flex;justify-content:space-between;font-size:12px;color:var(--c-muted);">
                      <strong style="color:var(--c-ink);">${m.author}</strong>
                      <span class="c-mono">${m.version} · ${m.updatedAt}</span>
                    </div>
                  </article>`
                  )
                  .join('')}
              </div>
            </div>

            <div>
              <div class="c-sec-head">
                <h2 class="c-sec-title" style="font-size:19px;">作者聚焦</h2>
                <span class="c-kicker" style="color:var(--c-muted);">AUTHORS</span>
              </div>
              <div class="c-author-spotlight">
                ${TIDE_DATA.authors
                  .map(
                    (au) => `
                  <div class="c-author-card">
                    <span class="c-author-monogram">${au.initials}</span>
                    <div style="min-width:0;flex:1;">
                      <div class="c-serif" style="font-size:15px;font-weight:700;color:var(--c-ink);">${au.name}</div>
                      <div style="font-size:12px;color:var(--c-muted);">${au.bio} · ${au.countLabel}</div>
                      <div style="font-size:11px;color:var(--c-ocean);margin-top:2px;">代表作：${au.modules}</div>
                    </div>
                    <button class="${au.followed ? 'c-btn-solid' : 'c-btn-outline'}" style="height:30px;padding:0 11px;font-size:11.5px;" type="button" data-audit="contrast">${au.followed ? '已关注' : '关注'}</button>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  `;
}

function renderDetailTgMobile() {
  const f = TIDE_DATA.featured;
  return `
    <div class="artboard dir-c term-tg-mobile">
      ${tgTopChrome({ leftLabel: '返回', leftBack: true, title: '模块档案', subtitle: 'VOL.01' })}

      <div class="c-dossier-banner">
        <div>
          <div class="c-kicker" data-audit="contrast">今日精选 · ${f.category}</div>
          <h1 class="c-serif" style="margin:4px 0 4px;font-size:30px;line-height:1.1;color:var(--c-ink);" data-audit="contrast">${f.title}</h1>
          <div style="font-size:12px;color:var(--c-muted);">
            <span class="c-mono">${f.version}</span> · ${f.channel} · ${f.updatedAt}
          </div>
        </div>
        <div class="c-cover-art" style="width:78px;height:90px;">${editorialArt(78, 90)}</div>
      </div>

      <main class="c-dossier-body">
        <div class="c-byline-strip">
          <span class="c-author-monogram" style="width:38px;height:38px;font-size:13px;">RS</span>
          <div style="flex:1;min-width:0;">
            <div class="c-serif" style="font-size:14.5px;font-weight:700;color:var(--c-ink);">${f.author}</div>
            <div style="font-size:11.5px;color:var(--c-muted);">官方示例工作室 · ${f.authorMeta}</div>
          </div>
          <button class="c-btn-solid" style="height:44px;padding:0 14px;font-size:12px;" type="button" data-audit="touch">已关注</button>
        </div>

        <section>
          <p class="c-serif" style="margin:0;font-size:15px;line-height:1.68;color:var(--c-ink);" data-audit="contrast">“${f.detailSummary}”</p>
        </section>

        <section class="c-spec-band" aria-label="核心规格">
          <div>
            <div class="c-kicker" style="font-size:9.5px;color:var(--c-muted);">版本</div>
            <div class="c-mono" style="font-size:13px;font-weight:700;margin-top:2px;">${f.version}</div>
          </div>
          <div>
            <div class="c-kicker" style="font-size:9.5px;color:var(--c-muted);">特性</div>
            <div style="font-size:13px;font-weight:700;margin-top:2px;">${f.capability}</div>
          </div>
          <div>
            <div class="c-kicker" style="font-size:9.5px;color:var(--c-muted);">收藏</div>
            <div style="font-size:13px;font-weight:700;color:var(--c-terra);margin-top:2px;">已收藏 ${f.favCount}</div>
          </div>
        </section>

        <section>
          <div class="c-sec-head" style="margin-bottom:8px;">
            <h2 class="c-sec-title">更新说明</h2>
            <span class="c-kicker" style="color:var(--c-muted);">${f.version}</span>
          </div>
          <div class="c-dispatch-list">
            ${f.changelog
              .map(
                (line, idx) => `
              <div class="c-dispatch-row" style="grid-template-columns:22px 1fr;padding:7px 0;">
                <span class="c-dispatch-num" style="font-size:14px;">0${idx + 1}</span>
                <span style="font-size:12.5px;line-height:1.45;color:var(--c-ink);">${line}</span>
              </div>`
              )
              .join('')}
          </div>
        </section>

        <div style="font-size:11px;color:var(--c-muted);padding-top:2px;">
          注：演示条目 · 仅展示界面与交互状态，不触发实际安装或授权。
        </div>
      </main>

      <div class="c-detail-shelf">
        <button class="c-btn-solid" style="flex:1;height:44px;justify-content:center;font-size:13.5px;" type="button" data-audit="touch">
          ${icon('download', 16)}<span>${f.actions.primary}</span>
        </button>
        <button class="c-btn-outline" style="height:44px;" type="button" data-audit="touch">
          ${icon('link', 14)}<span>深链</span>
        </button>
        <button class="c-btn-outline" style="height:44px;width:44px;padding:0;justify-content:center;" type="button" data-audit="touch" aria-label="分享">
          ${icon('share', 15)}
        </button>
      </div>
      ${homeIndicator()}
    </div>
  `;
}

export function renderEditorial({ term, page }) {
  if (page === 'detail') return renderDetailTgMobile();
  if (term === 'web-desktop') return renderDiscoverDesktop();
  return renderDiscoverMobile(term === 'tg-mobile');
}
