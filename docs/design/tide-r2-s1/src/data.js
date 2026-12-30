// Unified synthetic data & Tabler-style inline SVG icon set for Tide Next R2-S1.
// Strictly synthetic demo data — zero real user info, credentials, or private configs.

export const TIDE_DATA = {
  brand: {
    name: 'Tide',
    cnName: '潮汐',
    fullName: 'Tide · 潮汐',
    suite: 'KolaFlow',
    demoLabel: '演示数据',
    demoNotice: '演示目录 · 合成内容',
    guestNotice: '访客浏览 · 演示目录',
    vol: 'VOL.01 · 演示刊',
  },

  nav: [
    { id: 'discover', label: '发现', icon: 'home', active: true },
    { id: 'modules', label: '模块', icon: 'grid', active: false },
    { id: 'updates', label: '更新', icon: 'activity', active: false, badge: 2 },
    { id: 'me', label: '我的', icon: 'user', active: false },
  ],

  search: {
    placeholder: '搜索模块、作者或用途…',
    shortPlaceholder: '搜索模块或作者…',
    shortcut: '⌘K',
  },

  channels: [
    { id: 'stable', label: '稳定通道', short: '稳定', active: true },
    { id: 'beta', label: 'Beta', short: 'Beta', active: false },
  ],

  categories: [
    { id: 'all', label: '全部', count: 3, active: true },
    { id: 'network', label: '网络工具', count: 1, active: false },
    { id: 'cleanup', label: '规则净化', count: 1, active: false },
    { id: 'monitor', label: '面板监控', count: 1, active: false },
    { id: 'script', label: '脚本增强', count: 0, active: false },
  ],

  featured: {
    id: 'morning-light',
    title: '晨光',
    author: 'R1 Studio',
    authorMeta: '2 个模块',
    authorFollowed: true,
    version: 'v1.0.0',
    channel: '稳定通道',
    category: '网络工具',
    capability: '免 MITM',
    summary: '汇总今日网络状态与常用工具，将节点延迟、分流命中与规则自检收拢为清晰晨间概览。',
    shortSummary: '汇总今日网络状态与常用工具',
    detailSummary:
      '汇总今日网络状态与常用工具，将节点延迟、分流命中与规则自检收拢为清晰晨间概览，适合日常快速巡检。',
    fav: true,
    favCount: 128,
    updatedAt: '今天 09:40',
    updateNote: '首次发布演示版：新增晨间状态总览与常用工具入口',
    capabilities: ['网络工具', '免 MITM', '支持深浅色', '无需真实账户'],
    changelog: [
      '新增晨间网络状态总览卡片与延迟阈值提示',
      '内置常用诊断与规则自检快捷入口',
      '适配深浅主题与窄屏单手触控（演示内容）',
    ],
    actions: {
      primary: '查看导入说明',
      copy: '复制深链',
      share: '分享',
    },
    accentIcon: 'sun',
  },

  recommended: [
    {
      id: 'sea-breeze',
      title: '海风',
      isLongTitle: false,
      author: 'R1 Studio',
      version: 'v1.0.0',
      category: '规则净化',
      capability: '免 MITM',
      fav: false,
      favCount: 94,
      updatedAt: '昨天 21:15',
      summary: '轻量分流规则与请求头清理，减少日常浏览干扰并保持极低内存占用。',
      shortSummary: '轻量分流规则与请求头清理',
      updateNote: '优化分流匹配顺序并降低弱网重连耗时',
      accentIcon: 'wind',
      tone: 'teal',
    },
    {
      id: 'night-voyage',
      title: '夜航 — 全链路多节点延迟诊断与夜间低功耗分流监测套件',
      isLongTitle: true,
      author: 'R1 Lab',
      version: 'v1.0.0',
      category: '面板监控',
      capability: '含脚本',
      fav: true,
      favCount: 206,
      updatedAt: '12-28',
      summary: '面向夜间稳定运行的节点健康巡检与弱网回退诊断，支持延迟趋势对比。',
      shortSummary: '节点健康巡检与弱网回退诊断',
      updateNote: '新增夜间低功耗巡检与延迟基线记录',
      accentIcon: 'compass',
      tone: 'indigo',
    },
  ],

  recentUpdates: [
    {
      index: '01',
      id: 'morning-light',
      title: '晨光',
      isLongTitle: false,
      version: 'v1.0.0',
      author: 'R1 Studio',
      time: '今天 09:40',
      note: '首次发布演示版：新增晨间状态总览与常用工具入口',
      fav: true,
      kind: '首发',
    },
    {
      index: '02',
      id: 'sea-breeze',
      title: '海风',
      isLongTitle: false,
      version: 'v1.0.0',
      author: 'R1 Studio',
      time: '昨天 21:15',
      note: '优化分流匹配顺序并降低弱网重连耗时',
      fav: false,
      kind: '优化',
    },
    {
      index: '03',
      id: 'night-voyage',
      title: '夜航 — 全链路多节点延迟诊断与夜间低功耗分流监测套件',
      isLongTitle: true,
      version: 'v1.0.0',
      author: 'R1 Lab',
      time: '12-28',
      note: '新增夜间低功耗巡检与延迟基线记录',
      fav: true,
      kind: '新增',
    },
  ],

  authors: [
    {
      id: 'r1-studio',
      name: 'R1 Studio',
      initials: 'RS',
      bio: '官方示例工作室',
      countLabel: '2 个模块',
      followed: true,
      modules: '晨光 · 海风',
    },
    {
      id: 'r1-lab',
      name: 'R1 Lab',
      initials: 'RL',
      bio: '网络诊断实验室',
      countLabel: '1 个模块',
      followed: false,
      modules: '夜航',
    },
  ],
};

