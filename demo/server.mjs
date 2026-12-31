#!/usr/bin/env node
// KolaFlow_MiniApp 本地演示服务器（仅合成样例数据，不访问真实外网）。
//
// 用法：node demo/server.mjs [--port 8787]
// 演示模式：/?demo=member | /?demo=nonmember | /?demo=expired | /?demo=error
// 模式写入 cookie 后重定向；默认 member。演示页会禁用外部库的源站实时兜底。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(here, '..');

const MODES = new Set(['member', 'nonmember', 'expired', 'error']);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

const EXTERNAL_RAW_RE = /^https:\/\/son\.zhiaon\.top\/m\/([A-Za-z0-9._~-]+)\.sgmodule$/;

const DEMO_CONFIG = [
  '#!name=演示社区模块',
  '#!desc=合成外部配置，仅用于本地演示，不访问真实网络。',
  '#!author=DemoAuthor',
  '[Rule]',
  'DOMAIN,ads.demo.invalid,REJECT',
  '[MITM]',
  'hostname = api.demo.invalid',
  '',
].join('\n');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

function sendJson(res, status, value, extraHeaders = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function loadCatalog(root) {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'miniapp', 'module-catalog.json'), 'utf8'));
  const byName = new Map();
  const bySlug = new Map();
  for (const mod of catalog.modules || []) {
    byName.set(mod.name, mod);
    bySlug.set(mod.slug, mod);
  }
  return { catalog, byName, bySlug };
}

function readModuleSource(root, name) {
  try {
    return fs.readFileSync(path.join(root, 'modules', `${name}.sgmodule`), 'utf8');
  } catch (_) {
    return '';
  }
}

function moduleStats(source) {
  let ruleCount = 0;
  let inRule = false;
  const sections = [];
  for (const rawLine of source.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('[') && line.endsWith(']')) {
      inRule = line === '[Rule]';
      if (!sections.includes(line.slice(1, -1)) && line.slice(1, -1)) sections.push(line.slice(1, -1));
      continue;
    }
    if (inRule && line && !line.startsWith('#') && !line.startsWith(';')) ruleCount += 1;
  }
  return { ruleCount, sections };
}

function identityFor(mode) {
  const member = mode === 'member';
  return {
    uid: member ? '10001' : '10002',
    name: member ? '示例会员' : '示例访客',
    username: member ? 'demo_member' : 'demo_guest',
    photo: '',
    role: 'user',
    whitelisted: member,
    member: member
      ? { group: true, channel: true, bot: true }
      : { group: false, channel: false, bot: false },
  };
}

function demoConfigFor(root, mod) {
  const source = readModuleSource(root, mod.name);
  if (!source.trim()) {
    return `#!name=${mod.name}\n#!desc=合成示例配置，仅用于本地演示。\n[Rule]\nDOMAIN,demo.invalid,REJECT\n`;
  }
  return source.replace(/\r\n/g, '\n');
}

