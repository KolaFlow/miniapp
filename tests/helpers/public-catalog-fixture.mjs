// B2 公开目录测试辅助：真实 B1 快照 fixture 与合成 B1 快照的 manifest 固定路由模拟。
// 仅生成内存/本地 fixture 字节，绝不修改 /tmp 或仓库内的源快照，也不访问外网。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const B1_FIXTURE_DIR = path.resolve(here, '../fixtures/public-catalog-b1');
export const PUBLIC_DIST_URL = 'https://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/';
export const PUBLIC_ORIGIN = 'https://raw.githubusercontent.com';
export const PUBLIC_PATH_PREFIX = '/KolaFlow/catalog/';

export const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const toBytes = (value) => Buffer.isBuffer(value)
  ? Buffer.from(value)
  : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));

const CORE_META_NAMES = ['status.json', 'changelog.json', 'authors.json', 'module-notes.json'];
const OPTIONAL_META_NAMES = ['dead-links.json', 'aliases.json', 'provenance.json', 'module-icons.json'];
export const META_BUNDLE_FILES = [...CORE_META_NAMES, ...OPTIONAL_META_NAMES];

// 读取只读真实 B1 快照副本（tests/fixtures/public-catalog-b1），键为裸文件名。
export function loadB1FixtureFiles() {
  const map = new Map();
  for (const name of fs.readdirSync(B1_FIXTURE_DIR).sort()) {
    if (name.endsWith('.json')) map.set(name, fs.readFileSync(path.join(B1_FIXTURE_DIR, name)));
  }
  return map;
}