// Tabler-style inline SVG icons (stroke-width 1.8, round caps/joins) matching miniapp/miniapp/tabler-icons.svg
const ICON_PATHS = {
  home: '<path d="M5 12l-2 0l9 -9l9 9l-2 0"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7"/><path d="M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
  activity: '<path d="M3 12h4l3 8l4 -16l3 8h4"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="M21 21l-6 -6"/>',
  bookmark: '<path d="M18 7v14l-6 -4l-6 4v-14a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4z"/>',
  bookmarkFill:
    '<path d="M14 2a5 5 0 0 1 5 5v14a1 1 0 0 1 -1.555 .832l-5.445 -3.63l-5.444 3.63a1 1 0 0 1 -1.55 -.72l-.006 -.112v-14a5 5 0 0 1 5 -5h4z" fill="currentColor" stroke="none"/>',
  share:
    '<path d="M13 4v4c-6.575 1.028 -9.02 6.788 -10 12c-.037 .206 5.384 -5.962 10 -6v4l8 -7l-8 -7z"/>',
  link: '<path d="M9 15l6 -6"/><path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464"/><path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463"/>',
  chevronLeft: '<path d="M15 6l-6 6l6 6"/>',
  chevronRight: '<path d="M9 6l6 6l-6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7"/>',
  wind: '<path d="M5 8h8.5a2.5 2.5 0 1 0 -2.34 -3.24"/><path d="M3 12h15.5a2.5 2.5 0 1 1 -2.34 3.24"/><path d="M4 16h5.5a2.5 2.5 0 1 1 -2.34 3.24"/>',
  compass:
    '<circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  check: '<path d="M5 12l5 5l10 -10"/>',
  circleCheck:
    '<circle cx="12" cy="12" r="9"/><path d="M9 12l2 2l4 -4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  sparkles:
    '<path d="M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z"/>',
  dots: '<circle cx="5" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.25" fill="currentColor" stroke="none"/>',
  x: '<path d="M18 6l-12 12"/><path d="M6 6l12 12"/>',
  arrowUpRight: '<path d="M17 7l-10 10"/><path d="M8 7l9 0l0 9"/>',
  arrowRight: '<path d="M5 12l14 0"/><path d="M13 18l6 -6"/><path d="M13 6l6 6"/>',
  download:
    '<path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2"/><path d="M7 11l5 5l5 -5"/><path d="M12 4l0 12"/>',
  shield:
    '<path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3"/>',
  sliders:
    '<circle cx="14" cy="6" r="2"/><path d="M4 6h8"/><path d="M16 6h4"/><circle cx="8" cy="12" r="2"/><path d="M4 12h2"/><path d="M10 12h10"/><circle cx="17" cy="18" r="2"/><path d="M4 18h11"/><path d="M19 18h1"/>',
  code: '<path d="M7 8l-4 4l4 4"/><path d="M17 8l4 4l-4 4"/><path d="M14 4l-4 16"/>',
  login:
    '<path d="M15 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2"/><path d="M21 12h-13l3 -3"/><path d="M11 15l-3 -3"/>',
};