export function createDemoServer({ root = DEFAULT_ROOT } = {}) {
  const miniappDir = path.resolve(root, 'miniapp');
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      // 模式切换：?demo=<mode> 写入 cookie 后 302 回到同一页面。
      const requestedMode = url.searchParams.get('demo');
      if (requestedMode && MODES.has(requestedMode)) {
        url.searchParams.delete('demo');
        const target = url.pathname + (url.search ? url.search : '');
        res.writeHead(302, {
          Location: target,
          'Set-Cookie': `kf_demo_mode=${requestedMode}; Path=/; SameSite=Lax`,
          'Cache-Control': 'no-store',
        });
        res.end();
        return;
      }
      const cookies = parseCookies(req.headers.cookie);
      const mode = MODES.has(cookies.kf_demo_mode) ? cookies.kf_demo_mode : 'member';
      const method = req.method || 'GET';
      const head = method === 'HEAD';

      // ---- 模拟 API ----
      if (pathname === '/auth' && method === 'POST') {
        if (mode === 'expired') { sendJson(res, 401, { error: 'session_expired' }); return; }
        if (mode === 'error') { sendJson(res, 500, { error: 'demo_error' }); return; }
        let parsed;
        try { parsed = JSON.parse(await readBody(req)); } catch (_) { sendJson(res, 400, { error: 'invalid_json' }); return; }
        if (!parsed || typeof parsed.initData !== 'string' || !parsed.initData.trim()) {
          sendJson(res, 400, { error: 'invalid_init_data' });
          return;
        }
        sendJson(res, 200, { ok: true, uid: identityFor(mode).uid });
        return;
      }

      const apiPrefixes = ['/catalog/', '/me', '/detail/', '/install/', '/ext-config', '/ext-copy', '/share-message/', '/share-surge', '/content/'];
      const isApi = apiPrefixes.some((p) => pathname === p || pathname.startsWith(p));
      if (isApi) {
        if (method !== 'GET' && method !== 'HEAD') { sendJson(res, 405, { error: 'method_not_allowed' }); return; }
        if (mode === 'expired') { sendJson(res, 401, { error: 'session_expired' }); return; }
        if (mode === 'error') { sendJson(res, 500, { error: 'demo_error' }); return; }
      }

      if (pathname === '/me' && (method === 'GET' || method === 'HEAD')) {
        sendJson(res, 200, identityFor(mode));
        return;
      }

      const { catalog, byName, bySlug } = loadCatalog(root);

      if (pathname.startsWith('/detail/') && (method === 'GET' || method === 'HEAD')) {
        const name = decodeURIComponent(pathname.slice('/detail/'.length));
        const mod = byName.get(name);
        if (!mod) { sendJson(res, 404, { error: 'not_found' }); return; }
        const purpose = url.searchParams.get('purpose') || 'view';
        const source = readModuleSource(root, mod.name);
        const body = {
          name: mod.name,
          category: mod.category,
          desc: mod.desc,
          overview: mod.desc,
          history: [{
            version: mod.version,
            date: mod.updated || '2026-12-01',
            items: ['合成示例：仅用于本地演示。'],
          }],
          features: ['合成样例数据，不访问真实网络。'],
          stats: moduleStats(source),
        };
        if (purpose === 'link') {
          if (mode !== 'member') { sendJson(res, 403, { error: 'membership_required' }); return; }
          body.shareURL = `/content/${encodeURIComponent(mod.slug)}?demo=1`;
          sendJson(res, 200, body);
          return;
        }
        if (purpose === 'view' && mode === 'member') {
          body.config = demoConfigFor(root, mod);
        }
        sendJson(res, 200, body);
        return;
      }

      if (pathname.startsWith('/install/') && (method === 'GET' || method === 'HEAD')) {
        const name = decodeURIComponent(pathname.slice('/install/'.length));
        const mod = byName.get(name);
        if (!mod) { sendJson(res, 404, { error: 'not_found' }); return; }
        if (mode !== 'member') { sendJson(res, 403, { error: 'membership_required' }); return; }
        const target = `surge:///install-module?name=${encodeURIComponent(mod.name)}&demo=1`;
        const html = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>安装示例模块</title></head>` +
          `<body><h1>安装示例模块</h1><p>${mod.name} · 合成示例数据</p>` +
          `<p><a id="install-link" href="${target}">在 Surge 中打开</a></p>` +
          `<p>演示环境不会真正启动 Surge。</p></body></html>`;
        sendText(res, 200, html, 'text/html; charset=utf-8');
        return;
      }

      if (pathname.startsWith('/catalog/') || (['/ext-config', '/ext-copy'].includes(pathname) && url.searchParams.has('id'))) {
        const { fields, rows } = JSON.parse(fs.readFileSync(path.join(root, 'miniapp', 'external-modules.json'), 'utf8'));
        const aliases = {};
        const entries = rows.map(row => {
          const item = Object.fromEntries(fields.map((f, i) => [f, row[i]]));
          const slug = EXTERNAL_RAW_RE.exec(item.rawUrl)?.[1];
          if (!slug) return null;
          const id = 'demo:' + slug;
          aliases['zhiaon:' + slug] = id;
          return { ...item, id, sourceId: 'demo', sourceName: 'Demo', reviewStatus: 'approved', status: 'active',
            rawUrl: 'https://raw.githubusercontent.com/example/demo/main/' + slug + '.sgmodule' };
        }).filter(Boolean);
        const keys = Object.keys(entries[0]);
        if (pathname === '/catalog/index') {
          sendJson(res, 200, { schemaVersion: 1, snapshotVersion: 'demo-snapshot-v1', legacyAliases: aliases, shards: [{ sourceId: 'demo', count: entries.length }] });
        } else if (pathname === '/catalog/sources/demo') {
          sendJson(res, 200, { v: 1, sourceId: 'demo', fields: keys, rows: entries.map(item => keys.map(k => item[k])) });
        } else if (pathname === '/catalog/version') {
          const etag = '"demo-snapshot-v1:0"';
          if (req.headers['if-none-match'] === etag) {
            res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
            res.end();
          } else {
            sendJson(res, 200, { schemaVersion: 1, snapshotVersion: 'demo-snapshot-v1', manifestDigest: null, generation: 0 }, { ETag: etag, 'Cache-Control': 'no-cache' });
          }
        } else {
          const item = entries.find(x => x.id === url.searchParams.get('id'));
          if (!item || pathname.startsWith('/catalog/')) sendJson(res, 404, { error: 'not_found' });
          else if (pathname === '/ext-config') sendText(res, 200, DEMO_CONFIG);
          else sendJson(res, 200, { url: item.rawUrl });
        }
        return;
      }

      if ((pathname === '/ext-config' || pathname === '/ext-copy') && (method === 'GET' || method === 'HEAD')) {
        const raw = url.searchParams.get('raw') || '';
        const matched = EXTERNAL_RAW_RE.exec(raw);
        if (!matched) { sendJson(res, 400, { error: 'invalid_raw_url' }); return; }
        if (pathname === '/ext-config') {
          sendText(res, 200, DEMO_CONFIG);
        } else {
          sendJson(res, 200, { url: `https://example.invalid/ext/${matched[1]}.sgmodule` });
        }
        return;
      }

      if (pathname.startsWith('/share-message/') && (method === 'GET' || method === 'HEAD')) {
        const name = decodeURIComponent(pathname.slice('/share-message/'.length));
        const slug = url.searchParams.get('slug') || '';
        const mod = byName.get(name);
        if (!mod || mod.slug !== slug) { sendJson(res, 404, { error: 'not_found' }); return; }
        sendJson(res, 200, {
          id: `demo-share-${mod.slug}`,
          expirationDate: Math.floor(Date.now() / 1000) + 3600,
        });
        return;
      }

      if (pathname === '/share-surge' && (method === 'GET' || method === 'HEAD')) {
        const kind = url.searchParams.get('kind');
        let key = '';
        if (kind === 'stable') {
          const platform = url.searchParams.get('platform') || '';
          const version = url.searchParams.get('version') || '';
          if (!/^[a-z]+$/.test(platform) || !/^\d+(?:\.\d+){1,3}$/.test(version)) {
            sendJson(res, 400, { error: 'invalid_params' });
            return;
          }
          key = `stable-${platform}-${version}`;
        } else if (kind === 'beta') {
          const date = url.searchParams.get('date') || '';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            sendJson(res, 400, { error: 'invalid_params' });
            return;
          }
          key = `beta-${date}`;
        } else {
          sendJson(res, 400, { error: 'invalid_params' });
          return;
        }
        sendJson(res, 200, {
          id: `demo-surge-${key}`,
          expirationDate: Math.floor(Date.now() / 1000) + 3600,
        });
        return;
      }

      if (pathname.startsWith('/content/') && (method === 'GET' || method === 'HEAD')) {
        if (mode !== 'member') { sendJson(res, 403, { error: 'membership_required' }); return; }
        const slug = decodeURIComponent(pathname.slice('/content/'.length));
        const mod = bySlug.get(slug);
        if (!mod) { sendJson(res, 404, { error: 'not_found' }); return; }
        sendText(res, 200, demoConfigFor(root, mod));
        return;
      }

      if (isApi) {
        sendJson(res, 404, { error: 'not_found' });
        return;
      }

      // ---- 静态文件 ----
      if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'Method Not Allowed\n');
        return;
      }
      let relPath;
      try {
        relPath = decodeURIComponent(pathname);
      } catch (_) {
        sendText(res, 400, 'Bad Request\n');
        return;
      }
      if (relPath.endsWith('/')) relPath += 'index.html';
      const filePath = path.resolve(miniappDir, '.' + relPath);
      if (filePath !== miniappDir && !filePath.startsWith(miniappDir + path.sep)) {
        sendText(res, 403, 'Forbidden\n');
        return;
      }
      let data;
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) { sendText(res, 404, 'Not Found\n'); return; }
        data = fs.readFileSync(filePath);
      } catch (_) {
        sendText(res, 404, 'Not Found\n');
        return;
      }
      let contentType = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      if (path.basename(filePath) === 'index.html') {
        const html = data.toString('utf8').replace(
          '<meta charset="UTF-8" />',
          '<meta charset="UTF-8" />\n  <script>window.__KOLAFLOW_REMOTE_FALLBACK__ = false;window.__KOLAFLOW_LOCAL_DEMO__ = true;</script>',
        );
        data = Buffer.from(html, 'utf8');
        contentType = 'text/html; charset=utf-8';
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': data.length,
        'Cache-Control': contentType.startsWith('text/html') ? 'no-store' : 'no-cache',
      });
      res.end(head ? undefined : data);
    } catch (err) {
      if (!res.headersSent) sendJson(res, 500, { error: 'demo_server_error' });
      else res.end();
    }
  });
  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const portArgIdx = process.argv.indexOf('--port');
  const port = Number(portArgIdx >= 0 ? process.argv[portArgIdx + 1] : (process.env.PORT || 8787));
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('端口不合法');
    process.exit(1);
  }
  const server = createDemoServer();
  server.listen(port, '127.0.0.1', () => {
    const addr = server.address();
    console.log(`KolaFlow Mini App 演示已启动：http://127.0.0.1:${addr.port}/`);
    console.log('演示模式：/?demo=member  /?demo=nonmember  /?demo=expired  /?demo=error');
  });
}
