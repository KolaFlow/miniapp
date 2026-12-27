// KolaFlow 个人空间数据层（纯本地、按已验证 UID 隔离）。
// 只存稳定 ID、作者署名、版本号与时间；不保存任何登录凭据、链接或云端偏好。
// 自研收藏继续沿用原有 favs 云偏好，这里不重复落盘。
(function (root) {
  'use strict';

  const STORAGE_PREFIX = 'kola-shelf-v1:';
  const UID_RE = /^(?:[A-Za-z0-9_-]{1,64}|qa:[a-z0-9_-]{1,64})$/;
  // 稳定 ID：字母数字开头，允许 . _ : ~ -（与多源目录 <sourceId>:<slug> 规则一致），拒绝空白、引号、尖括号等注入字符。
  const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;
  const LIMITS = Object.freeze({
    externalFavs: 200,
    following: 200,
    authors: 100,
    history: 60,
    id: 128,
    author: 80,
    version: 48,
  });
  const MAX_RAW_LENGTH = 256 * 1024;

  function emptyData() {
    return { externalFavs: [], following: [], authors: [], history: [] };
  }

  function isValidUid(uid) {
    return typeof uid === 'string' && UID_RE.test(uid);
  }

  function isValidId(value) {
    return typeof value === 'string' && value.length <= LIMITS.id && ID_RE.test(value);
  }

  function cleanText(value, max) {
    if (typeof value !== 'string') return '';
    // 去掉控制字符，折叠空白，按字符数截断。
    const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    const chars = Array.from(text);
    return chars.length > max ? chars.slice(0, max).join('') : text;
  }

  function normalizeAuthor(value) {
    const text = cleanText(value, LIMITS.author);
    return text;
  }

  function authorKey(value) {
    const text = normalizeAuthor(value);
    if (!text) return '';
    try { return text.normalize('NFKC').toLowerCase(); } catch (_) { return text.toLowerCase(); }
  }

  function normalizeVersion(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    const text = cleanText(String(value), LIMITS.version);
    return text;
  }

  function compareVersion(value) {
    return normalizeVersion(value).replace(/^v/i, '').trim().toLowerCase();
  }

  function cleanAt(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(Math.trunc(n), 4102444800000); // 2100 年上限，避免异常时间戳
  }

  function safeStorageOf(holder) {
    try {
      if (holder && holder.localStorage) {
        const store = holder.localStorage;
        if (typeof store.getItem === 'function' && typeof store.setItem === 'function') return store;
      }
    } catch (_) { /* 隐私模式 / 禁用存储 */ }
    return null;
  }

  function readRaw(storage, key) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(key);
      if (typeof raw !== 'string' || !raw || raw.length > MAX_RAW_LENGTH) return null;
      return raw;
    } catch (_) { return null; }
  }

  function writeRaw(storage, key, raw) {
    if (!storage) return false;
    try {
      storage.setItem(key, raw);
      return true;
    } catch (_) { return false; }
  }

  function normalizeFavList(list) {
    const out = [];
    const seen = new Set();
    for (const entry of Array.isArray(list) ? list : []) {
      const id = typeof entry === 'string' ? entry : (entry && typeof entry === 'object' ? entry.id : '');
      const at = entry && typeof entry === 'object' ? cleanAt(entry.at) : 0;
      if (!isValidId(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, at });
      if (out.length >= LIMITS.externalFavs) break;
    }
    return out;
  }

  function normalizeFollowList(list) {
    const out = [];
    const seen = new Set();
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry || typeof entry !== 'object') continue;
      const id = entry.id;
      if (!isValidId(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        version: normalizeVersion(entry.version),
        author: normalizeAuthor(entry.author),
        at: cleanAt(entry.at),
      });
      if (out.length >= LIMITS.following) break;
    }
    return out;
  }

  function normalizeAuthorList(list) {
    const out = [];
    const seen = new Set();
    for (const entry of Array.isArray(list) ? list : []) {
      const rawName = typeof entry === 'string' ? entry : (entry && typeof entry === 'object' ? entry.name : '');
      const name = normalizeAuthor(rawName);
      const key = authorKey(name);
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      out.push({ name, at: entry && typeof entry === 'object' ? cleanAt(entry.at) : 0 });
      if (out.length >= LIMITS.authors) break;
    }
    return out;
  }

  function normalizeHistoryList(list) {
    const all = [];
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry || typeof entry !== 'object') continue;
      const id = entry.id;
      if (!isValidId(id)) continue;
      all.push({
        id,
        version: normalizeVersion(entry.version),
        author: normalizeAuthor(entry.author),
        at: cleanAt(entry.at),
        order: all.length,
      });
    }
    // 新到旧排序后去重：同一 ID 保留时间最新的一条。
    all.sort((a, b) => (b.at - a.at) || (a.order - b.order));
    const out = [];
    const seen = new Set();
    for (const item of all) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({ id: item.id, version: item.version, author: item.author, at: item.at });
      if (out.length >= LIMITS.history) break;
    }
    return out;
  }

  function normalizeData(parsed) {
    const src = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    return {
      externalFavs: normalizeFavList(src.externalFavs),
      following: normalizeFollowList(src.following),
      authors: normalizeAuthorList(src.authors),
      history: normalizeHistoryList(src.history),
    };
  }

  function cloneData(data) {
    return {
      externalFavs: data.externalFavs.map((x) => ({ ...x })),
      following: data.following.map((x) => ({ ...x })),
      authors: data.authors.map((x) => ({ ...x })),
      history: data.history.map((x) => ({ ...x })),
    };
  }

  function createShelf(options = {}) {
    const providedStorage = options.storage !== undefined ? options.storage : undefined;
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const storageOf = () => {
      if (providedStorage !== undefined) return providedStorage;
      return safeStorageOf(root);
    };

    function disabledApi() {
      const noop = () => false;
      return {
        enabled: false,
        uid: null,
        has: noop,
        follows: noop,
        followsAuthor: noop,
        ids: () => [],
        originalId: (_kind, id) => id,
        snapshot: emptyData,
        addHistory: noop,
        confirmModuleVersion: noop,
        setExternalFav: noop,
        setModuleFollow: noop,
        setAuthorFollow: noop,
        clearHistory: noop,
        followingVersion: () => '',
        pendingUpdate: () => null,
        updatesDetail: () => [],
      };
    }

    function forUser(uid, userOptions = {}) {
      if (!isValidUid(uid)) return disabledApi();
      const versionOf = typeof userOptions.versionOf === 'function' ? userOptions.versionOf : null;
      const key = STORAGE_PREFIX + uid;
      const stamp = () => {
        try {
          const t = Number(now());
          return Number.isFinite(t) && t > 0 ? Math.trunc(t) : Date.now();
        } catch (_) { return Date.now(); }
      };

      // 同一账号会话内按原始字符串缓存已解析数据，避免列表渲染时每行重复 JSON.parse + 规范化；
      // 存储内容被外部改写（原始字符串变化）时自动重新解析。
      let memo = null;
      function resolveId(id) {
        if (typeof userOptions.resolveId !== 'function') return id;
        try {
          const resolved = userOptions.resolveId(id);
          return isValidId(resolved) ? resolved : id;
        } catch (_) { return id; }
      }

      function readShelf() {
        const raw = readRaw(storageOf(), key);
        if (memo && memo.raw === raw) return memo;
        let stored = emptyData();
        if (raw) {
          try { stored = normalizeData(JSON.parse(raw)); } catch (_) { /* 忽略损坏的数据 */ }
        }
        const originalIds = new Map();
        let visible = stored;
        if (typeof userOptions.resolveId === 'function') {
          // 只折叠视图。多份旧镜像与规范记录可能同时存在，写入时保留各自的 ID 和元数据。
          visible = cloneData(stored);
          for (const kind of ['externalFavs', 'following', 'history']) {
            for (const item of visible[kind]) {
              const id = resolveId(item.id);
              if (id === item.id) continue;
              const ref = kind + ':' + id;
              if (!originalIds.has(ref)) originalIds.set(ref, item.id);
              item.id = id;
            }
          }
          visible = normalizeData(visible);
        }
        memo = { raw, stored, visible, originalIds };
        return memo;
      }

      function load() {
        return cloneData(readShelf().visible);
      }

      function editable() {
        return cloneData(readShelf().stored);
      }

      function originalId(kind, id) {
        return readShelf().originalIds.get(kind + ':' + id) || id;
      }

      function save(data) {
        // 写前再次裁剪，避免异常调用写入超限数据。
        const clean = normalizeData(data);
        const raw = JSON.stringify({ v: 1, ...clean });
        const ok = writeRaw(storageOf(), key, raw);
        if (ok) memo = null;
        return ok;
      }

      function has(id) {
        if (!isValidId(id)) return false;
        const target = resolveId(id);
        return load().externalFavs.some((x) => x.id === target);
      }

      function follows(id) {
        if (!isValidId(id)) return false;
        const target = resolveId(id);
        return load().following.some((x) => x.id === target);
      }

      function followsAuthor(name) {
        const want = authorKey(name);
        if (!want) return false;
        return load().authors.some((x) => authorKey(x.name) === want);
      }

      function followingVersion(id) {
        if (!isValidId(id)) return '';
        const target = resolveId(id);
        const found = load().following.find((x) => x.id === target);
        return found ? found.version : '';
      }

      function updatesDetail() {
        if (!versionOf) return [];
        const data = load();
        const out = [];
        for (const item of data.following) {
          let current = '';
          try { current = normalizeVersion(versionOf(item.id)); } catch (_) { current = ''; }
          const from = compareVersion(item.version);
          const to = compareVersion(current);
          if (!from || !to || from === to) continue;
          out.push({ id: item.id, from: item.version, to: current, author: item.author, at: item.at });
        }
        return out;
      }

      function ids(kind) {
        const data = load();
        switch (kind) {
          case 'externalFavs': return data.externalFavs.map((x) => x.id);
          case 'following': return data.following.map((x) => x.id);
          case 'authors': return data.authors.map((x) => x.name);
          case 'history': return data.history.map((x) => x.id);
          case 'updates': return updatesDetail().map((x) => x.id);
          default: return [];
        }
      }

      function setExternalFav(id, on) {
        if (!isValidId(id)) return false;
        const data = editable();
        const target = resolveId(id);
        const exists = data.externalFavs.some((x) => resolveId(x.id) === target);
        if (on) {
          if (exists) return true;
          if (data.externalFavs.length >= LIMITS.externalFavs) return false;
          data.externalFavs.unshift({ id, at: stamp() });
          return save(data);
        }
        if (!exists) return true;
        data.externalFavs = data.externalFavs.filter((x) => resolveId(x.id) !== target);
        return save(data);
      }

      function setModuleFollow(id, on, version, author) {
        if (!isValidId(id)) return false;
        const data = editable();
        const target = resolveId(id);
        const index = data.following.findIndex((x) => resolveId(x.id) === target);
        if (on) {
          const nextVersion = normalizeVersion(version);
          const nextAuthor = normalizeAuthor(author);
          if (index >= 0) {
            // 已关注时仅补全缺失信息，不把更新版本误当已读。
            const item = data.following[index];
            const merged = {
              ...item,
              version: item.version || nextVersion,
              author: item.author || nextAuthor,
            };
            if (merged.version === item.version && merged.author === item.author) return true;
            data.following[index] = merged;
            return save(data);
          }
          if (data.following.length >= LIMITS.following) return false;
          data.following.unshift({ id, version: nextVersion, author: nextAuthor, at: stamp() });
          return save(data);
        }
        if (index < 0) return true;
        data.following = data.following.filter((x) => resolveId(x.id) !== target);
        return save(data);
      }

      function confirmModuleVersion(id, version) {
        if (!isValidId(id)) return false;
        const nextVersion = normalizeVersion(version);
        if (!nextVersion) return false;
        const data = editable();
        const target = resolveId(id);
        const item = data.following.find((x) => resolveId(x.id) === target);
        if (!item) return false;
        if (compareVersion(item.version) === compareVersion(nextVersion) && item.version === nextVersion) return true;
        item.version = nextVersion;
        item.at = stamp();
        return save(data);
      }

      function setAuthorFollow(name, on) {
        const clean = normalizeAuthor(name);
        const keyName = authorKey(clean);
        if (!clean || !keyName) return false;
        const data = editable();
        const index = data.authors.findIndex((x) => authorKey(x.name) === keyName);
        if (on) {
          if (index >= 0) return true;
          if (data.authors.length >= LIMITS.authors) return false;
          data.authors.unshift({ name: clean, at: stamp() });
          return save(data);
        }
        if (index < 0) return true;
        data.authors.splice(index, 1);
        return save(data);
      }

      function addHistory(id, meta = {}) {
        if (!isValidId(id)) return false;
        const data = editable();
        data.history = data.history.filter((x) => x.id !== id);
        data.history.unshift({
          id,
          version: normalizeVersion(meta.version),
          author: normalizeAuthor(meta.author),
          at: stamp(),
        });
        return save(data);
      }

      function clearHistory() {
        const data = editable();
        if (!data.history.length) return true;
        data.history = [];
        return save(data);
      }

      function pendingUpdate(id) {
        if (!isValidId(id) || !versionOf) return null;
        const target = resolveId(id);
        const item = load().following.find((x) => x.id === target);
        if (!item) return null;
        let current = '';
        try { current = normalizeVersion(versionOf(target)); } catch (_) { current = ''; }
        if (!current) return null;
        const from = compareVersion(item.version);
        const to = compareVersion(current);
        if (!from || !to || from === to) return null;
        return { from: item.version, to: current };
      }

      function snapshot() {
        return cloneData(load());
      }

      return {
        enabled: true,
        uid,
        has,
        follows,
        followsAuthor,
        ids,
        originalId,
        snapshot,
        addHistory,
        confirmModuleVersion,
        setExternalFav,
        setModuleFollow,
        setAuthorFollow,
        clearHistory,
        followingVersion,
        pendingUpdate,
        updatesDetail,
      };
    }

    return { forUser };
  }

  const api = {
    limits: LIMITS,
    storagePrefix: STORAGE_PREFIX,
    isValidId,
    isValidUid,
    normalizeAuthor,
    create: createShelf,
    forUser: (uid, options) => createShelf().forUser(uid, options),
  };

  if (root) root.KolaShelf = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