export function icon(name, size = 18, cls = '') {
  const body = ICON_PATHS[name] || ICON_PATHS.sparkles;
  return `<svg class="ti ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function tideLogo(size = 28, variant = 'spatial') {
  if (variant === 'editorial') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="6" fill="currentColor" opacity="0.1"/>
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="6" stroke="currentColor" stroke-width="1.2" opacity="0.35"/>
      <path d="M6 19.5c3.5-4 6.5-4 10 0s6.5 4 10 0" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>
      <path d="M8.5 13.5c2.5-2.6 5-2.6 7.5 0s5 2.6 7.5 0" stroke="#C2512A" stroke-width="2" stroke-linecap="round"/>
      <circle cx="22.5" cy="9" r="2.2" fill="#C2512A"/>
    </svg>`;
  }
  if (variant === 'minimal') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="currentColor"/>
      <path d="M7.5 18.5c2.8-3.4 5.7-3.4 8.5 0s5.7 3.4 8.5 0" stroke="var(--bm-logo-fg, #fff)" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M10.5 12.2h11" stroke="var(--bm-logo-fg, #fff)" stroke-width="2.4" stroke-linecap="round" opacity="0.88"/>
    </svg>`;
  }
  // Spatial wave mark echoing KolaFlow brand palette (deep sea teal + mint wave + coral sun)
  return `<svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <rect width="36" height="36" rx="10" fill="#07363C"/>
    <path d="M9.5 10.5v15M9.5 19l9.5-8.5" stroke="#FCEEE0" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12.5 23.8c3.2-4 6.2-4.6 8.6-1.4 2.1 2.8 4.2 3.1 6.2.8" stroke="#63E2C6" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="26.2" cy="11.2" r="3" fill="#FF8C42"/>
  </svg>`;
}

export function tgTopChrome({ leftLabel = '关闭', leftBack = false, title = 'Tide', subtitle = '' } = {}) {
  return `
    <div class="tg-chrome" data-audit="safe-top">
      <div class="tg-status-row">
        <span class="tg-time">09:41</span>
        <span class="tg-notch-hint">TG 容器安全区 · 36px</span>
        <span class="tg-signals">
          <svg width="16" height="10" viewBox="0 0 16 10" fill="currentColor" aria-hidden="true">
            <rect x="0" y="6" width="2.6" height="4" rx="0.8"/><rect x="4" y="4" width="2.6" height="6" rx="0.8"/><rect x="8" y="2" width="2.6" height="8" rx="0.8"/><rect x="12" y="0" width="2.6" height="10" rx="0.8"/>
          </svg>
          <svg width="22" height="10" viewBox="0 0 22 10" fill="none" aria-hidden="true">
            <rect x="0.6" y="0.6" width="18" height="8.8" rx="2.4" stroke="currentColor" stroke-width="1.2"/>
            <rect x="2.2" y="2.2" width="14.2" height="5.6" rx="1.2" fill="currentColor"/>
            <path d="M20 3.2v3.6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </span>
      </div>
      <div class="tg-header-row">
        <button class="tg-left-btn" type="button" data-audit="touch">
          ${leftBack ? icon('chevronLeft', 18) : ''}
          <span>${leftLabel}</span>
        </button>
        <div class="tg-title-wrap">
          <span class="tg-title">${title}</span>
          ${subtitle ? `<span class="tg-subtitle">${subtitle}</span>` : ''}
        </div>
        <div class="tg-capsule" aria-label="Telegram 原生菜单与关闭">
          <span class="tg-cap-btn">${icon('dots', 16)}</span>
          <span class="tg-cap-sep"></span>
          <span class="tg-cap-btn">${icon('x', 15)}</span>
        </div>
      </div>
    </div>
  `;
}

export function homeIndicator() {
  return `<div class="home-indicator-zone" data-audit="safe-bottom"><span class="home-indicator"></span></div>`;
}
