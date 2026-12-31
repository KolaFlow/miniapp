/* B2 公开目录统一适配器：直读 KolaFlow/catalog 的 Raw 内容寻址契约。
 * 闭环：public-release.json(no-cache) -> producer-manifest.json(字节+SHA-256) -> 白名单内容(字节+SHA-256) -> /catalog/version 指针复核。
 * 经典脚本挂载 window.KolaPublicCatalog；不读取 URL query 指定 origin，不携带 Cookie/Authorization/initData。
 */
(() => {
  'use strict';
  const root = typeof window !== 'undefined' && window ? window : globalThis;

  const DIST_BASE_URL = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/';
  const PUBLIC_CATALOG_HEALTH_URL = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/health.json';
  const PUBLIC_CATALOG_HEALTH_PATH_PREFIX = '/KolaFlow/catalog/';
  const MAX_PUBLIC_HEALTH_BYTES = 262144;
  const DEFAULT_HEALTH_TIMEOUT_MS = 8000;
  const MAX_HEALTH_DEAD_URLS = 50000;
  const TRUSTED_ORIGIN = 'https://raw.githubusercontent.com';
  const TRUSTED_PATH_PREFIX = '/KolaFlow/catalog/';
  const HEX64 = /^[a-f0-9]{64}$/;
  const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
  const MAX_FILE_BYTES = 4 * 1024 * 1024;
  const MAX_SHARD_BYTES = 512 * 1024;
  const MAX_POINTER_BYTES = 64 * 1024;
  const PUBLIC_CACHE_DB = 'kolaflow-public-catalog';
  const PUBLIC_CACHE_STORE = 'kv';
  const PUBLIC_CACHE_KEY = 'public:catalog:v1';
  const PUBLIC_LS_KEY = 'public:catalog:meta:v1';
  const CORE_META_FILES = Object.freeze([
    'status.json', 'changelog.json', 'authors.json', 'module-notes.json', 'dead-links.json',
  ]);
  const META_FILE_NAMES = new Set([
    ...CORE_META_FILES, 'aliases.json', 'provenance.json', 'module-icons.json',
  ]);
  const SOURCE_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

  function isPlainObject(value) {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value));
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function assertSafeFileName(name) {
    if (typeof name !== 'string' || !name || name.length > 200 ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) {
      throw Error('invalid catalog file name');
    }
  }

  function validatePointer(ptr) {
    if (!isPlainObject(ptr) || ptr.schemaVersion !== 1 ||
        typeof ptr.producerManifestSha256 !== 'string' || !HEX64.test(ptr.producerManifestSha256) ||
        !Number.isSafeInteger(ptr.producerManifestBytes) || ptr.producerManifestBytes <= 0 ||
        ptr.producerManifestBytes > MAX_MANIFEST_BYTES ||
        typeof ptr.snapshotVersion !== 'string' || !ptr.snapshotVersion || ptr.snapshotVersion.length > 200) {
      throw Error('invalid public-release pointer');
    }
    return ptr;
  }

  function validateManifest(manifest) {
    if (!isPlainObject(manifest) || manifest.schemaVersion !== 1 || !isPlainObject(manifest.files)) {
      throw Error('invalid producer manifest');
    }
    const names = Object.keys(manifest.files);
    if (!names.length || names.length > 10000 || !hasOwn(manifest.files, 'catalog-index.json')) {
      throw Error('invalid producer manifest files');
    }
    for (const name of names) {
      assertSafeFileName(name);
      const entry = manifest.files[name];
      if (!isPlainObject(entry) || typeof entry.sha256 !== 'string' || !HEX64.test(entry.sha256) ||
          !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > MAX_FILE_BYTES) {
        throw Error('invalid manifest file entry');
      }
    }
    return manifest;
  }

  function validateAuthorization(auth) {
    if (!isPlainObject(auth) || !isPlainObject(auth.ids) || !Object.keys(auth.ids).length) {
      throw Error('invalid authorization ids');
    }
    for (const [id, rawUrl] of Object.entries(auth.ids)) {
      if (typeof id !== 'string' || !id || id.length > 200 || typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) {
        throw Error('invalid authorization entry');
      }
    }
    for (const list of [auth.heldModuleIds || [], auth.revokedModuleIds || []]) {
      if (!Array.isArray(list) || list.some(id => typeof id !== 'string' || !id || id.length > 200)) {
        throw Error('invalid authorization policy list');
      }
    }
    return auth;
  }

  function validateAliasesDoc(doc, label) {
    if (!isPlainObject(doc) || doc.schemaVersion !== 1 || !isPlainObject(doc.aliases) ||
        Object.values(doc.aliases).some(v => typeof v !== 'string')) {
      throw Error('invalid ' + label);
    }
    return doc.aliases;
  }

  async function sha256Hex(buffer, cryptoImpl) {
    const subtle = cryptoImpl && cryptoImpl.subtle;
    if (!subtle || typeof subtle.digest !== 'function') throw Error('WebCrypto SHA-256 unavailable');
    const digest = await subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }

  function parseJsonBytes(buffer, label) {
    try {
      return JSON.parse(new TextDecoder().decode(buffer));
    } catch (_) {
      throw Error('invalid JSON in ' + label);
    }
  }

  // IndexedDB 独立缓存库与独立键，绝不读写 ext:catalog:v4 / ext:catalog:v5。
  function createIdbCacheStore(options = {}) {
    const dbName = options.dbName || PUBLIC_CACHE_DB;
    const storeName = options.storeName || PUBLIC_CACHE_STORE;
    const key = options.key || PUBLIC_CACHE_KEY;
    const timeoutMs = options.timeoutMs || 1500;
    const idb = Object.hasOwn(options, 'indexedDB') ? options.indexedDB : root.indexedDB;

    return {
      async get() {
        return new Promise(resolve => {
          if (!idb || typeof idb.open !== 'function') { resolve(null); return; }
          let settled = false;
          const finish = val => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { db?.close?.(); } catch (_) {}
            resolve(val);
          };
          let db = null;
          const timer = setTimeout(() => finish(null), timeoutMs);
          try {
            const openReq = idb.open(dbName, 1);
            openReq.onupgradeneeded = () => {
              const d = openReq.result;
              if (d && !d.objectStoreNames.contains(storeName)) d.createObjectStore(storeName);
            };
            openReq.onsuccess = () => {
              if (settled) { try { openReq.result.close(); } catch (_) {} return; }
              db = openReq.result;
              try {
                const tx = db.transaction(storeName, 'readonly');
                const req = tx.objectStore(storeName).get(key);
                req.onsuccess = () => finish(req.result || null);
                req.onerror = () => finish(null);
              } catch (_) { finish(null); }
            };
            openReq.onerror = () => finish(null);
            openReq.onblocked = () => finish(null);
          } catch (_) { finish(null); }
        });
      },
      async set(record) {
        return new Promise(resolve => {
          if (!idb || typeof idb.open !== 'function') { resolve(false); return; }
          let settled = false;
          const finish = ok => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { db?.close?.(); } catch (_) {}
            resolve(ok);
          };
          let db = null;
          const timer = setTimeout(() => finish(false), timeoutMs);
          try {
            const openReq = idb.open(dbName, 1);
            openReq.onupgradeneeded = () => {
              const d = openReq.result;
              if (d && !d.objectStoreNames.contains(storeName)) d.createObjectStore(storeName);
            };
            openReq.onsuccess = () => {
              if (settled) { try { openReq.result.close(); } catch (_) {} return; }
              db = openReq.result;
              try {
                const tx = db.transaction(storeName, 'readwrite');
                tx.objectStore(storeName).put(record, key);
                tx.oncomplete = () => finish(true);
                tx.onerror = () => finish(false);
                tx.onabort = () => finish(false);
              } catch (_) { finish(false); }
            };
            openReq.onerror = () => finish(false);
            openReq.onblocked = () => finish(false);
          } catch (_) { finish(false); }
        });
      },
    };
  }

  // 无 IndexedDB 时的 localStorage 兜底，使用独立键，且只接受同样通过校验的记录。
  function createLocalStorageCacheStore(storage = root.localStorage, key = PUBLIC_LS_KEY) {
    return {
      async get() {
        try { return JSON.parse(storage?.getItem(key) || 'null'); } catch (_) { return null; }
      },
      async set(record) {
        try { storage?.setItem(key, JSON.stringify(record)); return true; } catch (_) { return false; }
      },
    };
  }

  function cloneRecord(value) {
    return value === null || value === undefined ? value : JSON.parse(JSON.stringify(value));
  }

  function createMemoryCacheStore(initial = null) {
    let value = initial;
    return {
      async get() { return cloneRecord(value); },
      async set(record) { value = cloneRecord(record); return true; },
    };
  }

  function normalizeVersion(v) {
    return {
      manifestDigest: v?.manifestDigest || null,
      generation: 0,
      snapshotVersion: v?.snapshotVersion || null,
    };
  }

  // ---------------- 独立健康通道（固定 Raw health.json）严格校验与净化 ----------------
  function validIsoString(v) {
    return typeof v === 'string' && v.length > 0 && v.length <= 64 && Number.isFinite(Date.parse(v));
  }

  function validCount(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  }

  function validateContentLength(headers) {
    const raw = headers?.get?.('content-length');
    if (raw == null || raw === '') return;
    if (!/^\d+$/.test(raw)) throw Error('invalid Content-Length');
    const n = Number(raw);
    if (!Number.isSafeInteger(n) || n > MAX_PUBLIC_HEALTH_BYTES) throw Error('health Content-Length exceeds cap');
  }

  function sanitizeLinkCheck(lc) {
    if (!isPlainObject(lc) || !validIsoString(lc.lastSuccessAt)) throw Error('invalid linkCheck.lastSuccessAt');
    const out = { lastSuccessAt: lc.lastSuccessAt };
    for (const key of ['probed', 'ok', 'dead', 'unknown']) {
      if (lc[key] !== undefined) {
        if (!validCount(lc[key])) throw Error('invalid linkCheck.' + key);
        out[key] = lc[key];
      }
    }
    if (lc.note !== undefined) {
      if (typeof lc.note !== 'string' || lc.note.length > 500) throw Error('invalid linkCheck.note');
      out.note = lc.note;
    }
    return out;
  }

  function sanitizeRuleset(rs) {
    if (!isPlainObject(rs) || !validIsoString(rs.lastSuccessAt)) throw Error('invalid ruleset.lastSuccessAt');
    const out = { lastSuccessAt: rs.lastSuccessAt };
    for (const key of ['okCount', 'totalRulesets', 'totalSources']) {
      if (rs[key] !== undefined) {
        if (!validCount(rs[key])) throw Error('invalid ruleset.' + key);
        out[key] = rs[key];
      }
    }
    return out;
  }

  // 只输出白名单字段；sourceHealth 与未知键全部剥离；不修改传入的 health/status 对象。
  function sanitizeHealthDoc(doc, businessStatusDoc) {
    if (!isPlainObject(doc) || doc.schemaVersion !== 1) throw Error('invalid health schemaVersion');
    const st = doc.status;
    if (!isPlainObject(st) || !isPlainObject(st.catalog)) throw Error('invalid health status');
    const hCat = st.catalog;
    if (typeof hCat.snapshotVersion !== 'string' || !hCat.snapshotVersion || hCat.snapshotVersion.length > 200 ||
        !validIsoString(hCat.lastCheckedAt)) {
      throw Error('invalid health catalog version/timestamp');
    }
    if (hCat.lastSuccessAt !== undefined && !validIsoString(hCat.lastSuccessAt)) {
      throw Error('invalid catalog.lastSuccessAt');
    }
    if (doc.deadUrls !== undefined) {
      if (!Array.isArray(doc.deadUrls) || doc.deadUrls.length > MAX_HEALTH_DEAD_URLS ||
          doc.deadUrls.some(u => typeof u !== 'string' || u.length < 1 || u.length > 2048)) {
        throw Error('invalid deadUrls');
      }
    }
    let linkCheck = null;
    let ruleset = null;
    if (st.linkCheck !== undefined) linkCheck = sanitizeLinkCheck(st.linkCheck);
    if (st.ruleset !== undefined) ruleset = sanitizeRuleset(st.ruleset);

    const bizCat = isPlainObject(businessStatusDoc?.catalog) ? businessStatusDoc.catalog : {};
    const hCheckedMs = Date.parse(hCat.lastCheckedAt);
    const bizCheckedMs = Number.isFinite(Date.parse(bizCat.lastCheckedAt || '')) ? Date.parse(bizCat.lastCheckedAt) : NaN;
    // 保证输出 status.catalog.lastCheckedAt >= 业务 status.json 的 lastCheckedAt（同 snapshotVersion），
    // 让 catalog-updates 的单调合入条件接受较新的 linkCheck/ruleset/deadUrls。
    const outLastCheckedAt = Number.isFinite(bizCheckedMs) && bizCheckedMs > hCheckedMs
      ? bizCat.lastCheckedAt : hCat.lastCheckedAt;

    const outCat = { snapshotVersion: hCat.snapshotVersion, lastCheckedAt: outLastCheckedAt };
    if (hCat.lastSuccessAt !== undefined) outCat.lastSuccessAt = hCat.lastSuccessAt;
    for (const key of ['fallbackSources', 'isolatedSources', 'degradedSources']) {
      if (hCat[key] !== undefined && validCount(hCat[key])) outCat[key] = hCat[key];
    }
    const outStatus = { catalog: outCat };
    if (linkCheck) outStatus.linkCheck = linkCheck;
    if (ruleset) outStatus.ruleset = ruleset;
    const payload = { schemaVersion: 1, status: outStatus };
    if (doc.deadUrls !== undefined) payload.deadUrls = doc.deadUrls.slice();
    const rawMeta = {
      linkMs: linkCheck ? Date.parse(linkCheck.lastSuccessAt) : null,
      rulesetMs: ruleset ? Date.parse(ruleset.lastSuccessAt) : null,
      checkedMs: hCheckedMs,
    };
    return { payload, meta: rawMeta };
  }

  function businessHealthPayload(statusDoc, deadLinksDoc) {
    if (!isPlainObject(statusDoc)) return null;
    const body = { status: statusDoc };
    if (isPlainObject(deadLinksDoc) && Array.isArray(deadLinksDoc.deadUrls)) {
      body.deadUrls = deadLinksDoc.deadUrls.slice();
    }
    // 深拷贝一次，确保调用方修改响应 JSON 不会污染已验证的 window.KolaCatalogFeed.files。
    return JSON.parse(JSON.stringify(body));
  }

  function createPublicCatalogAdapter(options = {}) {
    // baseUrl 只能由代码显式注入（测试/离线核验），绝不读取 location/query。
    const baseUrl = String(options.baseUrl || DIST_BASE_URL);
    const baseParsed = new URL(baseUrl);
    if (baseParsed.username || baseParsed.password || baseParsed.protocol !== 'https:' ||
        baseParsed.origin !== TRUSTED_ORIGIN || !baseParsed.pathname.startsWith(TRUSTED_PATH_PREFIX) ||
        !baseParsed.pathname.endsWith('/')) {
      throw Error('untrusted public catalog base URL');
    }
    const doFetch = options.fetchImpl || ((url, init) => root.fetch(url, init));
    const defaultHealthTimeoutMs = Number.isFinite(options.healthTimeoutMs) && options.healthTimeoutMs > 0
      ? options.healthTimeoutMs : DEFAULT_HEALTH_TIMEOUT_MS;
    const cryptoImpl = Object.hasOwn(options, 'crypto') ? options.crypto : (root.crypto || globalThis.crypto);
    const core = options.catalogCore || root.KolaCatalog;
    const cacheStore = options.cacheStore || (
      root.indexedDB ? createIdbCacheStore({ indexedDB: root.indexedDB }) : createLocalStorageCacheStore()
    );
    let loadInflight = null;
    let lastEtag = '';
    let lastLoadedSnapshot = null;
    let healthInflight = null;
    const healthCacheByVersion = new Map();
    let healthConsecutiveFailures = 0;
    let lastHealthDiagnostic = Object.freeze({ status: 'idle' });

    function trustedResponseUrl(resp) {
      if (!resp || typeof resp.arrayBuffer !== 'function') throw Error('invalid catalog fetch response');
      if (typeof resp.url === 'string' && resp.url) {
        let parsed;
        try { parsed = new URL(resp.url); } catch (_) { throw Error('untrusted catalog redirect'); }
        if (parsed.origin !== TRUSTED_ORIGIN || !parsed.pathname.startsWith(TRUSTED_PATH_PREFIX) ||
            parsed.username || parsed.password || parsed.protocol !== 'https:') {
          throw Error('untrusted catalog redirect');
        }
      }
    }

    async function fetchFileResponse(fileName, cache, headers) {
      assertSafeFileName(fileName);
      const init = { mode: 'cors', credentials: 'omit', cache, redirect: 'error' };
      if (headers && Object.keys(headers).length) init.headers = { ...headers };
      const resp = await doFetch(baseUrl + fileName, init);
      trustedResponseUrl(resp);
      return resp;
    }

    async function fetchPointer({ etag = '', allowNotModified = false } = {}) {
      const headers = etag ? { 'If-None-Match': etag } : undefined;
      const resp = await fetchFileResponse('public-release.json', 'no-cache', headers);
      if (resp.status === 304 && allowNotModified) {
        return { notModified: true, etag: resp.headers?.get?.('ETag') || etag || '' };
      }
      if (!resp.ok || resp.status === 304) {
        const err = Error('HTTP ' + resp.status + ' public-release.json');
        err.status = resp.status;
        throw err;
      }
      const buf = await resp.arrayBuffer();
      if (buf.byteLength <= 0 || buf.byteLength > MAX_POINTER_BYTES) throw Error('invalid pointer size');
      const ptr = validatePointer(parseJsonBytes(buf, 'public-release.json'));
      return { notModified: false, ptr, etag: resp.headers?.get?.('ETag') || '' };
    }

    async function fetchManifest(ptr) {
      const resp = await fetchFileResponse('producer-manifest.json', 'default');
      if (!resp.ok) throw Error('HTTP ' + resp.status + ' producer-manifest.json');
      const buf = await resp.arrayBuffer();
      if (buf.byteLength !== ptr.producerManifestBytes || buf.byteLength > MAX_MANIFEST_BYTES) {
        throw Error('producer manifest byte length mismatch');
      }
      const hash = await sha256Hex(buf, cryptoImpl);
      if (hash !== ptr.producerManifestSha256) throw Error('producer manifest sha256 mismatch');
      const manifest = validateManifest(parseJsonBytes(buf, 'producer-manifest.json'));
      if (manifest.snapshotVersion != null && manifest.snapshotVersion !== ptr.snapshotVersion) {
        throw Error('manifest snapshotVersion mismatch');
      }
      if (manifest.semanticDigest != null && manifest.semanticDigest !== ptr.semanticDigest) {
        throw Error('manifest semanticDigest mismatch');
      }
      return manifest;
    }

    // 建立一次内容寻址会话：指针 + manifest + index/授权/别名 全部校验后才允许 loadCatalog 读取。
    async function openPinnedSession() {
      const ptrResult = await fetchPointer();
      if (ptrResult.notModified) throw Error('unexpected 304 pointer');
      const ptr = ptrResult.ptr;
      const manifest = await fetchManifest(ptr);

      async function readVerifiedFile(fileName, expectedSha256, { maxBytes = MAX_FILE_BYTES } = {}) {
        assertSafeFileName(fileName);
        if (!hasOwn(manifest.files, fileName)) throw Error('file not in producer manifest: ' + fileName);
        const entry = manifest.files[fileName];
        const limit = Math.min(maxBytes, MAX_FILE_BYTES);
        if (entry.bytes <= 0 || entry.bytes > limit) throw Error('manifest file exceeds size budget: ' + fileName);
        const resp = await fetchFileResponse(fileName, 'default');
        if (!resp.ok) throw Error('HTTP ' + resp.status + ' ' + fileName);
        const buf = await resp.arrayBuffer();
        if (buf.byteLength !== entry.bytes || buf.byteLength > limit) {
          throw Error('catalog file byte length mismatch: ' + fileName);
        }
        const hash = await sha256Hex(buf, cryptoImpl);
        if (hash !== entry.sha256 ||
            (expectedSha256 !== undefined && String(expectedSha256).toLowerCase() !== entry.sha256)) {
          throw Error('catalog file sha256 mismatch: ' + fileName);
        }
        return parseJsonBytes(buf, fileName);
      }

      if (!hasOwn(manifest.files, 'authorization.json')) throw Error('missing authorization.json in manifest');
      const [rawIndex, authDoc, aliasesDoc, legacyDoc] = await Promise.all([
        readVerifiedFile('catalog-index.json', manifest.files['catalog-index.json'].sha256),
        readVerifiedFile('authorization.json', manifest.files['authorization.json'].sha256),
        hasOwn(manifest.files, 'aliases.json')
          ? readVerifiedFile('aliases.json', manifest.files['aliases.json'].sha256) : Promise.resolve(null),
        hasOwn(manifest.files, 'legacy-id-aliases.json')
          ? readVerifiedFile('legacy-id-aliases.json', manifest.files['legacy-id-aliases.json'].sha256) : Promise.resolve(null),
      ]);

      if (!isPlainObject(rawIndex) || rawIndex.schemaVersion !== 1 || !Array.isArray(rawIndex.shards)) {
        throw Error('invalid index');
      }
      validateAuthorization(authDoc);
      const moduleAliases = aliasesDoc ? validateAliasesDoc(aliasesDoc, 'aliases.json') : {};
      const legacyAliases = legacyDoc ? validateAliasesDoc(legacyDoc, 'legacy-id-aliases.json') : {};

      // 所有分片条目的 sha256/bytes/file 必须与 manifest 完全一致，杜绝跨清单拼接。
      for (const s of rawIndex.shards) {
        if (!isPlainObject(s) || !SOURCE_ID_RE.test(String(s.sourceId || ''))) throw Error('invalid index shard');
        if (s.file === undefined) continue;
        assertSafeFileName(s.file);
        if (!hasOwn(manifest.files, s.file)) throw Error('shard not in manifest: ' + s.file);
        const mf = manifest.files[s.file];
        if (s.sha256 !== mf.sha256 || (s.bytes !== undefined && s.bytes !== mf.bytes) || mf.bytes > MAX_SHARD_BYTES) {
          throw Error('shard manifest mismatch: ' + s.file);
        }
      }

      const metaFiles = {};
      for (const file of META_FILE_NAMES) {
        if (hasOwn(manifest.files, file)) metaFiles[file] = manifest.files[file].sha256;
      }
      const index = {
        ...rawIndex,
        manifestDigest: ptr.producerManifestSha256,
        generation: 0,
        metaFiles,
        moduleAliases,
        legacyAliases,
        heldModuleIds: (authDoc.heldModuleIds || []).slice(),
        revokedModuleIds: (authDoc.revokedModuleIds || []).slice(),
      };
      if (hasOwn(manifest.files, 'catalog-bundle.json')) {
        index.bundleSha256 = manifest.files['catalog-bundle.json'].sha256;
      } else {
        delete index.bundleSha256;
      }
      if (hasOwn(manifest.files, 'catalog-meta-bundle.json')) {
        index.metaBundleSha256 = manifest.files['catalog-meta-bundle.json'].sha256;
      } else {
        delete index.metaBundleSha256;
      }

      function checkQuery(params, allowed) {
        const seen = new Set();
        for (const key of params.keys()) {
          if (!allowed.includes(key) || seen.has(key)) throw Error('invalid catalog query');
          seen.add(key);
        }
        const digest = params.get('digest');
        if (digest !== null && digest !== index.manifestDigest) throw Error('catalog digest mismatch');
      }

      async function get(url, expectedSha256) {
        if (typeof url !== 'string' || url.includes('..') || /[%\\\s#]/.test(url)) {
          throw Error('invalid catalog url');
        }
        const qPos = url.indexOf('?');
        const pathname = qPos === -1 ? url : url.slice(0, qPos);
        const params = new URLSearchParams(qPos === -1 ? '' : url.slice(qPos + 1));

        if (pathname === '/catalog/index') {
          if (qPos !== -1) throw Error('unexpected query on index');
          return index;
        }
        if (pathname === '/catalog/version') {
          if (qPos !== -1) throw Error('unexpected query on version');
          const fresh = await fetchPointer();
          if (fresh.notModified || fresh.ptr.producerManifestSha256 !== ptr.producerManifestSha256 ||
              fresh.ptr.snapshotVersion !== ptr.snapshotVersion) {
            throw Error('catalog generation changed');
          }
          return {
            manifestDigest: fresh.ptr.producerManifestSha256,
            generation: 0,
            snapshotVersion: fresh.ptr.snapshotVersion,
          };
        }
        if (pathname === '/catalog/bundle') {
          checkQuery(params, ['digest']);
          if (!hasOwn(manifest.files, 'catalog-bundle.json')) throw Error('bundle unavailable');
          return readVerifiedFile('catalog-bundle.json', expectedSha256, { maxBytes: MAX_FILE_BYTES });
        }
        if (pathname === '/catalog/meta-bundle') {
          checkQuery(params, ['digest']);
          if (!hasOwn(manifest.files, 'catalog-meta-bundle.json')) throw Error('meta bundle unavailable');
          return readVerifiedFile('catalog-meta-bundle.json', expectedSha256, { maxBytes: MAX_FILE_BYTES });
        }
        if (pathname.startsWith('/catalog/meta/')) {
          checkQuery(params, ['digest']);
          const file = pathname.slice('/catalog/meta/'.length);
          if (!META_FILE_NAMES.has(file)) throw Error('unsupported meta file');
          return readVerifiedFile(file, expectedSha256, { maxBytes: MAX_FILE_BYTES });
        }
        if (pathname.startsWith('/catalog/sources/')) {
          checkQuery(params, ['part', 'digest']);
          const sid = pathname.slice('/catalog/sources/'.length);
          if (!SOURCE_ID_RE.test(sid)) throw Error('invalid source id');
          let part = null;
          const partRaw = params.get('part');
          if (partRaw !== null) {
            if (!/^[1-9][0-9]*$/.test(partRaw)) throw Error('invalid part');
            part = Number(partRaw);
            if (!Number.isSafeInteger(part)) throw Error('invalid part');
          }
          const entry = rawIndex.shards.find(s =>
            s && s.sourceId === sid && (s.part ?? null) === part
          );
          if (!entry || typeof entry.file !== 'string') throw Error('missing shard');
          return readVerifiedFile(entry.file, expectedSha256 || entry.sha256, { maxBytes: MAX_SHARD_BYTES });
        }
        throw Error('unsupported catalog url: ' + pathname);
      }

      return { ptr, manifest, index, auth: authDoc, get };
    }

    function hasCompleteMeta(meta) {
      return isPlainObject(meta) && CORE_META_FILES.every(file => isPlainObject(meta[file]));
    }

    // 仅在完整快照通过 loadCatalog（含指针复核）且按授权 ids/rawUrl 过滤后原子写缓存。
    async function writeCache(session, items, version, meta) {
      const record = {
        v: 1,
        manifestDigest: version.manifestDigest,
        generation: 0,
        snapshotVersion: version.snapshotVersion,
        savedAt: Date.now(),
        d: Array.from(items),
        version,
        meta: hasCompleteMeta(meta) ? meta : null,
        authIds: session.auth.ids,
        heldModuleIds: session.index.heldModuleIds,
        revokedModuleIds: session.index.revokedModuleIds,
      };
      try { await cacheStore.set(record); } catch (_) { /* 存储失败不影响已验证的内存快照 */ }
    }

    function filterPublicItems(rawItems, authIds, heldList, revokedList) {
      const held = new Set(Array.isArray(heldList) ? heldList : []);
      const revoked = new Set(Array.isArray(revokedList) ? revokedList : []);
      return (Array.isArray(rawItems) ? rawItems : []).filter(item =>
        item && typeof item.id === 'string' && typeof item.rawUrl === 'string' &&
        hasOwn(authIds, item.id) && authIds[item.id] === item.rawUrl &&
        !held.has(item.id) && !revoked.has(item.id) && item.status !== 'removed'
      );
    }

    async function fetchVerifiedSnapshotWithRetry() {
      if (!core || typeof core.loadCatalog !== 'function') throw Error('catalog core unavailable');
      let lastError = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const session = await openPinnedSession();
          const rawList = await core.loadCatalog(session.get);
          const items = filterPublicItems(
            rawList, session.auth.ids, session.index.heldModuleIds, session.index.revokedModuleIds
          );
          const version = {
            manifestDigest: session.index.manifestDigest,
            generation: 0,
            snapshotVersion: session.index.snapshotVersion,
          };
          const meta = rawList.catalogMeta || null;
          Object.defineProperty(items, 'catalogVersion', { value: version, configurable: true });
          if (meta) Object.defineProperty(items, 'catalogMeta', { value: meta, configurable: true });
          // 只有带完整已验证 meta 的快照才落盘替换缓存，避免半份元数据污染离线回退。
          if (hasCompleteMeta(meta)) await writeCache(session, items, version, meta);
          lastLoadedSnapshot = { version, meta };
          return { items, version, meta, stale: false, fromCache: false };
        } catch (err) {
          lastError = err;
          if (attempt === 1 || !/catalog generation changed/.test(String(err?.message || err))) throw err;
        }
      }
      throw lastError || Error('public catalog load failed');
    }

    async function readVerifiedCache() {
      let rec = null;
      try { rec = await cacheStore.get(); } catch (_) { return null; }
      if (!isPlainObject(rec) || rec.v !== 1 ||
          typeof rec.manifestDigest !== 'string' || !HEX64.test(rec.manifestDigest) ||
          rec.version?.manifestDigest !== rec.manifestDigest ||
          !Array.isArray(rec.d) || !rec.d.length || !hasCompleteMeta(rec.meta) ||
          !isPlainObject(rec.authIds)) {
        return null;
      }
      const filtered = filterPublicItems(rec.d, rec.authIds, rec.heldModuleIds, rec.revokedModuleIds);
      const items = core && typeof core.normalizeExternalModules === 'function'
        ? core.normalizeExternalModules(filtered, { fromCache: true })
        : filtered.slice();
      // 规范化后再次按授权表过滤（防御本地缓存被手工篡改字段），held/revoked 永不复活。
      const safeItems = items.filter(item =>
        item && item.id && hasOwn(rec.authIds, item.id) && rec.authIds[item.id] === item.rawUrl
      );
      if (!safeItems.length) return null;
      const version = normalizeVersion(rec.version);
      Object.defineProperty(safeItems, 'catalogVersion', { value: version, configurable: true });
      Object.defineProperty(safeItems, 'catalogMeta', { value: rec.meta, configurable: true });
      return { items: safeItems, version, meta: rec.meta, stale: true, fromCache: true };
    }

    function load({ fallbackToCache = true } = {}) {
      if (loadInflight) return loadInflight;
      const run = (async () => {
        try {
          return await fetchVerifiedSnapshotWithRetry();
        } catch (err) {
          if (!fallbackToCache) throw err;
          const cached = await readVerifiedCache();
          if (cached) { lastLoadedSnapshot = { version: cached.version, meta: cached.meta }; return cached; }
          throw err;
        }
      })();
      loadInflight = run;
      const clear = () => { if (loadInflight === run) loadInflight = null; };
      run.then(clear, clear);
      return run;
    }

    // 供 KolaFetchCatalogVersion 与 probeCatalogVersion 使用：只拉/复核轻量指针（no-cache），返回 Response。
    async function fetchVersion(options = {}) {
      const h = options.headers || {};
      const etag = h['If-None-Match'] || h['if-none-match'] || '';
      const res = await fetchPointer({ etag, allowNotModified: Boolean(etag) });
      if (res.notModified) {
        return new (root.Response || globalThis.Response)(null, { status: 304, headers: res.etag ? { ETag: res.etag } : {} });
      }
      lastEtag = res.etag || '';
      const body = {
        schemaVersion: 1,
        snapshotVersion: res.ptr.snapshotVersion,
        manifestDigest: res.ptr.producerManifestSha256,
        generation: 0,
      };
      const headers = { 'Content-Type': 'application/json' };
      if (lastEtag) headers.ETag = lastEtag;
      return new (root.Response || globalThis.Response)(JSON.stringify(body), { status: 200, headers });
    }

    // 独立健康通道：固定 URL、无凭据、ETag/304、超时与大小限制、版本关联与时间单调性。
    // 内存缓存（不跨会话写 localStorage/IndexedDB），键为 snapshotVersion；仅当缓存属于当前业务代次时发送 If-None-Match。
    function businessHealthContext(overrideFeed) {
      const feed = overrideFeed !== undefined ? overrideFeed : root.KolaCatalogFeed;
      const statusDoc = isPlainObject(feed?.files?.['status.json'])
        ? feed.files['status.json']
        : (isPlainObject(lastLoadedSnapshot?.meta?.['status.json']) ? lastLoadedSnapshot.meta['status.json'] : null);
      const deadLinksDoc = isPlainObject(feed?.files?.['dead-links.json'])
        ? feed.files['dead-links.json']
        : (isPlainObject(lastLoadedSnapshot?.meta?.['dead-links.json']) ? lastLoadedSnapshot.meta['dead-links.json'] : null);
      const snapshotVersion = feed?.version?.snapshotVersion || lastLoadedSnapshot?.version?.snapshotVersion ||
        statusDoc?.catalog?.snapshotVersion || null;
      return { snapshotVersion, statusDoc, deadLinksDoc };
    }

    function jsonHealthResponse(body, etag = '') {
      const ResponseCtor = root.Response || globalThis.Response;
      const headers = { 'Content-Type': 'application/json' };
      if (etag) headers.ETag = etag;
      return new ResponseCtor(JSON.stringify(body), { status: 200, headers });
    }

    function trustedHealthResponseUrl(resp) {
      if (!resp || typeof resp.arrayBuffer !== 'function') throw Error('invalid health response');
      if (resp.redirected === true) throw Error('health redirect rejected');
      if (typeof resp.url === 'string' && resp.url) {
        const parsed = new URL(resp.url);
        if (parsed.origin !== TRUSTED_ORIGIN || parsed.protocol !== 'https:' ||
            parsed.username || parsed.password ||
            !parsed.pathname.startsWith(PUBLIC_CATALOG_HEALTH_PATH_PREFIX)) {
          throw Error('untrusted health response url');
        }
      }
    }

    function rememberHealthCache(snapshotVersion, entry) {
      if (healthCacheByVersion.has(snapshotVersion)) healthCacheByVersion.delete(snapshotVersion);
      healthCacheByVersion.set(snapshotVersion, entry);
      while (healthCacheByVersion.size > 4) {
        healthCacheByVersion.delete(healthCacheByVersion.keys().next().value);
      }
    }

    async function runHealthFetch(options) {
      const ctx = businessHealthContext(options.feed);
      // runHealthFetch 返回纯数据 { body, etag } | null；每次调用（含单飞并发调用方）各自构造独立 Response，
      // 避免多个并发消费者重复读取同一 Response body 流。
      const bizFallback = () => {
        const body = businessHealthPayload(ctx.statusDoc, ctx.deadLinksDoc);
        return body ? { body, etag: '' } : null;
      };
      const fallback = (reason) => {
        healthConsecutiveFailures += 1;
        const cached = healthCacheByVersion.get(ctx.snapshotVersion);
        lastHealthDiagnostic = Object.freeze({ status: 'fallback', reason, snapshotVersion: ctx.snapshotVersion, cached: Boolean(cached), at: Date.now() });
        return cached ? { body: cached.body, etag: cached.etag } : bizFallback();
      };
      // 业务快照尚未加载（无 snapshotVersion）时直接返回 null，不发起健康请求。
      if (!ctx.snapshotVersion || typeof ctx.snapshotVersion !== 'string') {
        lastHealthDiagnostic = Object.freeze({ status: 'no-business-snapshot', at: Date.now() });
        return null;
      }
      const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs : defaultHealthTimeoutMs;

      // 最多 2 次：首次携带当前代次缓存的 ETag；若收到 304 但本地无缓存正文，则不携带 ETag 重试一次。
      for (let attempt = 0; attempt < 2; attempt++) {
        const cached = healthCacheByVersion.get(ctx.snapshotVersion) || null;
        const etag = attempt === 0 ? cached?.etag || '' : '';
        const ac = typeof AbortController === 'function' ? new AbortController()
          : (typeof root.AbortController === 'function' ? new root.AbortController() : null);
        const timer = ac ? setTimeout(() => { try { ac.abort(); } catch (_) {} }, timeoutMs) : null;
        try {
          const init = { mode: 'cors', credentials: 'omit', cache: 'no-cache', redirect: 'error' };
          if (etag) init.headers = { 'If-None-Match': etag };
          if (ac) init.signal = ac.signal;
          const resp = await doFetch(PUBLIC_CATALOG_HEALTH_URL, init);
          trustedHealthResponseUrl(resp);
          if (resp.status === 304) {
            if (timer) clearTimeout(timer);
            if (cached) {
              healthConsecutiveFailures = 0;
              lastHealthDiagnostic = Object.freeze({ status: 'not-modified', snapshotVersion: ctx.snapshotVersion, at: Date.now() });
              return { body: cached.body, etag: cached.etag || etag };
            }
            if (attempt === 0) continue; // 无缓存正文的 304：去掉 If-None-Match 重试一次
            return fallback('304-without-cache');
          }
          if (!resp.ok || resp.status !== 200) return fallback('http-' + resp.status);
          validateContentLength(resp.headers);
          const buf = await resp.arrayBuffer();
          if (!buf || buf.byteLength <= 0 || buf.byteLength > MAX_PUBLIC_HEALTH_BYTES) return fallback('size');
          if (timer) clearTimeout(timer);
          let parsed;
          try { parsed = JSON.parse(new TextDecoder().decode(buf)); } catch (_) { return fallback('json'); }
          const { payload, meta } = sanitizeHealthDoc(parsed, ctx.statusDoc);
          if (payload.status.catalog.snapshotVersion !== ctx.snapshotVersion) return fallback('snapshot-mismatch');
          const prev = cached?.meta;
          if (prev) {
            if (meta.linkMs !== null && prev.linkMs !== null && meta.linkMs < prev.linkMs) return fallback('linkCheck-out-of-order');
            if (meta.rulesetMs !== null && prev.rulesetMs !== null && meta.rulesetMs < prev.rulesetMs) return fallback('ruleset-out-of-order');
            if (meta.checkedMs < prev.checkedMs) return fallback('catalog-checked-out-of-order');
          }
          const nextEtag = String(resp.headers?.get?.('etag') || '').slice(0, 512);
          rememberHealthCache(ctx.snapshotVersion, { body: payload, etag: nextEtag, meta });
          healthConsecutiveFailures = 0;
          lastHealthDiagnostic = Object.freeze({ status: 'ok', snapshotVersion: ctx.snapshotVersion, at: Date.now() });
          return { body: payload, etag: nextEtag };
        } catch (err) {
          return fallback(/redirect|url/.test(String(err?.message || '')) ? 'redirect-or-url' : 'fetch-error');
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
      return fallback('304-without-cache');
    }

    function fetchHealth(options = {}) {
      if (healthInflight) {
        return healthInflight.then(res => res ? jsonHealthResponse(res.body, res.etag) : null);
      }
      const run = Promise.resolve().then(() => runHealthFetch(options || {}))
        .catch(() => {
          const ctx = businessHealthContext(options.feed);
          const body = businessHealthPayload(ctx.statusDoc, ctx.deadLinksDoc);
          return body ? { body, etag: '' } : null;
        });
      healthInflight = run;
      const clear = () => { if (healthInflight === run) healthInflight = null; };
      run.then(clear, clear);
      return run.then(res => res ? jsonHealthResponse(res.body, res.etag) : null);
    }

    return Object.freeze({
      load,
      readCache: readVerifiedCache,
      openPinnedSession,
      fetchVersion,
      fetchHealth,
      getHealthState: () => ({ ...lastHealthDiagnostic, consecutiveFailures: healthConsecutiveFailures, cachedVersions: [...healthCacheByVersion.keys()] }),
      getLastEtag: () => lastEtag,
      cacheKey: PUBLIC_CACHE_KEY,
      cacheDb: PUBLIC_CACHE_DB,
    });
  }

  const api = Object.freeze({
    DIST_BASE_URL,
    PUBLIC_CATALOG_HEALTH_URL,
    MAX_PUBLIC_HEALTH_BYTES,
    PUBLIC_CACHE_DB,
    PUBLIC_CACHE_STORE,
    PUBLIC_CACHE_KEY,
    PUBLIC_LS_KEY,
    createPublicCatalogAdapter,
    createIdbCacheStore,
    createLocalStorageCacheStore,
    createMemoryCacheStore,
  });
  root.KolaPublicCatalog = api;
  if (typeof window !== 'undefined') window.KolaPublicCatalog = api;
})();
