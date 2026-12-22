// KolaFlow 个人空间数据层（纯本地、按已验证 UID 隔离）。
// 只存稳定 ID、作者署名、版本号与时间；不保存任何登录凭据、链接或云端偏好。
// 自研收藏继续沿用原有 favs 云偏好，这里不重复落盘。
(function (root) {
  'use strict';

  const STORAGE_PREFIX = 'kola-shelf-v1:';
  const UID_RE = /^[A-Za-z0-9_-]{1,64}$/;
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
      let memoRaw = null;
      let memo = null;
      function load() {
        const raw = readRaw(storageOf(), key);
        if (!raw) return emptyData();
        if (memo && memoRaw === raw) return cloneData(memo);
        try {
          let parsed = normalizeData(JSON.parse(raw));
          // 仅在内存中解析已有别名，未映射的记录原样保留。用户操作时再保存。
          if (typeof userOptions.resolveId === 'function') {
            for (const list of [parsed.externalFavs, parsed.following, parsed.history]) {
              for (const item of list) {
                const id = userOptions.resolveId(item.id);
                if (isValidId(id)) item.id = id;
              }
            }
            parsed = normalizeData(parsed);
          }
          memoRaw = raw;
          memo = parsed;
          return cloneData(parsed);
        } catch (_) {
          return emptyData();
        }
      }

      function save(data) {
        // 写前再次裁剪，避免异常调用写入超限数据。
        const clean = normalizeData(data);
        const raw = JSON.stringify({ v: 1, ...clean });
        const ok = writeRaw(storageOf(), key, raw);
        if (ok) {
          memoRaw = raw;
          memo = cloneData(clean);
        }
        return ok;
      }

      function has(id) {
        if (!isValidId(id)) return false;
        return load().externalFavs.some((x) => x.id === id);
      }

      function follows(id) {
        if (!isValidId(id)) return false;
        return load().following.some((x) => x.id === id);
      }

      function followsAuthor(name) {
        const want = authorKey(name);
        if (!want) return false;
        return load().authors.some((x) => authorKey(x.name) === want);
      }

      function followingVersion(id) {
        if (!isValidId(id)) return '';
        const found = load().following.find((x) => x.id === id);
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
        const data = load();
        const exists = data.externalFavs.some((x) => x.id === id);
        if (on) {
          if (exists) return true;
          if (data.externalFavs.length >= LIMITS.externalFavs) return false;
          data.externalFavs.unshift({ id, at: stamp() });
          return save(data);
        }
        if (!exists) return true;
        data.externalFavs = data.externalFavs.filter((x) => x.id !== id);
        return save(data);
      }

      function setModuleFollow(id, on, version, author) {
        if (!isValidId(id)) return false;
        const data = load();
        const index = data.following.findIndex((x) => x.id === id);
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
        data.following.splice(index, 1);
        return save(data);
      }

      function confirmModuleVersion(id, version) {
        if (!isValidId(id)) return false;
        const nextVersion = normalizeVersion(version);
        if (!nextVersion) return false;
        const data = load();
        const item = data.following.find((x) => x.id === id);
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
        const data = load();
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
        const data = load();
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
        const data = load();
        if (!data.history.length) return true;
        data.history = [];
        return save(data);
      }

      function pendingUpdate(id) {
        if (!isValidId(id) || !versionOf) return null;
        const item = load().following.find((x) => x.id === id);
        if (!item) return null;
        let current = '';
        try { current = normalizeVersion(versionOf(id)); } catch (_) { current = ''; }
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
