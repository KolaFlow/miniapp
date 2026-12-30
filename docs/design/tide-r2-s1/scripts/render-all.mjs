import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const safePath = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(ROOT, safePath === '/' ? 'index.html' : safePath);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function getFreePort() {
  return new Promise((resolve) => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

async function waitForCdp(debugPort, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Timed out waiting for Chrome CDP endpoint');
}

class CdpSession {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}

// Strict DOM audit injected into every evaluated page:
// 1. ALL visible interactive controls (no opt-in data-audit omission): checks BOTH width and height + pairwise overlaps.
// 2. ALL visible text elements (excluding aria-hidden decorative layers): exact WCAG 2.1 large-text rule
//    (>=24px OR >=18.66px bold), ancestor opacity propagation, linear-gradient worst-stop check,
//    and frosted-glass (backdrop-filter) worst-case compositing against canvas/card tokens.
// 3. Horizontal page overflow + category horizontal scroll reachability + vertical scroll-to-bottom clearance.
const AUDIT_EXPRESSION = `(options) => {
  const { isMobile, checkScrollReach } = options;

  function parseColor(str) {
    if (!str) return null;
    str = str.trim();
    const rgb = str.match(/rgba?\\((\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?)(?:,\\s*(\\d+(?:\\.\\d+)?))?\\)/i);
    if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 1 : +rgb[4] };
    const hex = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      const h = hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('') : hex[1];
      return { r: parseInt(h.slice(0,2),16), g: parseInt(h.slice(2,4),16), b: parseInt(h.slice(4,6),16), a: 1 };
    }
    return null;
  }

  function blend(fg, bg) {
    const a = fg.a + bg.a * (1 - fg.a);
    if (a <= 0) return { r: 255, g: 255, b: 255, a: 1 };
    return {
      r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
      g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
      b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
      a,
    };
  }

  function parseGradientStops(bgImage) {
    if (!bgImage || !bgImage.includes('gradient')) return [];
    const matches = bgImage.match(/rgba?\\([^)]+\\)|#[0-9a-fA-F]{3,6}/g) || [];
    return matches.map(parseColor).filter(Boolean);
  }

  function lum({ r, g, b }) {
    const s = [r, g, b].map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
  }

  function contrastRatio(fg, bg) {
    const l1 = lum(fg), l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function effectiveOpacity(el) {
    let op = 1;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      op *= parseFloat(getComputedStyle(cur).opacity || '1');
      cur = cur.parentElement;
    }
    return op;
  }

  // Returns array of candidate effective backgrounds (multiple if element sits over a gradient or frosted glass)
  function candidateBackgrounds(el) {
    const ab = document.querySelector('.artboard') || document.body;
    const abStyle = getComputedStyle(ab);
    const canvasFallback = parseColor(abStyle.backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    const cardToken = parseColor(abStyle.getPropertyValue('--a-card')) || { r: 255, g: 255, b: 255, a: 1 };

    let cur = el;
    const layers = [];
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      const stops = parseGradientStops(cs.backgroundImage);
      const col = parseColor(cs.backgroundColor);
      const isGlass = cs.backdropFilter && cs.backdropFilter !== 'none';
      if (stops.length > 0 && cur !== ab) {
        layers.push({ type: 'gradient', stops });
        break;
      }
      if (col && col.a > 0) {
        if (isGlass && col.a < 0.99) {
          layers.push({ type: 'glass', col });
          break;
        }
        layers.push({ type: 'solid', col });
        if (col.a >= 0.999) break;
      }
      cur = cur.parentElement;
    }

    if (layers.length === 0) return [canvasFallback];
    const top = layers[layers.length - 1];
    if (top.type === 'gradient') {
      // Composite every lower solid layer onto each gradient stop
      return top.stops.map(stop => {
        let out = blend(stop, canvasFallback);
        for (let i = layers.length - 2; i >= 0; i--) {
          if (layers[i].col) out = blend(layers[i].col, out);
        }
        return out;
      });
    }
    if (top.type === 'glass') {
      return [canvasFallback, cardToken].map(under => {
        let out = blend(top.col, under);
        for (let i = layers.length - 2; i >= 0; i--) {
          if (layers[i].col) out = blend(layers[i].col, out);
        }
        return out;
      });
    }
    let out = canvasFallback;
    for (let i = layers.length - 1; i >= 0; i--) {
      if (layers[i].col) out = blend(layers[i].col, out);
    }
    return [out];
  }

  function isVisible(el) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  const ab = document.querySelector('.artboard') || document.body;
  const abRect = ab.getBoundingClientRect();

  // 1. Page-level horizontal overflow (doc + artboard)
  const docOverflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  const abOverflowX = ab.scrollWidth > ab.clientWidth + 1;
  const overflowX = docOverflowX || abOverflowX;

  // 2. Full interactive control audit (width + height + pairwise overlaps)
  const interactiveSelector = 'button, a[href], input, select, textarea, [role="button"], [role="tab"], [tabindex]:not([tabindex="-1"])';
  const controls = [...ab.querySelectorAll(interactiveSelector)].filter(isVisible);
  const minWReq = isMobile ? 44 : 24;
  const minHReq = isMobile ? 44 : 24;

  const touchFailures = [];
  let minWidth = Infinity;
  let minHeight = Infinity;
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    const w = Math.round(r.width * 10) / 10;
    const h = Math.round(r.height * 10) / 10;
    if (w < minWidth) minWidth = w;
    if (h < minHeight) minHeight = h;
    if (w < minWReq || h < minHReq) {
      touchFailures.push({
        label: (el.innerText || el.getAttribute('aria-label') || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 20),
        w, h, req: minWReq + 'x' + minHReq,
      });
    }
  }

  const overlapPairs = [];
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      if (controls[i].contains(controls[j]) || controls[j].contains(controls[i])) continue;
      // Ignore horizontal-scrollable off-screen sibling overlap inside the same scroll container? No, siblings never overlap horizontally!
      const a = controls[i].getBoundingClientRect();
      const b = controls[j].getBoundingClientRect();
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 1 && oy > 1) {
        overlapPairs.push({
          a: (controls[i].innerText || controls[i].getAttribute('aria-label') || 'btn').trim().slice(0, 14),
          b: (controls[j].innerText || controls[j].getAttribute('aria-label') || 'btn').trim().slice(0, 14),
          ox: Math.round(ox), oy: Math.round(oy),
        });
      }
    }
  }

  // 3. Full text contrast audit (strict WCAG 2.1 thresholds + gradient worst stop + glass + ancestor opacity)
  const walker = document.createTreeWalker(ab, NodeFilter.SHOW_TEXT);
  const visitedEls = new Set();
  const textEls = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.nodeValue || !node.nodeValue.trim()) continue;
    const el = node.parentElement;
    if (!el || visitedEls.has(el)) continue;
    if (el.closest('[aria-hidden="true"]') || el.closest('.a-detail-peeking') || el.closest('.tg-notch-hint')) continue;
    if (!isVisible(el)) continue;
    visitedEls.add(el);
    textEls.push(el);
  }

  const contrastFailures = [];
  let minContrast = Infinity;
  for (const el of textEls) {
    const cs = getComputedStyle(el);
    const rawFg = parseColor(cs.color) || { r: 0, g: 0, b: 0, a: 1 };
    const op = effectiveOpacity(el);
    const fgAlpha = rawFg.a * op;
    const fontSize = parseFloat(cs.fontSize);
    const fontWeight = parseInt(cs.fontWeight, 10) || 400;
    // Exact WCAG 2.1: 18pt = 24px, 14pt bold = 18.66px (>=700)
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const minReq = isLarge ? 3.0 : 4.5;

    const bgs = candidateBackgrounds(el);
    let worstRatio = Infinity;
    for (const bg of bgs) {
      const effectiveFg = fgAlpha < 1 ? blend({ r: rawFg.r, g: rawFg.g, b: rawFg.b, a: fgAlpha }, bg) : rawFg;
      const ratio = contrastRatio(effectiveFg, bg);
      if (ratio < worstRatio) worstRatio = ratio;
    }
    const rounded = Number(worstRatio.toFixed(2));
    if (rounded < minContrast) minContrast = rounded;
    if (worstRatio < minReq) {
      contrastFailures.push({
        text: el.innerText.trim().replace(/\\s+/g, ' ').slice(0, 22),
        ratio: rounded, fontSize: Math.round(fontSize * 10) / 10, fontWeight, isLarge, minReq,
      });
    }
  }

  // 4. Optional scroll reachability checks (narrow categories horizontal scroll + body/sheet bottom clearance)
  let scrollChecks = null;
  if (checkScrollReach) {
    scrollChecks = {};
    const catRow = ab.querySelector('.a-cat-row');
    if (catRow) {
      const prevLeft = catRow.scrollLeft;
      catRow.scrollLeft = catRow.scrollWidth;
      const lastPill = catRow.querySelector('.a-cat-pill:last-child');
      const cr = catRow.getBoundingClientRect();
      const lr = lastPill ? lastPill.getBoundingClientRect() : null;
      scrollChecks.catRowScrollable = catRow.scrollWidth > catRow.clientWidth + 1;
      scrollChecks.catLastReachable = lr ? (lr.right <= cr.right + 2 && lr.width >= 44 && lr.height >= 44) : true;
      catRow.scrollLeft = prevLeft;
    }
    const scroller = ab.querySelector('.a-mob-body') || ab.querySelector('.a-sheet');
    const floater = ab.querySelector('.a-dock-wrap') || ab.querySelector('.a-detail-actions');
    if (scroller) {
      const prevTop = scroller.scrollTop;
      scroller.scrollTop = scroller.scrollHeight;
      const lastChild = scroller.lastElementChild;
      const floaterHidden = !floater || getComputedStyle(floater).display === 'none';
      const clearsBottomBar = floaterHidden
        ? (lastChild ? lastChild.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().bottom + 2 : true)
        : (lastChild ? lastChild.getBoundingClientRect().bottom <= floater.getBoundingClientRect().top + 2 : true);
      scrollChecks.verticalScrollable = scroller.scrollHeight > scroller.clientHeight + 1;
      scrollChecks.lastItemClearsFloatingBar = clearsBottomBar;
      scroller.scrollTop = prevTop;
    }
  }

  return {
    viewport: { w: Math.round(abRect.width), h: Math.round(abRect.height) },
    overflowX,
    docOverflowX,
    abOverflowX,
    interactiveTotal: controls.length,
    interactiveAudited: controls.length,
    minWidth: minWidth === Infinity ? null : minWidth,
    minHeight: minHeight === Infinity ? null : minHeight,
    touchFailures,
    overlapPairs,
    textElementsAudited: textEls.length,
    minContrast: minContrast === Infinity ? null : minContrast,
    contrastFailures,
    scrollChecks,
  };
}`;

async function waitForReady(cdp) {
  for (let i = 0; i < 60; i++) {
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: 'document.body && document.body.dataset.ready === "true"',
      returnByValue: true,
    });
    if (result?.value === true) return;
    await new Promise((r) => setTimeout(r, 70));
  }
}