// 重新计算 manifest 与 public-release.json，使自定义篡改/构造后的文件集合形成合法闭环。
export function pinManifestFiles(files, { snapshotVersion, extraPointer = {} } = {}) {
  const prevManifest = files.has('producer-manifest.json')
    ? JSON.parse(files.get('producer-manifest.json').toString('utf8'))
    : {};
  const fileEntries = { ...(prevManifest.files || {}) };
  for (const [name, content] of [...files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (name === 'public-release.json' || name === 'producer-manifest.json') continue;
    const buf = toBytes(content);
    files.set(name, buf);
    fileEntries[name] = { sha256: sha256Hex(buf), bytes: buf.byteLength };
  }
  const snap = snapshotVersion || prevManifest.snapshotVersion || 'snap-synthetic';
  const manifest = {
    schemaVersion: prevManifest.schemaVersion || 1,
    snapshotVersion: snap,
    ...(prevManifest.semanticDigest ? { semanticDigest: prevManifest.semanticDigest } : {}),
    ...Object.fromEntries(Object.entries(prevManifest).filter(([k]) =>
      !['schemaVersion', 'snapshotVersion', 'semanticDigest', 'files'].includes(k))),
    files: fileEntries,
  };
  // 保留原 manifest 字段顺序风格（files 在其中间也无妨，字节由 sha256 自洽）。
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  files.set('producer-manifest.json', manifestBytes);
  const pointer = {
    schemaVersion: 1,
    snapshotVersion: snap,
    ...(manifest.semanticDigest ? { semanticDigest: manifest.semanticDigest } : {}),
    producerManifestSha256: sha256Hex(manifestBytes),
    producerManifestBytes: manifestBytes.byteLength,
    ...extraPointer,
  };
  files.set('public-release.json', Buffer.from(JSON.stringify(pointer)));
  if (files.has('catalog-index.json')) {
    const idx = JSON.parse(files.get('catalog-index.json').toString('utf8'));
    idx.snapshotVersion = snap;
    files.set('catalog-index.json', Buffer.from(JSON.stringify(idx)));
    // 若 index 的 snapshotVersion 更新导致字节变化，再固定一次。
    if (fileEntries['catalog-index.json'].sha256 !== sha256Hex(files.get('catalog-index.json'))) {
      fileEntries['catalog-index.json'] = {
        sha256: sha256Hex(files.get('catalog-index.json')),
        bytes: files.get('catalog-index.json').byteLength,
      };
      const mb = Buffer.from(JSON.stringify({ ...manifest, files: fileEntries }));
      files.set('producer-manifest.json', mb);
      files.set('public-release.json', Buffer.from(JSON.stringify({
        ...pointer,
        producerManifestSha256: sha256Hex(mb),
        producerManifestBytes: mb.byteLength,
      })));
    }
  }
  return files;
}

// 构造小型合成 B1 快照（用于精确篡改/越界/重定向等边界测试）。
export function buildSyntheticB1Files() {
  const shard1Items = [
    { id: 'src-a:alpha', name: 'Alpha 模块', rawUrl: 'https://raw.githubusercontent.com/example/modules/main/a.sgmodule' },
    { id: 'src-a:old-name', name: '旧名模块（别名行）', rawUrl: 'https://raw.githubusercontent.com/example/modules/main/a.sgmodule' },
  ];
  const shard2Items = [
    { id: 'src-b:beta', name: 'Beta 模块', rawUrl: 'https://raw.githubusercontent.com/example/modules/main/b.sgmodule' },
    { id: 'src-b:held', name: 'Held 模块', rawUrl: 'https://raw.githubusercontent.com/example/modules/main/held.sgmodule' },
  ];
  const makeShard = (sourceId, items, part) => ({
    v: 1,
    sourceId,
    ...(part ? { part } : {}),
    fields: ['id', 'sourceId', 'sourceName', 'name', 'description', 'author', 'categoryId', 'rawUrl', 'version', 'updatedAt', 'status', 'reviewStatus', 'tags'],
    rows: items.map((it) => [it.id, sourceId, sourceId, it.name, 'desc', 'author', 'adblock', it.rawUrl, '1.0.0', '2026-12-20', 'active', 'approved', []]),
  });
  const s1 = makeShard('src-a', shard1Items);
  const s2 = makeShard('src-b', shard2Items, 2);
  const s1Buf = toBytes(s1);
  const s2Buf = toBytes(s2);
  const metaFiles = {
    'status.json': { catalog: { lastCheckedAt: '2026-12-30T00:00:00Z' } },
    'changelog.json': { events: [{ type: 'added', id: 'src-a:alpha', name: 'Alpha 模块', sourceId: 'src-a', timestamp: '2026-12-30T00:00:00Z' }] },
    'authors.json': { authors: {} },
    'module-notes.json': { notes: {} },
    'dead-links.json': { deadUrls: [] },
    'aliases.json': { schemaVersion: 1, aliases: { 'src-a:old-name': 'src-a:alpha' } },
    'provenance.json': { modules: {} },
  };
  const bundle = { v: 1, shards: [s1, s2] };
  const metaBundle = { v: 1, files: metaFiles };
  const index = {
    schemaVersion: 1,
    snapshotVersion: 'snap-syn-1',
    generatedAt: '2026-12-30T00:00:00Z',
    taxonomyVersion: 'v1',
    taxonomySha256: 'b'.repeat(64),
    categories: [{ id: 'adblock', label: '广告拦截' }],
    sourceTypes: ['third_party'],
    shards: [
      { sourceId: 'src-a', file: 'catalog-src-a.json', sourceType: 'third_party', count: s1.rows.length, sha256: sha256Hex(s1Buf), bytes: s1Buf.byteLength },
      { sourceId: 'src-b', part: 2, file: 'catalog-src-b-p2.json', sourceType: 'third_party', count: s2.rows.length, sha256: sha256Hex(s2Buf), bytes: s2Buf.byteLength },
    ],
    summary: { totalModules: 4, totalSources: 2 },
  };
  const authorization = {
    ids: {
      'src-a:alpha': 'https://raw.githubusercontent.com/example/modules/main/a.sgmodule',
      'src-b:beta': 'https://raw.githubusercontent.com/example/modules/main/b.sgmodule',
    },
    heldModuleIds: ['src-b:held'],
    revokedModuleIds: [],
  };
  const files = new Map();
  files.set('catalog-src-a.json', s1Buf);
  files.set('catalog-src-b-p2.json', s2Buf);
  for (const [mn, mv] of Object.entries(metaFiles)) files.set(mn, toBytes(mv));
  files.set('catalog-bundle.json', toBytes(bundle));
  files.set('catalog-meta-bundle.json', toBytes(metaBundle));
  files.set('authorization.json', toBytes(authorization));
  files.set('aliases.json', toBytes(metaFiles['aliases.json']));
  files.set('legacy-id-aliases.json', toBytes({ schemaVersion: 1, aliases: { 'zhiaon:legacy-alpha': 'src-a:alpha' } }));
  files.set('catalog-index.json', toBytes(index));
  const bundleBuf = toBytes(bundle);
  const metaBuf = toBytes(metaBundle);
  index.bundleSha256 = sha256Hex(bundleBuf);
  index.metaBundleSha256 = sha256Hex(metaBuf);
  files.set('catalog-index.json', toBytes(index));
  return pinManifestFiles(files, { snapshotVersion: 'snap-syn-1' });
}

// 模拟 Raw 静态源：支持 OPTIONS 预检、ETag/If-None-Match（304）、故障注入与统计。
export function createRawMock(initialFiles, options = {}) {
  const files = new Map(initialFiles);
  const state = {
    etag: options.etag || '"b1-fixture-1"',
    etagVersion: 1,
    supportEtag: options.supportEtag !== false,
    offline: false,
    failFile: null, // (name) => boolean | string status
    onRequest: null, // async ({ fileName, url, method, init, files, state }) => Response | {status, body, headers} | undefined
    requests: [],
    optionsRequests: [],
  };

  async function buildResult(fileName, method, init = {}) {
    const inm = new Headers(init.headers || {}).get('if-none-match');
    if (state.onRequest) {
      const custom = await state.onRequest({ fileName, url: PUBLIC_DIST_URL + fileName, method, init, files, state });
      if (custom) {
        if (custom instanceof Response) return custom;
        return new Response(custom.body ?? '', { status: custom.status || 200, headers: corsHeaders(custom.headers) });
      }
    }
    if (state.offline || (typeof state.failFile === 'function' ? state.failFile(fileName) : state.failFile === fileName)) {
      throw new TypeError('simulated network failure: ' + fileName);
    }
    if (fileName === 'public-release.json' && state.supportEtag && inm && inm === state.etag) {
      return new Response(null, { status: 304, headers: corsHeaders({ ETag: state.etag }) });
    }
    const content = files.get(fileName);
    if (!content) {
      return new Response('{"error":"not_found"}', { status: 404, headers: corsHeaders() });
    }
    const body = Buffer.isBuffer(content) ? content : toBytes(content);
    const headers = { 'Content-Type': 'application/json' };
    if (fileName === 'public-release.json' && state.etag) headers.ETag = state.etag;
    return new Response(body, { status: 200, headers: corsHeaders(headers) });
  }

  function corsHeaders(extra = {}) {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'ETag, Content-Length',
      'Access-Control-Allow-Headers': 'If-None-Match, Content-Type',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      ...extra,
    };
  }

  async function fetchImpl(url, init = {}) {
    const method = String(init.method || 'GET').toUpperCase();
    const u = new URL(String(url));
    if (u.origin !== PUBLIC_ORIGIN || !u.pathname.startsWith('/KolaFlow/catalog/data/catalog/dist/')) {
      return new Response('not found', { status: 404 });
    }
    const fileName = decodeURIComponent(u.pathname.split('/').pop());
    if (method === 'OPTIONS') {
      state.optionsRequests.push({ url: String(url), init });
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    const headersList = new Headers(init.headers || {});
    state.requests.push({ url: String(url), fileName, method, init, headers: headersList, credentials: init.credentials, mode: init.mode, cache: init.cache, redirect: init.redirect });
    return await buildResult(fileName, method, init);
  }

  // Playwright route handler：支持 OPTIONS 预检与压缩字节（可选 gzip）。
  function handleRoute({ compress = false } = {}) {
    return async (route) => {
      const req = route.request();
      const method = req.method();
      const u = new URL(req.url());
      if (u.origin !== PUBLIC_ORIGIN) return route.continue();
      const isDist = u.pathname.startsWith('/KolaFlow/catalog/data/catalog/dist/');
      const fileName = u.pathname.slice(u.pathname.lastIndexOf('/') + 1);
      if (method === 'OPTIONS') {
        state.optionsRequests.push({ url: req.url() });
        return route.fulfill({ status: 204, headers: corsHeaders() });
      }
      const record = {
        url: req.url(), fileName, method, init: { headers: req.headers() }, headers: req.headers(),
        credentials: undefined, optionsCount: state.optionsRequests.length,
        isDist, status: 0,
      };
      state.requests.push(record);
      if (!isDist) {
        return route.fulfill({ status: 404, headers: corsHeaders(), body: 'not dist' });
      }
      try {
        const res = await buildResult(fileName, method, { headers: req.headers() });
        let buf = Buffer.from(await res.arrayBuffer());
        const headers = {};
        res.headers.forEach((v, k) => { headers[k] = v; });
        const status = res.status;
        record.status = status;
        if (compress && status === 200 && buf.length > 0) {
          const zlib = await import('node:zlib');
          buf = zlib.gzipSync(buf);
          headers['content-encoding'] = 'gzip';
        }
        delete headers['content-length'];
        delete headers['Content-Length'];
        return route.fulfill({ status, headers: corsHeaders(headers), body: buf });
      } catch (err) {
        return route.abort('failed');
      }
    };
  }

  return { files, state, fetchImpl, handleRoute, corsHeaders };
}
