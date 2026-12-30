import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RENDERS = path.join(ROOT, 'renders');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

fs.mkdirSync(RENDERS, { recursive: true });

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
      let filePath = path.join(ROOT, safePath === '/' ? 'index.html' : safePath);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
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
      if (res.ok) return await res.json();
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

const DIRS = [
  { key: 'a', slug: 'a-spatial' },
  { key: 'b', slug: 'b-minimal' },
  { key: 'c', slug: 'c-editorial' },
];

const ARTBOARDS = [];
for (const d of DIRS) {
  for (const theme of ['light', 'dark']) {
    ARTBOARDS.push({ dir: d.key, slug: d.slug, term: 'tg-mobile', theme, page: 'discover', w: 390, h: 844 });
    ARTBOARDS.push({ dir: d.key, slug: d.slug, term: 'web-mobile', theme, page: 'discover', w: 390, h: 844 });
    ARTBOARDS.push({ dir: d.key, slug: d.slug, term: 'web-desktop', theme, page: 'discover', w: 1440, h: 960 });
  }
  ARTBOARDS.push({ dir: d.key, slug: d.slug, term: 'tg-mobile', theme: 'light', page: 'detail', w: 390, h: 844 });
}

const AUDIT_SCRIPT = `(() => {
  function parseRgba(str) {
    if (!str) return null;
    const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m) return null;
    return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  }
  function blend(fg, bg) {
    const a = fg.a + bg.a * (1 - fg.a);
    if (a === 0) return { r: 255, g: 255, b: 255, a: 1 };
    return {
      r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
      g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
      b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
      a,
    };
  }
  function effectiveBg(el) {
    const stack = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      const col = parseRgba(cs.backgroundColor);
      if (col && col.a > 0) stack.push(col);
      if (col && col.a >= 0.999) break;
      cur = cur.parentElement;
    }
    let out = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out);
    return out;
  }
  function lum({ r, g, b }) {
    const s = [r, g, b].map(v => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
  }
  function ratio(fg, bg) {
    const l1 = lum(fg), l2 = lum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  const ab = document.querySelector('.artboard');
  const abRect = ab.getBoundingClientRect();
  const overflowX = ab.scrollWidth > ab.clientWidth + 1;

  // Long title collision check
  const longTitle = document.querySelector('[data-audit="long-title"]');
  let longTitleOk = true;
  let longTitleInfo = null;
  if (longTitle) {
    const lr = longTitle.getBoundingClientRect();
    const outRight = lr.right > abRect.right + 1;
    let collidesFav = false;
    const card = longTitle.closest('article');
    if (card) {
      const sib = card.querySelector('.a-fav-btn, .b-fav-inline, .c-fav-pill');
      if (sib) {
        const sr = sib.getBoundingClientRect();
        const overlapX = lr.left < sr.right - 1 && lr.right > sr.left + 1;
        const overlapY = lr.top < sr.bottom - 1 && lr.bottom > sr.top + 1;
        collidesFav = overlapX && overlapY;
      }
    }
    longTitleOk = !outRight && !collidesFav;
    longTitleInfo = { width: Math.round(lr.width), height: Math.round(lr.height), outRight, collidesFav };
  }

  // Touch target check
  const touchItems = [...document.querySelectorAll('[data-audit="touch"]')].map(el => {
    const r = el.getBoundingClientRect();
    return {
      text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 14),
      w: Math.round(r.width),
      h: Math.round(r.height),
      ok44: r.height >= 44 && r.width >= 38,
    };
  });

  // Contrast checks
  const contrastItems = [...document.querySelectorAll('[data-audit="contrast"]')].map(el => {
    const cs = getComputedStyle(el);
    const fg = parseRgba(cs.color) || { r: 0, g: 0, b: 0, a: 1 };
    const bg = effectiveBg(el);
    const r = ratio(fg, bg);
    const fontSize = parseFloat(cs.fontSize);
    const isLarge = fontSize >= 18 || (fontSize >= 14 && parseInt(cs.fontWeight, 10) >= 700);
    const minReq = isLarge ? 3.0 : 4.5;
    return {
      text: (el.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 18),
      ratio: Number(r.toFixed(2)),
      fontSize: Math.round(fontSize),
      minReq,
      pass: r >= minReq,
    };
  });

  const safeTop = document.querySelector('[data-audit="safe-top"]');
  const safeBottom = document.querySelector('[data-audit="safe-bottom"]');

  return {
    width: Math.round(abRect.width),
    height: Math.round(abRect.height),
    overflowX,
    longTitleOk,
    longTitleInfo,
    safeTopHeight: safeTop ? Math.round(safeTop.getBoundingClientRect().height) : null,
    safeBottomHeight: safeBottom ? Math.round(safeBottom.getBoundingClientRect().height) : null,
    touchMinHeight: touchItems.length ? Math.min(...touchItems.map(t => t.h)) : null,
    touchBelow44: touchItems.filter(t => t.h < 44),
    contrastMin: contrastItems.length ? Math.min(...contrastItems.map(c => c.ratio)) : null,
    contrastFailures: contrastItems.filter(c => !c.pass),
  };
})()`;