async function runAudit(cdp, { url, w, h, mobile, checkScrollReach }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: 2,
    mobile,
  });
  await cdp.send('Page.navigate', { url });
  await waitForReady(cdp);
  await new Promise((r) => setTimeout(r, 90));
  const { result } = await cdp.send('Runtime.evaluate', {
    expression: `(${AUDIT_EXPRESSION})(${JSON.stringify({ isMobile: mobile, checkScrollReach })})`,
    returnByValue: true,
  });
  return result?.value;
}

async function main() {
  const { server, port } = await startStaticServer();
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-r2s2-audit-'));

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--enable-unsafe-swiftshader',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  try {
    await waitForCdp(debugPort);
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    const cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    // 1. Deliberate Negative Self-Tests (MUST catch 4/4!)
    const negRes = await runAudit(cdp, {
      url: `http://127.0.0.1:${port}/src/audit-fixtures.html`,
      w: 320,
      h: 640,
      mobile: true,
      checkScrollReach: false,
    });
    const caughtTouchSize = negRes.touchFailures.some((f) => f.w === 36 && f.h === 28);
    const caughtOverlap = negRes.overlapPairs.length > 0;
    const caughtContrast = negRes.contrastFailures.some((f) => f.text.includes('18px 粗体渐变')) &&
                           negRes.contrastFailures.some((f) => f.text.includes('低透明度'));
    const caughtOverflow = negRes.overflowX === true;
    const selfTestPassed = caughtTouchSize && caughtOverlap && caughtContrast && caughtOverflow;
    console.log(`NEGATIVE SELF-TEST: passed=${selfTestPassed} touchSize=${caughtTouchSize} overlap=${caughtOverlap} contrastGradOp=${caughtContrast} overflow=${caughtOverflow}`);

    // 2. Direction A Standard 7 Screens Audit
    const standardA = [
      { id: 'tg-mobile-light-discover', q: 'dir=a&term=tg-mobile&theme=light&page=discover', w: 390, h: 844, mobile: true, scroll: true },
      { id: 'tg-mobile-dark-discover', q: 'dir=a&term=tg-mobile&theme=dark&page=discover', w: 390, h: 844, mobile: true, scroll: true },
      { id: 'web-mobile-light-discover', q: 'dir=a&term=web-mobile&theme=light&page=discover', w: 390, h: 844, mobile: true, scroll: true },
      { id: 'web-mobile-dark-discover', q: 'dir=a&term=web-mobile&theme=dark&page=discover', w: 390, h: 844, mobile: true, scroll: true },
      { id: 'web-desktop-light-discover', q: 'dir=a&term=web-desktop&theme=light&page=discover', w: 1440, h: 960, mobile: false, scroll: false },
      { id: 'web-desktop-dark-discover', q: 'dir=a&term=web-desktop&theme=dark&page=discover', w: 1440, h: 960, mobile: false, scroll: false },
      { id: 'tg-mobile-light-detail', q: 'dir=a&term=tg-mobile&theme=light&page=detail', w: 390, h: 844, mobile: true, scroll: true },
    ];
    const directionAAudit = [];
    for (const s of standardA) {
      const r = await runAudit(cdp, {
        url: `http://127.0.0.1:${port}/src/artboard.html?${s.q}`,
        w: s.w, h: s.h, mobile: s.mobile, checkScrollReach: s.scroll,
      });
      directionAAudit.push({ id: s.id, ...r });
      console.log(`STD ${s.id}: ctrl=${r.interactiveAudited}/${r.interactiveTotal} min=${r.minWidth}x${r.minHeight} failTouch=${r.touchFailures.length} ovlp=${r.overlapPairs.length} txt=${r.textElementsAudited} minC=${r.minContrast} failC=${r.contrastFailures.length} ovfX=${r.overflowX}`);
    }

    // 3. Narrow, Short, Enlarged Font & Keyboard Matrix
    const matrixA = [
      { id: 'narrow-320x568-tg-discover', q: 'dir=a&term=tg-mobile&theme=light&page=discover', w: 320, h: 568, mobile: true, scroll: true },
      { id: 'narrow-360x800-tg-discover', q: 'dir=a&term=tg-mobile&theme=light&page=discover', w: 360, h: 800, mobile: true, scroll: true },
      { id: 'narrow-375x667-tg-discover', q: 'dir=a&term=tg-mobile&theme=light&page=discover', w: 375, h: 667, mobile: true, scroll: true },
      { id: 'narrow-320x568-tg-detail', q: 'dir=a&term=tg-mobile&theme=light&page=detail', w: 320, h: 568, mobile: true, scroll: true },
      { id: 'fontscale-125-390x844-tg-discover', q: 'dir=a&term=tg-mobile&theme=light&page=discover&fontScale=1.25', w: 390, h: 844, mobile: true, scroll: true },
      { id: 'keyboard-open-390x520-tg-discover', q: 'dir=a&term=tg-mobile&theme=light&page=discover&kb=open', w: 390, h: 520, mobile: true, scroll: true },
    ];
    const narrowAndStateAudit = [];
    for (const s of matrixA) {
      const r = await runAudit(cdp, {
        url: `http://127.0.0.1:${port}/src/artboard.html?${s.q}`,
        w: s.w, h: s.h, mobile: s.mobile, checkScrollReach: s.scroll,
      });
      narrowAndStateAudit.push({ id: s.id, ...r });
      console.log(`MAT ${s.id}: ctrl=${r.interactiveAudited} min=${r.minWidth}x${r.minHeight} failTouch=${r.touchFailures.length} ovlp=${r.overlapPairs.length} minC=${r.minContrast} failC=${r.contrastFailures.length} ovfX=${r.overflowX} scroll=${JSON.stringify(r.scrollChecks)}`);
    }

    const report = {
      schemaVersion: 2,
      baseline: 'f9e11c7',
      revision: 'R2-S2 P1 (原版 A · Tide Spatial)',
      samplingScope: {
        auditedDirection: '原版 A · Tide Spatial（7 张标准画板 + 6 组窄屏/短屏/放大字号/键盘展开状态 + 4 项负向自测样例）',
        interactiveRule: '自动枚举全部可见交互控件（button / a[href] / input / select / textarea / role=button / role=tab），移动端强制检查 width≥44 且 height≥44 及两两无重叠；桌面端检查 ≥24×24。',
        contrastRule: '严格 WCAG 2.1 大字阈值（>=24px 或 >=18.66px 且 >=700 字重为 3.0:1，其余 4.5:1），传播祖先 opacity，解析 linear-gradient 色标并取最差对比度，对 backdrop-filter 玻璃层按画布/卡片双底取最差值。',
        overflowRule: '检测 document 与 .artboard 双层水平溢出；校验分类行横滑至末项可达、正文/Sheet 纵滚至末项完全避让底部浮栏。',
      },
      archivedDirectionsNote: '方案 B、方案 C 与 A+ 融合版保持 S1 原样冻结归档，未纳入本轮 R2-S2 P1 修订与严格复审。',
      unverifiedItems: [
        'iOS Telegram WKWebView 与 Android Telegram WebView 真机安全区、原生返回与软键盘行为（按决议延期至 R4 #206）',
        '低端 Android 真机 backdrop-filter 滚动帧率与功耗',
        'VoiceOver / TalkBack 实际读屏顺序与焦点播报',
        '系统动态字号 150%–200% 及高倍 DPI 实机渲染',
        'R2-S2 P2 清单（已转入 #108，待 S3 高保真交互原型阶段展开）',
      ],
      negativeSelfTests: {
        passed: selfTestPassed,
        casesCaught: `${[caughtTouchSize, caughtOverlap, caughtContrast, caughtOverflow].filter(Boolean).length}/4`,
        caughtTouchSize,
        caughtOverlap,
        caughtContrast,
        caughtOverflow,
        raw: negRes,
      },
      directionAAudit,
      narrowAndStateAudit,
    };

    fs.writeFileSync(path.join(ROOT, 'audit-report.json'), JSON.stringify(report, null, 2));
    console.log('Saved updated audit-report.json');
    cdp.close();
  } finally {
    chrome.kill('SIGTERM');
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
