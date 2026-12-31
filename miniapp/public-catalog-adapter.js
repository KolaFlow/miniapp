/* B2 公开目录统一适配器：直读 KolaFlow/catalog 的 Raw 内容寻址契约。
 * 闭环：public-release.json(no-cache) -> producer-manifest.json(字节+SHA-256) -> 白名单内容(字节+SHA-256) -> /catalog/version 指针复核。
 * 经典脚本挂载 window.KolaPublicCatalog；不读取 URL query 指定 origin，不携带 Cookie/Authorization/initData。
 */
(() => {
  'use strict';
  const root = typeof window !== 'undefined' && window ? window : globalThis;

  const DIST_BASE_URL = 'https://raw.githubusercontent.com/KolaFlow/catalog/main/catalog/dist/';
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
    const cryptoImpl = Object.hasOwn(options, 'crypto') ? options.crypto : (root.crypto || globalThis.crypto);
    const core = options.catalogCore || root.KolaCatalog;
    const cacheStore = options.cacheStore || (
      root.indexedDB ? createIdbCacheStore({ indexedDB: root.indexedDB }) : createLocalStorageCacheStore()
    );
    let loadInflight = null;
    let lastEtag = '';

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
          if (cached) return cached;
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

    return Object.freeze({
      load,
      readCache: readVerifiedCache,
      openPinnedSession,
      fetchVersion,
      getLastEtag: () => lastEtag,
      cacheKey: PUBLIC_CACHE_KEY,
      cacheDb: PUBLIC_CACHE_DB,
    });
  }

  const api = Object.freeze({
    DIST_BASE_URL,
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