async function waitForReady(cdp) {
  for (let i = 0; i < 60; i++) {
    const { result } = await cdp.send('Runtime.evaluate', {
      expression: 'document.body && document.body.dataset.ready === "true"',
      returnByValue: true,
    });
    if (result?.value === true) return;
    await new Promise((r) => setTimeout(r, 80));
  }
}

async function waitForImages(cdp) {
  await cdp.send('Runtime.evaluate', {
    expression: `Promise.all([...document.images].map(img => img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })))`,
    awaitPromise: true,
  });
}

async function main() {
  const { server, port } = await startStaticServer();
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tide-r2-s1-cdp-'));

  // Intentionally DO NOT pass --disable-gpu so backdrop-filter renders faithfully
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
    const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    const targets = await listRes.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    const cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const report = [];

    for (const ab of ARTBOARDS) {
      const filename = `${ab.slug}-${ab.term}-${ab.theme}-${ab.page}.png`;
      const url = `http://127.0.0.1:${port}/src/artboard.html?dir=${ab.dir}&term=${ab.term}&theme=${ab.theme}&page=${ab.page}`;

      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: ab.w,
        height: ab.h,
        deviceScaleFactor: 2,
        mobile: ab.term !== 'web-desktop',
      });

      await cdp.send('Page.navigate', { url });
      await waitForReady(cdp);
      await new Promise((r) => setTimeout(r, 120));

      const auditRes = await cdp.send('Runtime.evaluate', {
        expression: AUDIT_SCRIPT,
        returnByValue: true,
      });

      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });

      fs.writeFileSync(path.join(RENDERS, filename), Buffer.from(shot.data, 'base64'));
      report.push({ file: filename, ...ab, audit: auditRes.result?.value });
      console.log(`Rendered ${filename} (${ab.w}x${ab.h}@2x) overflow=${auditRes.result?.value?.overflowX} minContrast=${auditRes.result?.value?.contrastMin} fail=${auditRes.result?.value?.contrastFailures?.length}`);
    }

    fs.writeFileSync(path.join(ROOT, 'audit-report.json'), JSON.stringify(report, null, 2));

    // Render Overview boards using dynamic document scrollHeight so nothing is ever cropped
    const overviews = [
      { board: 'primary', file: 'overview-abc-comparison.png', w: 1680, h: 1960 },
      { board: 'secondary', file: 'overview-abc-dark-and-web.png', w: 1680, h: 2560 },
    ];
    for (const ov of overviews) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: ov.w,
        height: ov.h,
        deviceScaleFactor: 1.5,
        mobile: false,
      });
      await cdp.send('Page.navigate', {
        url: `http://127.0.0.1:${port}/src/overview.html?board=${ov.board}`,
      });
      await waitForReady(cdp);
      await waitForImages(cdp);
      await new Promise((r) => setTimeout(r, 180));
      const { result: hRes } = await cdp.send('Runtime.evaluate', {
        expression: 'Math.ceil(document.documentElement.scrollHeight)',
        returnByValue: true,
      });
      const exactH = Math.max(ov.h, hRes?.value || ov.h);
      if (exactH !== ov.h) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: ov.w,
          height: exactH,
          deviceScaleFactor: 1.5,
          mobile: false,
        });
        await new Promise((r) => setTimeout(r, 80));
      }
      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      });
      fs.writeFileSync(path.join(RENDERS, ov.file), Buffer.from(shot.data, 'base64'));
      console.log(`Rendered overview ${ov.file} (${ov.w}x${exactH}@1.5x)`);
    }

    cdp.close();
  } finally {
    chrome.kill('SIGTERM');
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
