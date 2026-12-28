(() => {
  'use strict';

  // 纯逻辑目录核心：不读写 DOM、不发网络请求、不依赖外部库。
  // 外部模块只保留白名单字段，渲染端仍应使用文本转义。
  const SOURCE = 'zhiaon';
  const ID_PREFIX = SOURCE + ':';
  const RAW_URL_PATTERN = /^https:\/\/son\.zhiaon\.top\/m\/([A-Za-z0-9._~-]+)\.sgmodule$/;
  const ID_PATTERN = /^(?!kolaflow:)[a-z0-9][a-z0-9-]{0,47}:[A-Za-z0-9._~-]+$/;
  const UTC_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
  const SECTION_LINE_PATTERN = /^\[([A-Za-z][A-Za-z0-9 _-]{0,48})\]$/;
  const MAX_TAGS = 32;
  const MAX_CONFIG_LENGTH = 100000;
  const CONFIG_NOTE = '只核对声明，不执行脚本，未验证安全性。';
  // 控制字符与双向排版字符在多数服务器/终端中不可见，统一清洗。
  const INVISIBLE_CONTROL_PATTERN =
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
  // App 的受控别名只来自明确锚定，不根据外部文案猜测。
  const APP_ANCHOR_ALIASES = Object.freeze({
    mtproto: ['Telegram'],
    xiaohongshu: ['小红书', 'xhs'],
    tieba: ['百度贴吧', '贴吧'],
    caiyun: ['彩云天气']
  });
  const APP_SUFFIX_PATTERN = /(?:去广告版?|广告拦截|广告过滤|净广告)$/i;
  const GENERIC_APP_NAME_PATTERN = /(?:拦截器|规则集?|过滤器|脚本|工具)$/;

  function readField(obj, key) {
    if (!obj || typeof obj !== 'object') return undefined;
    try { return obj[key]; } catch (_) { return undefined; }
  }

  function readString(obj, key) {
    const value = readField(obj, key);
    return typeof value === 'string' ? value : '';
  }

  function cleanText(value, maxLength = 20000) {
    let text;
    if (typeof value === 'string') text = value;
    else if (typeof value === 'number' && Number.isFinite(value)) text = String(value);
    else if (typeof value === 'boolean') text = String(value);
    else return '';
    text = text.replace(INVISIBLE_CONTROL_PATTERN, '');
    // 用户输入按纯文本存储，不预转义；渲染端必须自行做输出转义。
    if (text.length > maxLength) text = text.slice(0, maxLength);
    return text.trim();
  }

  function validUtcDate(value) {
    if (typeof value !== 'string' || !UTC_DATE_PATTERN.test(value)) return '';
    const time = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(time)) return '';
    return new Date(time).toISOString().slice(0, 10) === value ? value : '';
  }

  // 只接受严格的 son.zhiaon.top 原始地址；查询、片段、凭据、端口和路径绕过一律拒绝。
  function slugFromRawUrl(value) {
    if (typeof value !== 'string') return '';
    const matched = RAW_URL_PATTERN.exec(value.trim());
    return matched ? matched[1] : '';
  }

  function readCategory(obj) {
    const raw = readField(obj, 'category');
    if (typeof raw === 'string') return cleanText(raw, 120);
    if (raw && typeof raw === 'object' && typeof readField(raw, 'name') === 'string') {
      return cleanText(readField(raw, 'name'), 120);
    }
    return '';
  }

  function normalizeTags(value) {
    let list = [];
    if (Array.isArray(value)) list = value;
    else if (typeof value === 'string') list = value.split(/[,，]/);
    const out = [];
    const seen = new Set();
    for (const item of list) {
      const tag = cleanText(item, 80);
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
      if (out.length >= MAX_TAGS) break;
    }
    return out;
  }

  const MAX_ALIAS_DEPTH = 8;
  const OPTIONAL_META_FILES = Object.freeze(['aliases.json', 'provenance.json', 'module-icons.json']);
  const TRUSTED_ICON_HOSTS = new Set([
    'raw.githubusercontent.com',
    'is1-ssl.mzstatic.com',
    'avatars.githubusercontent.com',
    'cdn.jsdelivr.net',
    'fastly.jsdelivr.net',
    'gcore.jsdelivr.net'
  ]);
  const ALLOWED_ICON_IDS = new Set([
    'shield-lock', 'sparkles', 'key', 'lock', 'player-play', 'device-tv', 'code', 'plug',
    'brand-apple', 'message-circle', 'book', 'world', 'arrows-sort', 'wifi', 'activity',
    'server', 'chart-bar', 'database', 'wallet', 'credit-card', 'brand-telegram',
    'brand-github', 'brand-x', 'device-mobile', 'device-desktop', 'cloud-download',
    'file-download', 'settings', 'package', 'tag', 'star'
  ]);
  const ALLOWED_ICON_TONES = new Set(['teal', 'blue', 'green', 'amber', 'plum']);
  const PROVENANCE_STATUSES = new Set([
    'verified',
    'verified-author',
    'aggregate',
    'native',
    'converted-verified',
    'converted-hold',
    'unverified',
    'unknown'
  ]);

  function normalizeProvenanceStatus(value) {
    return typeof value === 'string' && PROVENANCE_STATUSES.has(value) ? value : 'unknown';
  }

  function resolveProvenanceStatus(provenance, item) {
    if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) return 'unknown';
    const overrides = provenance.moduleOverrides;
    if (overrides && typeof overrides === 'object' && !Array.isArray(overrides) && hasOwn(overrides, item.id)) {
      return normalizeProvenanceStatus(readString(overrides[item.id], 'provenanceStatus'));
    }
    const sources = provenance.sources;
    if (sources && typeof sources === 'object' && !Array.isArray(sources) && hasOwn(sources, item.source)) {
      return normalizeProvenanceStatus(readString(sources[item.source], 'provenanceStatus'));
    }
    return 'unknown';
  }

  // 模块图标仅接受可信 HTTPS 图床：拒绝凭据、端口、控制字符与路径穿越。
  function isTrustedIconUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 512) return false;
    if (rawUrl !== rawUrl.trim()) return false;
    if (UNSAFE_RELEASE_URL_CHAR_PATTERN.test(rawUrl) || /[\s\\]/.test(rawUrl)) return false;
    if (/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(rawUrl)) return false;
    const match = /^https:\/\/([^/?#]+)(\/[^?#]*)?(?:\?[^#]*)?(?:#.*)?$/.exec(rawUrl);
    if (!match) return false;
    const authority = match[1];
    if (authority.includes('@') || authority.includes(':')) return false;
    if (!TRUSTED_ICON_HOSTS.has(authority.toLowerCase())) return false;
    const path = match[2] || '';
    return path.length > 1;
  }

  // 无图标映射时的确定性语义图标兜底，绝不回退到单字字母占位。
  function defaultSemanticIcon(item) {
    const source = item && typeof item === 'object' ? item : {};
    const catId = String(source.categoryId || '').toLowerCase();
    const cat = String(source.category || '').toLowerCase();
    const caps = (Array.isArray(source.capabilities) ? source.capabilities : []).map(v => String(v).toLowerCase());
    const tags = (Array.isArray(source.tags) ? source.tags : []).map(v => String(v).toLowerCase());
    const name = String(source.name || '').toLowerCase();
    const scope = catId + ' ' + cat;
    if (/adblock|广告|去广告/.test(scope)) return { iconId: 'shield-lock', iconTone: 'green' };
    if (/purify|净化/.test(scope)) return { iconId: 'sparkles', iconTone: 'teal' };
    if (/解锁|unlock/.test(scope)) return { iconId: 'key', iconTone: 'amber' };
    if (/流媒体|stream/.test(scope)) return { iconId: 'player-play', iconTone: 'plum' };
    if (/apple|苹果/.test(scope)) return { iconId: 'brand-apple', iconTone: 'blue' };
    if (/字幕|翻译|translat/.test(scope)) return { iconId: 'message-circle', iconTone: 'blue' };
    if (/privacy|隐私/.test(scope)) return { iconId: 'lock', iconTone: 'teal' };
    if (/network|网络优化|规则分流/.test(scope)) return { iconId: 'world', iconTone: 'plum' };
    if (caps.includes('panel') || /panel|面板/.test(scope)) return { iconId: 'chart-bar', iconTone: 'blue' };
    if (caps.includes('script') || /enhance|功能增强/.test(scope)) return { iconId: 'code', iconTone: 'teal' };
    if (/广告|去广告|adblock|adguard/.test(name) || tags.some(t => /广告|adblock|去广告/.test(t))) return { iconId: 'shield-lock', iconTone: 'green' };
    if (/解锁|会员|vip/.test(name)) return { iconId: 'key', iconTone: 'amber' };
    if (/面板|panel/.test(name)) return { iconId: 'chart-bar', iconTone: 'blue' };
    if (/字幕|翻译|translat/.test(name)) return { iconId: 'message-circle', iconTone: 'blue' };
    if (/网络|wifi|dns|代理/.test(name)) return { iconId: 'wifi', iconTone: 'blue' };
    if (/脚本|script/.test(name)) return { iconId: 'code', iconTone: 'teal' };
    return { iconId: 'package', iconTone: 'teal' };
  }

  function iconEntryFor(item, iconsMap) {
    if (!iconsMap || typeof iconsMap !== 'object' || Array.isArray(iconsMap)) return null;
    const id = item && typeof item.id === 'string' ? item.id : '';
    if (!id || !hasOwn(iconsMap, id)) return null;
    const entry = iconsMap[id];
    return entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : null;
  }

  // 图标解析优先级：映射条目 > 条目自带字段 > 确定性语义兜底；任何非法值都被丢弃。
  function resolveModuleIcon(item, iconsMap) {
    const source = item && typeof item === 'object' ? item : {};
    const fallback = defaultSemanticIcon(source);
    const entry = iconEntryFor(source, iconsMap);
    const entryUrl = entry && typeof entry.u === 'string' && isTrustedIconUrl(entry.u) ? entry.u : '';
    const ownUrl = typeof source.icon === 'string' && isTrustedIconUrl(source.icon) ? source.icon : '';
    const icon = entryUrl || ownUrl;
    const entryId = entry && typeof entry.i === 'string' && ALLOWED_ICON_IDS.has(entry.i) ? entry.i : '';
    const ownId = typeof source.iconId === 'string' && ALLOWED_ICON_IDS.has(source.iconId) ? source.iconId : '';
    const iconId = entryId || ownId || fallback.iconId;
    const entryTone = entry && typeof entry.t === 'string' && ALLOWED_ICON_TONES.has(entry.t) ? entry.t : '';
    const ownTone = typeof source.iconTone === 'string' && ALLOWED_ICON_TONES.has(source.iconTone) ? source.iconTone : '';
    const iconTone = entryTone || ownTone || fallback.iconTone;
    return { icon, iconId, iconTone };
  }

  // 将 module-icons.json 的图标表挂载到外部目录条目；缺失条目回落语义图标。
  function attachModuleIcons(list, iconsDoc) {
    if (!Array.isArray(list)) return list;
    const icons = iconsDoc && typeof iconsDoc === 'object' && !Array.isArray(iconsDoc) &&
      iconsDoc.icons && typeof iconsDoc.icons === 'object' && !Array.isArray(iconsDoc.icons)
      ? iconsDoc.icons : null;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const resolved = resolveModuleIcon({ ...item, icon: '', iconId: '', iconTone: '' }, icons);
      if (resolved.icon) item.icon = resolved.icon;
      else delete item.icon;
      item.iconId = resolved.iconId;
      item.iconTone = resolved.iconTone;
    }
    return list;
  }

  // 版本固定的索引可以折叠尚在分片中的旧条目。静态索引仍以存活 ID 为准。
  function attachModuleAliases(rawAliases, byId, revoked, pinned) {
    const folded = new Map();
    if (!rawAliases || typeof rawAliases !== 'object' || Array.isArray(rawAliases)) return folded;
    const valid = id => typeof id === 'string' && ID_PATTERN.test(id) && !id.startsWith(ID_PREFIX) && !revoked.has(id);
    // 先沿整条链找终点。中间 ID 即使仍有分片，也不能截断环或绕过墓碑。
    function resolve(alias) {
      const visited = new Set();
      let current = alias;
      while (hasOwn(rawAliases, current)) {
        if (!pinned && byId.has(current)) break;
        if (visited.size >= MAX_ALIAS_DEPTH || visited.has(current)) return null;
        visited.add(current);
        current = rawAliases[current];
        if (!valid(current)) return null;
      }
      return byId.get(current);
    }
    for (const alias of Object.keys(rawAliases)) {
      if (!valid(alias) || (!pinned && byId.has(alias))) continue;
      const targetItem = resolve(alias);
      if (!targetItem) continue;
      if (!targetItem.moduleAliases) targetItem.moduleAliases = [];
      targetItem.moduleAliases.push(alias);
      folded.set(alias, targetItem);
    }
    return folded;
  }

  // 仅在进入目录、搜索或读取收藏时加载。各分片按索引顺序合并，失败时不发布半份目录。
  async function loadCatalog(get) {
    const index = await get('/catalog/index');
    if (index?.schemaVersion !== 1 || !Array.isArray(index.shards)) throw Error('invalid index');
    const digest = index.manifestDigest;
    if (digest && (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(index.generation))) throw Error('invalid version');
    const labels = new Map((index.categories || []).map(c => [c.id, c.label]));
    const entries = index.shards.filter(s => s.sourceType !== 'official' && s.count !== 0);
    const HEX64 = /^[a-f0-9]{64}$/;
    if (index.bundleSha256 != null && index.bundleSha256 !== '' && !HEX64.test(index.bundleSha256)) {
      throw Error('invalid bundle digest');
    }
    const hasBundle = Boolean(digest && HEX64.test(index.bundleSha256 || ''));
    const hasMetaBundle = Boolean(hasBundle && HEX64.test(index.metaBundleSha256 || ''));
    let metaBundlePromise = null;
    const pages = [];
    if (hasBundle) {
      const bundlePromise = get('/catalog/bundle?digest=' + digest, index.bundleSha256);
      if (hasMetaBundle) {
        metaBundlePromise = get('/catalog/meta-bundle?digest=' + digest, index.metaBundleSha256).catch(() => null);
      }
      const bundle = await bundlePromise;
      if (bundle?.v !== 1 || !Array.isArray(bundle.shards) || bundle.shards.length !== entries.length) {
        throw Error('invalid bundle');
      }
      for (let i = 0; i < entries.length; i++) {
        const { sourceId, part, count } = entries[i];
        if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(sourceId) ||
            (part != null && (!Number.isSafeInteger(part) || part < 1))) throw Error('invalid source');
        const page = bundle.shards[i];
        const fields = page?.fields;
        const rows = page?.rows;
        if (!page || (page.v != null && page.v !== 1) || page.sourceId !== sourceId || (page.part ?? null) !== (part ?? null) ||
            !Array.isArray(fields) || !Array.isArray(rows) || rows.length !== count ||
            new Set(fields).size !== fields.length) {
          throw Error('invalid shard');
        }
        pages[i] = rows.map(row => {
          if (!Array.isArray(row) || row.length !== fields.length) throw Error('invalid row');
          const item = Object.fromEntries(fields.map((field, j) => [field, row[j]]));
          if (item.sourceId !== sourceId || item.reviewStatus !== 'approved' || item.status === 'removed') {
            throw Error('invalid entry');
          }
          delete item.legacyIds;
          item.category = labels.get(item.categoryId) || item.rawCategory || item.category;
          return item;
        });
      }
    } else {
      let next = 0;
      async function read() {
        while (next < entries.length) {
          const i = next++;
          const { sourceId, part, count, sha256 } = entries[i];
          if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(sourceId) ||
              (part != null && (!Number.isSafeInteger(part) || part < 1))) throw Error('invalid source');
          const url = '/catalog/sources/' + sourceId + (part ? '?part=' + part : '') +
            (digest ? (part ? '&' : '?') + 'digest=' + digest : '');
          if (digest && !HEX64.test(sha256 || '')) throw Error('invalid shard digest');
          const page = await get(url, digest ? sha256 : undefined);
          const { fields, rows } = page;
          if (page.v !== 1 || page.sourceId !== sourceId || !Array.isArray(fields) ||
              !Array.isArray(rows) || rows.length !== count || new Set(fields).size !== fields.length) {
            throw Error('invalid shard');
          }
          pages[i] = rows.map(row => {
            if (!Array.isArray(row) || row.length !== fields.length) throw Error('invalid row');
            const item = Object.fromEntries(fields.map((field, j) => [field, row[j]]));
            if (item.sourceId !== sourceId || item.reviewStatus !== 'approved' || item.status === 'removed') {
              throw Error('invalid entry');
            }
            delete item.legacyIds;
            item.category = labels.get(item.categoryId) || item.rawCategory || item.category;
            return item;
          });
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, entries.length) }, read));
    }
    let list = normalizeExternalModules(pages.flat());
    let iconsDoc = null;
    if (!list.length || list.some(x => !x.id || x.source === SOURCE)) throw Error('invalid catalog');
    const tombstones = index.revokedModuleIds ?? [];
    if (!Array.isArray(tombstones) || tombstones.some(id => typeof id !== 'string' || !ID_PATTERN.test(id))) {
      throw Error('invalid revoked module IDs');
    }
    const revoked = new Set(tombstones);
    list = list.filter(item => !revoked.has(item.id));
    const byId = new Map(list.map(x => [x.id, x]));
    const folded = attachModuleAliases(index.moduleAliases, byId, revoked, Boolean(digest));
    list = list.filter(item => !folded.has(item.id));
    for (const [alias, id] of Object.entries(index.legacyAliases || {})) {
      if (revoked.has(alias) || revoked.has(id)) continue;
      const target = folded.get(id) || byId.get(id);
      if (!/^zhiaon:[A-Za-z0-9._~-]+$/.test(alias) || !target) throw Error('invalid alias');
      (target.legacyIds ||= []).push(alias);
    }
    if (digest) {
      // Optional feed is independently atomic; a failed feed must not veto valid modules.
      const isPlainObject = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));
      const files=['status.json','changelog.json','authors.json','module-notes.json','dead-links.json'];
      let coreMeta = null;
      const optionalMeta = {};
      let metaFromBundle = false;
      if (metaBundlePromise) {
        const metaBundle = await metaBundlePromise;
        if (metaBundle?.v === 1 && isPlainObject(metaBundle.files) &&
            files.every(file => isPlainObject(metaBundle.files[file]))) {
          coreMeta = Object.fromEntries(files.map(file => [file, metaBundle.files[file]]));
          for (const file of OPTIONAL_META_FILES) {
            if (isPlainObject(metaBundle.files[file])) {
              optionalMeta[file] = metaBundle.files[file];
            }
          }
          metaFromBundle = true;
        }
      }
      if (!metaFromBundle) {
        try {
          const meta=await Promise.all(files.map(file=>{
            const expected=index.metaFiles?.[file];
            if(!HEX64.test(expected||''))throw Error('missing meta digest');
            return get('/catalog/meta/'+file+'?digest='+digest,expected);
          }));
          coreMeta = Object.fromEntries(files.map((f,i)=>[f,meta[i]]));
        } catch (_) {
          Object.defineProperty(list,'catalogMetaUnavailable',{value:true});
        }
        // aliases.json / provenance.json are strictly optional and must never flip catalogMetaUnavailable.
        await Promise.all(OPTIONAL_META_FILES.map(async (file) => {
          const expected = index.metaFiles?.[file];
          if (!HEX64.test(expected || '')) return;
          try {
            optionalMeta[file] = await get('/catalog/meta/' + file + '?digest=' + digest, expected);
          } catch (_) {
            /* ignore absent/failed optional metadata */
          }
        }));
      }
      iconsDoc = optionalMeta['module-icons.json'] || null;
      const provenance = optionalMeta['provenance.json'];
      if (provenance && typeof provenance === 'object' && !Array.isArray(provenance)) {
        for (const item of list) {
          item.provenanceStatus = resolveProvenanceStatus(provenance, item);
        }
      }
      // The pinned authorization policy remains available even if a separate
      // optional provenance request times out.
      const held = index.heldModuleIds ?? [];
      if (!Array.isArray(held) || held.some(id => typeof id !== 'string' || !ID_PATTERN.test(id))) {
        throw Error('invalid held module IDs');
      }
      for (const id of held) {
        const item = byId.get(id);
        if (item) item.provenanceStatus = 'converted-hold';
      }
      if (coreMeta) {
        Object.defineProperty(list, 'catalogMeta', { value: { ...coreMeta, ...optionalMeta } });
      }
      const latest=await get('/catalog/version');
      if(latest.manifestDigest!==digest||latest.generation!==index.generation)throw Error('catalog generation changed');
    }
    attachModuleIcons(list, iconsDoc);
    Object.defineProperty(list,'catalogVersion',{value:{manifestDigest:digest||null,generation:index.generation||0,snapshotVersion:index.snapshotVersion}});
    return list;
  }

  // 非全局正则：避免 .test() 维护 lastIndex 状态。
  const UNSAFE_RELEASE_URL_CHAR_PATTERN =
    /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
  const GITHUB_RELEASE_URL_PATTERN =
    /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/releases\/latest\/download\/([^/?#\s\\]+)$/;

  function isTrustedExternalRawUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl) return false;
    if (/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(rawUrl)) return false;
    if (/^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[^/?#\s]+\/[^?#\s\\]+$/i.test(rawUrl)) {
      return true;
    }
    if (UNSAFE_RELEASE_URL_CHAR_PATTERN.test(rawUrl) || /%(?:25|00|2e|2f|5c)/i.test(rawUrl)) {
      return false;
    }
    const match = GITHUB_RELEASE_URL_PATTERN.exec(rawUrl);
    if (!match) return false;
    const asset = match[1];
    return asset.length > '.sgmodule'.length && asset.toLowerCase().endsWith('.sgmodule');
  }

  function normalizeExternalModules(list, { fromCache = false } = {}) {
    const input = Array.isArray(list) ? list : [];
    const records = [];
    for (const raw of input) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;

      const rawUrlValue = readField(raw, 'rawUrl');
      const rawUrl = typeof rawUrlValue === 'string' ? rawUrlValue.trim() : '';
      const slug = slugFromRawUrl(rawUrl);
      const explicitValue = readField(raw, 'id');
      const explicitId = typeof explicitValue === 'string' ? explicitValue.trim() : '';
      const explicitPresent = explicitValue !== undefined && explicitValue !== null &&
        !(typeof explicitValue === 'string' && !explicitId);

      const source = readString(raw, 'sourceId') || readString(raw, 'source');
      const modern = !slug && source && source !== SOURCE;
      const key = modern ? explicitId : slug && ID_PREFIX + slug;
      const trusted = modern
        ? ID_PATTERN.test(key) && key.split(':')[0] === source &&
          isTrustedExternalRawUrl(rawUrl) &&
          readField(raw, 'reviewStatus') === 'approved' && readField(raw, 'status') !== 'removed'
        : Boolean(slug) && (!explicitPresent || explicitId === key);

      const descriptionValue = readField(raw, 'description');
      const descValue = descriptionValue === undefined || descriptionValue === null
        ? readField(raw, 'desc') : descriptionValue;
      const statusValue = readField(raw, 'status');
      const firstSeen = validUtcDate(readField(raw, 'firstSeenAt'));
      const published = validUtcDate(readField(raw, 'publishedAt'));

      const out = {};
      if (trusted) {
        out.id = key;
        out.rawUrl = rawUrl;
      }
      out.source = modern && trusted ? source : SOURCE;
      if (modern && trusted) {
        out.sourceName = cleanText(readField(raw, 'sourceName'), 200);
        out.reviewStatus = readField(raw, 'reviewStatus');
        const aliases = readField(raw, 'legacyIds');
        if (Array.isArray(aliases)) out.legacyIds = aliases.filter(id => typeof id === 'string' && /^zhiaon:[A-Za-z0-9._~-]+$/.test(id));
        if (fromCache && hasOwn(raw, 'provenanceStatus')) {
          out.provenanceStatus = normalizeProvenanceStatus(readString(raw, 'provenanceStatus'));
        }
      }
      out.name = cleanText(readField(raw, 'name'), 500);
      out.description = cleanText(descValue, 20000);
      out.author = cleanText(readField(raw, 'author'), 500);
      out.avatarOwner = cleanText(readField(raw, 'avatarOwner'), 200);
      out.category = readCategory(raw);
      out.version = cleanText(readField(raw, 'version'), 100);
      out.updatedAt = cleanText(readField(raw, 'updatedAt'), 64);
      out.sourceCommittedAt = cleanText(readField(raw, 'sourceCommittedAt'), 64);
      out.blobSha = cleanText(readField(raw, 'blobSha'), 80);
      out.tags = normalizeTags(readField(raw, 'tags'));
      const rawRiskFlags = normalizeRiskFlags(readField(raw, 'riskFlags'));
      if (rawRiskFlags.length) out.riskFlags = rawRiskFlags;
      out.status = statusValue === 'deprecated' || statusValue === 'removed' ? statusValue : 'active';
      out.releaseChannel = readField(raw, 'releaseChannel') === 'beta' ? 'beta' : 'stable';
      if (readField(raw, 'experimental') === true) out.experimental = true;
      if (firstSeen) out.firstSeenAt = firstSeen;
      if (published) out.publishedAt = published;
      if (fromCache) {
        // IndexedDB 暖启动沿用已挂载图标，并重新按可信白名单校验。
        const cachedIcon = readField(raw, 'icon');
        if (typeof cachedIcon === 'string' && isTrustedIconUrl(cachedIcon)) out.icon = cachedIcon;
        const cachedIconId = readField(raw, 'iconId');
        if (typeof cachedIconId === 'string' && ALLOWED_ICON_IDS.has(cachedIconId)) out.iconId = cachedIconId;
        const cachedIconTone = readField(raw, 'iconTone');
        if (typeof cachedIconTone === 'string' && ALLOWED_ICON_TONES.has(cachedIconTone)) out.iconTone = cachedIconTone;
      }

      records.push({ out, key, trusted });
    }

    // 同一稳定 id 重复出现时无法唯一归属，全部撤掉身份与可安装地址。
    const counts = new Map();
    for (const record of records) {
      if (!record.key) continue;
      const id = record.key;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    for (const record of records) {
      if (!record.trusted) continue;
      if ((counts.get(record.key) || 0) > 1) {
        delete record.out.id;
        delete record.out.rawUrl;
      }
    }
    const normalized = records.map((record) => record.out);
    if (fromCache) {
      const byId = new Map(normalized.filter(item => item.id).map(item => [item.id, item]));
      const aliases = Object.create(null);
      for (const raw of input) {
        if (!Array.isArray(raw?.moduleAliases) || !byId.has(raw.id)) continue;
        for (const alias of raw.moduleAliases) {
          if (typeof alias === 'string') aliases[alias] = hasOwn(aliases, alias) ? null : raw.id;
        }
      }
      attachModuleAliases(aliases, byId, new Set(), false);
    }
    return normalized;
  }

  function moduleAbilities(module) {
    if (!module || typeof module !== 'object') return null;
    const raw = readField(module, 'abilities');
    if (!Array.isArray(raw)) return null;
    const out = [];
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) out.push(item.trim());
    }
    return out;
  }

  function hasOwn(obj, key) {
    return Boolean(obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key));
  }

  function facts(module) {
    if (!module || typeof module !== 'object') {
      return { mitm: 'MITM 待核对', script: '脚本待核对', params: '参数待核对' };
    }
    const abilities = moduleAbilities(module);

    let mitmValue = readString(module, 'mitm').trim();
    mitmValue = mitmValue.replace(/^MITM\s*/i, '').trim();
    let mitm = 'MITM 待核对';
    if (mitmValue) {
      if (mitmValue === '需要' || mitmValue === '不需要' || mitmValue === '不涉及') {
        mitm = 'MITM ' + mitmValue;
      } else if (/^(?:可选|部分)/.test(mitmValue)) {
        mitm = 'MITM ' + mitmValue;
      } else if (/(?:待核对|未知)/.test(mitmValue)) {
        mitm = 'MITM 待核对';
      } else {
        mitm = 'MITM ' + mitmValue;
      }
    }

    const scriptValue = readField(module, 'script');
    const scriptAbility = Boolean(abilities && abilities.some((item) => item.toLowerCase() === 'script'));
    let script;
    if (scriptAbility || (typeof scriptValue === 'string' && scriptValue.trim()) ||
        (scriptValue && typeof scriptValue === 'object' && !Array.isArray(scriptValue))) {
      script = '含脚本';
    } else if (hasOwn(module, 'script') || abilities !== null) {
      script = '不含脚本';
    } else {
      script = '脚本待核对';
    }

    let params;
    if (abilities && abilities.includes('可配参数')) {
      params = '可配参数';
    } else if (readField(module, 'params') === true) {
      params = '可配参数';
    } else if (abilities !== null || hasOwn(module, 'params')) {
      params = '无可配参数';
    } else {
      params = '参数待核对';
    }

    return { mitm, script, params };
  }

  function normalizeText(value) {
    let text = value === undefined || value === null ? '' : String(value);
    try { text = text.normalize('NFKC'); } catch (_) { /* 旧环境无 normalize */ }
    return text.toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  }

  // 去掉“无需 MITM”“未含脚本”等否定声明，避免正面关键词误命中否定文案。
  function stripNegatedMitm(text) {
    return text.replace(
      /(?:无需|无须|不需要|不需|不支持|不开启|不依赖|不使用|不含|不包含|未包含|未含|不用|不涉及|无法|免除|免|关闭|关掉|无)\s*(?:开启|启用|使用|任何|依赖)?\s*mitm(?:\s*[- ]?free)?|(?:no|without)\s+mitm/g,
      ' '
    ).replace(/\s+/g, ' ').trim();
  }

  function stripNegatedScript(text) {
    return text.replace(/(?:无需|无须|不需要|不需|不支持|不用|不运行|不使用|不含|不包含|未包含|未含|无)\s*(?:运行|使用|包含)?\s*脚本/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function stripNegatedParams(text) {
    return text.replace(/(?:无需|无须|不需要|不需|不含|不包含|未包含|未含|无)\s*(?:可配|配置|可调)?\s*参数/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function sanitizeSearchText(value) {
    return stripNegatedParams(stripNegatedScript(stripNegatedMitm(normalizeText(value))));
  }

  // 否定条件支持“否定词 + 能力”和“能力 + 否定词”两种词序，并忽略“的/模块/版本”等填充词。
  const NEGATION_WORDS = '不需要|无需|无须|不需|不支持|不开启|不依赖|不使用|不用|不含|不包含|未包含|未含|不涉及|不运行|免|无|关闭|关掉';
  const QUERY_STOP_WORDS = new Set(['的', '了', '吗', '呢', '模块', '版本', '应用', '插件']);

  function parseQuery(query) {
    let text = normalizeText(query);
    if (!text) return { empty: true, tokens: [], mitmFree: false, scriptFree: false };
    let mitmFree = false;
    let scriptFree = false;
    const markMitm = () => { mitmFree = true; return ' '; };
    const markScript = () => { scriptFree = true; return ' '; };
    text = text.replace(new RegExp(`(?:${NEGATION_WORDS})\\s*(?:开启|启用|使用|依赖|包含)?\\s*mitm`, 'g'), markMitm);
    text = text.replace(new RegExp(`mitm\\s*(?:${NEGATION_WORDS})`, 'g'), markMitm);
    text = text.replace(new RegExp(`(?:${NEGATION_WORDS})\\s*(?:运行|使用|包含|配置)?\\s*脚本`, 'g'), markScript);
    text = text.replace(new RegExp(`脚本\\s*(?:${NEGATION_WORDS})`, 'g'), markScript);
    text = text.replace(/\s+/g, ' ').trim();
    // “不需要MITM的模块”去掉条件后残留“的模块”等连接词，不应成为必需 token。
    let tokens = text ? text.split(/[\s,，、;；]+/).filter(Boolean) : [];
    if (mitmFree || scriptFree || tokens.length > 1) {
      tokens = tokens
        .map((token) => token.replace(/^[的]+|[的]+$/g, ''))
        .filter((token) => token && !QUERY_STOP_WORDS.has(token));
    }
    return { empty: false, tokens, mitmFree, scriptFree };
  }

  function matchesTokens(text, tokens) {
    for (const token of tokens) {
      if (!text.includes(token)) return false;
    }
    return true;
  }

  function joinField(value) {
    if (Array.isArray(value)) {
      return value.filter((item) => typeof item === 'string').join(' ');
    }
    return typeof value === 'string' ? value : '';
  }

  function readKeywords(obj, key) {
    const raw = readField(obj, key);
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
  }

  function mitmIsPositive(module) {
    const abilities = moduleAbilities(module);
    if (abilities && abilities.some((item) => item.toLowerCase() === 'mitm')) return true;
    const raw = normalizeText(readString(module, 'mitm'));
    if (!raw) return false;
    return !/^(?:不需要|不涉及|无需|无须|免|无|未含|未包含|不含|关闭|关掉|不开启|不依赖|不使用|不用)/.test(raw);
  }

  // 结构化能力只在自研目录中可信；免 MITM 仅认明确“不需要”，可选/部分/未知一律不匹配。
  function ownCapabilities(module) {
    const abilities = moduleAbilities(module);
    const abilitySet = abilities
      ? new Set(abilities.map((item) => item.toLowerCase()))
      : null;
    const mitmRaw = normalizeText(readString(module, 'mitm').trim().replace(/^MITM\s*/i, ''));
    const mitmFree = !(abilitySet && abilitySet.has('mitm')) &&
      /^(?:不需要|无需|无须)(?:$|[\s（(])/.test(mitmRaw);

    const scriptValue = readField(module, 'script');
    const hasScript = Boolean(
      (abilitySet && abilitySet.has('script')) ||
      (typeof scriptValue === 'string' && scriptValue.trim()) ||
      (scriptValue && typeof scriptValue === 'object' && !Array.isArray(scriptValue))
    );
    const scriptFree = !hasScript && (hasOwn(module, 'script') || abilities !== null);
    return { mitmFree, scriptFree, hasScript };
  }

  function satisfiesConditions(cap, parsed) {
    if (!parsed.mitmFree && !parsed.scriptFree) return true;
    if (!cap) return false;
    if (parsed.mitmFree && !cap.mitmFree) return false;
    if (parsed.scriptFree && !cap.scriptFree) return false;
    return true;
  }

  function buildOwnSearchText(module) {
    const parts = [];
    const script = readString(module, 'script');
    const abilities = moduleAbilities(module);
    parts.push(
      readString(module, 'name'),
      readString(module, 'slug'),
      readString(module, 'desc'),
      readString(module, 'category'),
      joinField(readField(module, 'tag')),
      readString(module, 'author'),
      script,
      readString(module, 'feedbackLabel')
    );
    parts.push(...readKeywords(module, 'feedbackKeywords'));
    parts.push(...readKeywords(module, 'aliases'));

    if (abilities) {
      for (const ability of abilities) {
        const lower = ability.toLowerCase();
        if (lower === 'mitm') continue;
        if (lower === 'script') parts.push('含脚本 script');
        else if (lower === 'panel') parts.push('含面板 panel');
        else if (lower === 'rule') parts.push('规则 rule');
        else parts.push(ability);
      }
      if (abilities.includes('可配参数')) parts.push('可配参数');
    }
    if (script.trim()) parts.push('含脚本');

    parts.push('kolaflow 自研', '自研');
    // 自研模块的 MITM 只认真实字段与能力声明，描述里的“免 MITM”等不参与命中。
    let text = sanitizeSearchText(parts.join(' ')).replace(/\bmitm\b/g, ' ').replace(/\s+/g, ' ').trim();
    const rawMitm = readString(module, 'mitm').trim();
    if (mitmIsPositive(module)) {
      text = ('mitm ' + normalizeText(rawMitm) + ' ' + text).trim();
    } else if (rawMitm) {
      text = (normalizeText(rawMitm) + ' ' + text).trim();
    }
    return text;
  }

  function buildExternalSearchText(item, ownerRefs) {
    // 上游文本里的自研声明不作为可信能力来源，仅已核定的关联自研模块才补充说明。
    const rawText = [
      readString(item, 'name'),
      readString(item, 'description'),
      readString(item, 'author'),
      readString(item, 'category'),
      joinField(readField(item, 'tags'))
    ].join(' ').replace(/kolaflow\s*自研(?:版)?/gi, ' ');
    const parts = [rawText];
    for (const ref of ownerRefs || []) {
      const module = ref.module;
      parts.push(readString(module, 'name'));
      parts.push(...readKeywords(module, 'feedbackKeywords'));
      // 不再注入“自研”字样，避免搜索“自研”时把无关外部条目一并混入。
      parts.push(ref.relation === 'same' ? '外部同类版本' : '相关版本');
    }
    return sanitizeSearchText(parts.join(' '));
  }

  function validExternalRefs(module) {
    const raw = Array.isArray(readField(module, 'externalVersions'))
      ? readField(module, 'externalVersions') : [];
    const seen = new Set();
    const refs = [];
    for (const ref of raw) {
      if (!ref || typeof ref !== 'object') continue;
      const id = typeof readField(ref, 'id') === 'string' ? readField(ref, 'id').trim() : '';
      const relation = readField(ref, 'relation');
      if (!ID_PATTERN.test(id) || seen.has(id)) continue;
      if (relation !== 'same' && relation !== 'related') continue;
      seen.add(id);
      refs.push({ id, relation });
    }
    return refs;
  }

  function moduleName(value) {
    if (typeof value === 'string') return value;
    if (!value || typeof value !== 'object') return '';
    const name = readField(value, 'name');
    if (typeof name === 'string') return name;
    if (typeof name === 'number' && Number.isFinite(name)) return String(name);
    return '';
  }

  function createIndex(own, external) {
    const ownList = (Array.isArray(own) ? own : []).filter((item) => item && typeof item === 'object');
    const extList = (Array.isArray(external) ? external : []).filter((item) => item && typeof item === 'object');
    const collator = new Intl.Collator('zh-Hans-CN', { numeric: true });
    const compareName = (a, b) => collator.compare(moduleName(a), moduleName(b));
    const nameEntry = (value) => {
      const nameKey = normalizeText(moduleName(value));
      return { nameKey, compactName: nameKey.replace(/\s+/g, '') };
    };

    const externalById = new Map();
    for (const item of extList) {
      const id = readString(item, 'id').trim();
      if (!ID_PATTERN.test(id) || externalById.has(id)) continue;
      externalById.set(id, item);
    }
    for (const item of extList) {
      const id = readString(item, 'id').trim();
      if (!ID_PATTERN.test(id) || externalById.get(id) !== item) continue;
      for (const alias of Array.isArray(item.legacyIds) ? item.legacyIds : []) {
        if (!externalById.has(alias)) externalById.set(alias, item);
      }
      for (const alias of Array.isArray(item.moduleAliases) ? item.moduleAliases : []) {
        if (typeof alias === 'string' && !alias.startsWith(ID_PREFIX) && ID_PATTERN.test(alias) && !externalById.has(alias)) {
          externalById.set(alias, item);
        }
      }
    }

    // 暂缓记录保留按 ID 访问的阻断详情，不进入搜索、作者或同类推荐。
    const visible = item => item.status !== 'removed' && item.provenanceStatus !== 'converted-hold';
    const visibleExternal = extList.filter(visible);
    function canonicalRefs(module) {
      const refs = new Map();
      for (const ref of validExternalRefs(module)) {
        const target = externalById.get(ref.id)?.id || ref.id;
        if (!refs.has(target) || ref.relation === 'same') refs.set(target, ref.relation);
      }
      return refs;
    }
    const ownerMap = new Map();
    for (const module of ownList) {
      for (const [target, relation] of canonicalRefs(module)) {
        let list = ownerMap.get(target);
        if (!list) {
          list = [];
          ownerMap.set(target, list);
        }
        list.push({ module, relation });
      }
    }
    for (const list of ownerMap.values()) {
      list.sort((a, b) => (a.relation === b.relation ? 0 : a.relation === 'same' ? -1 : 1));
    }

    function owners(id) {
      const key = typeof id === 'string' ? id.trim() : '';
      if (!ID_PATTERN.test(key)) return [];
      const list = ownerMap.get(externalById.get(key)?.id || key) || [];
      return list.map((item) => ({ module: item.module, relation: item.relation }));
    }

    const ownEntries = ownList.map((module) => ({
      module,
      text: buildOwnSearchText(module),
      caps: ownCapabilities(module),
      ...nameEntry(module)
    }));
    const extEntries = visibleExternal.map((module) => ({
      module,
      text: buildExternalSearchText(module, ownerMap.get(readString(module, 'id').trim()) || []),
      caps: null,
      ...nameEntry(module)
    }));
    const ownCaps = new Map(ownEntries.map((entry) => [entry.module, entry.caps]));
    const textByObject = new Map(
      [...ownEntries, ...extEntries].map((entry) => [entry.module, entry.text])
    );

    // App 只由自研目录的人工映射与可信别名建立，不按外部名称或关联模块文案模糊归组。
    const appMap = new Map();
    for (const module of ownList) {
      const label = cleanText(readString(module, 'feedbackLabel'), 200).replace(/^module\//i, '').trim();
      const keywords = readKeywords(module, 'feedbackKeywords');
      const extraAliases = readKeywords(module, 'aliases');
      const slug = cleanText(readString(module, 'slug'), 100);
      const moduleNameText = cleanText(readString(module, 'name'), 200);
      const rawAppName = label || keywords[0] || moduleNameText || slug;
      if (!rawAppName) continue;
      const appName = rawAppName.replace(APP_SUFFIX_PATTERN, '').trim() || rawAppName;
      // 通用功能模块（如广告联盟拦截器）不作为 App 分组。
      if (GENERIC_APP_NAME_PATTERN.test(appName)) continue;
      const key = normalizeText(appName);
      let app = appMap.get(key);
      if (!app) {
        app = {
          id: '',
          name: appName,
          aliases: [],
          aliasSeen: new Set(),
          own: []
        };
        appMap.set(key, app);
      }
      if (!app.id) {
        app.id = cleanText(readString(module, 'id'), 120) || (slug ? 'kolaflow:' + slug : 'app:' + key);
      }
      app.own.push(module);
      const anchorAliases = hasOwn(APP_ANCHOR_ALIASES, slug) ? APP_ANCHOR_ALIASES[slug] : [];
      for (const alias of [...keywords, ...extraAliases, ...anchorAliases]) {
        const aliasText = cleanText(alias, 100);
        if (!aliasText || app.aliasSeen.has(aliasText)) continue;
        app.aliasSeen.add(aliasText);
        app.aliases.push(aliasText);
      }
    }

    const appEntries = [];
    for (const app of appMap.values()) {
      const relationById = new Map();
      for (const module of app.own) {
        for (const [id, relation] of canonicalRefs(module)) {
          if (!relationById.has(id) || relation === 'same') relationById.set(id, relation);
        }
      }
      const same = [];
      const related = [];
      for (const [id, relation] of relationById) {
        const item = externalById.get(id);
        if (!item || !visible(item)) continue;
        if (relation === 'same') same.push(item);
        else related.push(item);
      }
      same.sort((a, b) => compareName(a, b));
      related.sort((a, b) => compareName(a, b));
      const modules = [...app.own, ...same, ...related];
      appEntries.push({
        text: normalizeText([app.name, ...app.aliases].join(' ')),
        caps: app.own.map((module) => ownCaps.get(module)),
        value: {
          id: app.id,
          name: app.name,
          aliases: app.aliases.slice(),
          same,
          related,
          modules
        }
      });
    }
    appEntries.sort((a, b) => compareName(a.value, b.value));

    // 多人署名按逗号拆为单人组，组内按模块引用去重；不改写原始 author 字段。
    const VERSION_AUTHOR_RE = /^v?\d+(?:\.\d+)+(?:[-._a-z0-9]*)?$/i;
    const EDITION_AUTHOR_RE = /(?:综合优化版|完整版|定制版|稳定版|适配版|加速版|纯净[^,，]*版|流量触发版|增强版|优化版|精简版|去广告版|测试版|正式版)/;
    const isVersionLikeAuthor = (name) => VERSION_AUTHOR_RE.test(name) || EDITION_AUTHOR_RE.test(name);
    const authorMap = new Map();
    const authorSeen = new Map();
    const addAuthorModule = (item) => {
      const rawAuthor = cleanText(readString(item, 'author'), 500);
      let names = rawAuthor
        ? [...new Set(rawAuthor.split(/\s*[,，]\s*/).map((part) => cleanText(part, 80)).filter((part) => part && !isVersionLikeAuthor(part)))]
        : [];
      if (!names.length) {
        names = [cleanText(readString(item, 'avatarOwner'), 80)].filter(Boolean);
      }
      for (const name of (names.length ? names : ['未知作者'])) {
        let group = authorMap.get(name);
        if (!group) {
          group = { name, modules: [] };
          authorMap.set(name, group);
          authorSeen.set(name, new Set());
        }
        const seen = authorSeen.get(name);
        if (!seen.has(item)) {
          seen.add(item);
          group.modules.push(item);
        }
      }
    };
    for (const module of ownList) addAuthorModule(module);
    for (const item of visibleExternal) addAuthorModule(item);
    const authorGroups = [...authorMap.values()];
    for (const group of authorGroups) {
      group.modules.sort((a, b) => compareName(a, b));
      group.nameText = normalizeText(group.name);
    }
    authorGroups.sort((a, b) => (b.modules.length - a.modules.length) || compareName(a, b));

    function cloneApp(value) {
      return {
        id: value.id,
        name: value.name,
        aliases: value.aliases.slice(),
        same: value.same.slice(),
        related: value.related.slice(),
        modules: value.modules.slice()
      };
    }

    function createRanker(tokens) {
      const queryKey = tokens.join(' ');
      const compactQuery = queryKey.replace(/\s+/g, '');
      if (!compactQuery) return () => 3;
      return (entry) => {
        if (!entry.nameKey) return 3;
        if (entry.nameKey === queryKey || entry.compactName === compactQuery) return 0;
        if (entry.nameKey.startsWith(queryKey) || entry.compactName.startsWith(compactQuery)) return 1;
        if (entry.nameKey.includes(queryKey) || entry.compactName.includes(compactQuery)) return 2;
        if (tokens.length && tokens.every((token) => entry.nameKey.includes(token))) return 2;
        return 3;
      };
    }

    function sortEntries(entries, ranker) {
      const scored = entries.map((entry) => ({ entry, rank: ranker(entry) }));
      scored.sort((a, b) => a.rank - b.rank || compareName(a.entry.module, b.entry.module));
      return scored.map((item) => item.entry.module);
    }

    function search(query) {
      // 完整标识走同一份别名表，避免 no-mitm 等文件名影响普通能力搜索。
      const key = typeof query === 'string' ? query.trim() : '';
      const exact = ID_PATTERN.test(key) && externalById.get(key);
      if (exact) {
        const external = visible(exact) ? [exact] : [];
        const authors = authorGroups.filter(group => group.modules.includes(exact))
          .map(group => ({ name: group.name, modules: [exact] }));
        return { own: [], external, apps: [], authors };
      }
      const parsed = parseQuery(query);
      const tokens = parsed.tokens;
      const hasCondition = parsed.mitmFree || parsed.scriptFree;
      const hasQuery = !parsed.empty && (tokens.length > 0 || hasCondition);

      let ownHits;
      let extHits;
      if (!hasQuery) {
        // 空查询保持原始目录顺序，避免外库“推荐”退化为按名称排序。
        ownHits = ownEntries.map((entry) => entry.module);
        extHits = extEntries.map((entry) => entry.module);
      } else {
        const ranker = createRanker(tokens);
        const ownMatched = ownEntries.filter((entry) =>
          matchesTokens(entry.text, tokens) && satisfiesConditions(entry.caps, parsed));
        // 外部模块没有结构化能力证据，明确条件查询不擅自归类。
        const extMatched = hasCondition
          ? []
          : extEntries.filter((entry) => matchesTokens(entry.text, tokens));
        ownHits = sortEntries(ownMatched, ranker);
        extHits = sortEntries(extMatched, ranker);
      }

      const apps = [];
      const ownHitSet = new Set(ownHits);
      const extHitSet = new Set(extHits);
      for (const entry of appEntries) {
        if (!hasQuery) {
          apps.push(cloneApp(entry.value));
          continue;
        }
        const conditionsOk = !hasCondition ||
          entry.caps.some((cap) => satisfiesConditions(cap, parsed));
        if (!conditionsOk || !matchesTokens(entry.text, tokens)) continue;
        const app = cloneApp(entry.value);
        if (hasCondition) {
          app.modules = app.modules.filter((item) => ownHitSet.has(item));
          app.same = app.same.filter((item) => extHitSet.has(item));
          app.related = app.related.filter((item) => extHitSet.has(item));
          if (!app.modules.length && !app.same.length && !app.related.length) continue;
        }
        apps.push(app);
      }

      let authors;
      if (!hasQuery) {
        authors = authorGroups.map((group) => ({
          name: group.name,
          modules: group.modules.slice()
        }));
      } else {
        const nameHits = [];
        const contentHits = [];
        for (const group of authorGroups) {
          const nameHit = tokens.length > 0 && matchesTokens(group.nameText, tokens);
          if (nameHit) {
            const modules = hasCondition
              ? group.modules.filter((item) => satisfiesConditions(ownCaps.get(item), parsed))
              : group.modules.slice();
            if (modules.length) nameHits.push({ group, modules });
            continue;
          }
          const modules = group.modules.filter((item) =>
            satisfiesConditions(ownCaps.get(item), parsed) &&
            matchesTokens(textByObject.get(item) || '', tokens));
          if (modules.length) contentHits.push({ group, modules });
        }
        nameHits.sort((a, b) => compareName(a.group, b.group));
        contentHits.sort((a, b) => compareName(a.group, b.group));
        authors = [...nameHits, ...contentHits].map((hit) => ({
          name: hit.group.name,
          modules: hit.modules
        }));
      }

      return { own: ownHits, external: extHits, apps, authors };
    }

    return {
      search,
      owners,
      externalById,
      compareName
    };
  }

  function inspectConfig(text) {
    const unknown = () => ({
      valid: false,
      mitm: '未知',
      script: '未知',
      params: '未知',
      note: CONFIG_NOTE
    });
    if (typeof text !== 'string') return unknown();
    let source = text;
    if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1);
    if (source.length > MAX_CONFIG_LENGTH) return unknown();
    if (!source.trim()) return unknown();
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069]/.test(source)) {
      return unknown();
    }

    // 网关 HTML / XML 响应不是配置文本。
    const start = source.trimStart();
    if (/^(?:<!doctype\b|<html\b|<head\b|<body\b|<script\b|<title\b|<meta\b|<\?xml\b|<!--)/i.test(start)) {
      return unknown();
    }
    let inBlockComment = false;
    for (const line of source.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (inBlockComment) {
        if (trimmed.includes('*/')) inBlockComment = false;
        continue;
      }
      if (trimmed.startsWith('/*')) {
        if (!trimmed.includes('*/')) inBlockComment = true;
        continue;
      }
      if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';') ||
          trimmed.startsWith('//')) continue;
      if (/^<\s*\/?\s*(?:!doctype|!--|html|head|body|script|title|meta|div|p|h1|pre)\b/i.test(trimmed)) {
        return unknown();
      }
    }

    const trimmedSource = source.trim();
    if (trimmedSource.startsWith('{')) return unknown();
    if (trimmedSource.startsWith('[')) {
      const firstLine = trimmedSource.split(/\r?\n/, 1)[0].trim()
        .replace(/\s+(?:#|;|\/\/).*$/, '').trim();
      if (!SECTION_LINE_PATTERN.test(firstLine)) return unknown();
    }

    let section = '';
    let hasStructure = false;
    let mitmActive = false;
    let scriptActive = false;
    let paramsActive = false;

    inBlockComment = false;
    for (const line of source.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (inBlockComment) {
        if (trimmed.includes('*/')) inBlockComment = false;
        continue;
      }
      if (trimmed.startsWith('/*')) {
        if (!trimmed.includes('*/')) inBlockComment = true;
        continue;
      }
      if (trimmed.startsWith('#')) {
        if (!trimmed.startsWith('#!')) continue; // 普通注释不参与任何判断
        hasStructure = true;
        const directive = trimmed.replace(/\s+(?:#|;).*$/, '').trim();
        const argMatch = directive.match(/^#!arguments\b\s*(?:=\s*)?(.*)$/i);
        if (argMatch && argMatch[1].trim()) paramsActive = true;
        continue;
      }
      if (trimmed.startsWith(';') || trimmed.startsWith('//')) continue;

      const content = trimmed.replace(/\s+(?:#|;|\/\/).*$/, '').trim();
      if (!content) continue;
      const sectionMatch = SECTION_LINE_PATTERN.exec(content);
      if (sectionMatch) {
        section = sectionMatch[1].trim().toLowerCase();
        hasStructure = true;
        continue;
      }

      if (section === 'mitm') {
        const eq = content.indexOf('=');
        const value = eq >= 0 ? content.slice(eq + 1).trim() : content;
        if (value) mitmActive = true;
      } else if (section === 'script') {
        scriptActive = true;
      }
    }

    if (!hasStructure) return unknown();

    return {
      valid: true,
      mitm: mitmActive ? '含 MITM 声明' : '未声明 MITM',
      script: scriptActive ? '含脚本' : '未声明脚本',
      params: paramsActive ? '可配参数' : '未声明可配参数',
      note: CONFIG_NOTE
    };
  }

  const RISK_FLAG_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
  const RISK_FLAG_META = Object.freeze({
    mitm_decrypt: Object.freeze({ label: 'MITM 解密', level: 'caution' }),
    remote_script: Object.freeze({ label: '含脚本', level: 'caution' }),
    cookie_capture: Object.freeze({ label: '可能读取 Cookie/凭据', level: 'warn' }),
    unlock: Object.freeze({ label: '功能解锁', level: 'warn' }),
    external_source: Object.freeze({ label: '第三方来源', level: 'info' })
  });
  const CANONICAL_SUFFIX_PATTERN =
    /(?:\s*(?:去广告|净化|解锁|增强|签到|面板|脚本|模块|助手|完整版|精简版|综合版|扩展|规则|插件|adblock|ad-block|adfree|enhance|unlock|checkin|panel|script|module|lite|pro|plus|vip|svip)\s*)+$/i;

  function normalizeRiskFlags(value) {
    if (!Array.isArray(value)) return [];
    const out = [];
    const seen = new Set();
    for (const item of value) {
      if (typeof item !== 'string') continue;
      const flag = item.trim().toLowerCase();
      if (!flag || !RISK_FLAG_PATTERN.test(flag) || seen.has(flag)) continue;
      seen.add(flag);
      out.push(flag);
      if (out.length >= 16) break;
    }
    return out;
  }

  // 将目录条目的声明式风险标识转换为前端可直接渲染的安全徽章描述。
  function riskBadgesOf(item) {
    const flags = normalizeRiskFlags(readField(item, 'riskFlags'));
    const badges = [];
    for (const flag of flags) {
      const meta = RISK_FLAG_META[flag];
      if (!meta) continue;
      badges.push({ flag, label: meta.label, level: meta.level });
    }
    return badges;
  }

  // 展示用版本徽标兜底：绝不改写 item.version，避免影响版本变更检测。
  function moduleVersionBadge(item) {
    const ver = String(item && item.version != null ? item.version : '').trim();
    if (ver) return { kind: 'version', text: 'v' + ver.replace(/^v+/i, ''), title: '上游版本号' };
    const updated = String(item && item.updatedAt != null ? item.updatedAt : '').trim().slice(0, 10);
    if (updated) return { kind: 'updated', text: '更新 ' + updated, title: '上游未标注版本，显示上游自报更新日期' };
    const committed = String(item && item.sourceCommittedAt != null ? item.sourceCommittedAt : '').trim().slice(0, 10);
    if (committed) return { kind: 'committed', text: '提交 ' + committed, title: '上游未标注版本与日期，显示文件最近提交日期' };
    const sha = String(item && item.blobSha != null ? item.blobSha : '').trim().replace(/^sha256:/i, '').slice(0, 7);
    if (sha) return { kind: 'fingerprint', text: '指纹 ' + sha, title: '上游未标注版本与日期，显示内容指纹（不影响版本检测）' };
    return { kind: 'none', text: '', title: '' };
  }

  // 生成用于同 App 变体折叠的稳定规范化键。
  function canonicalAppId(name, fallback = '') {
    let cleaned = String(name || '').normalize('NFKC').trim();
    cleaned = cleaned.replace(/[（(][^）)]*[）)]/g, ' ');
    cleaned = cleaned.replace(/\bv\d+(?:\.\d+)*\b/gi, ' ');
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    for (let i = 0; i < 3; i++) {
      const next = cleaned.replace(CANONICAL_SUFFIX_PATTERN, '').replace(/^[\s\-_·|:：/\\]+|[\s\-_·|:：/\\]+$/g, '');
      if (next === cleaned || !next) break;
      cleaned = next;
    }
    const slug = cleaned.replace(/[\s\-_·|:：/\\]+/g, '').toLowerCase();
    if (slug) return slug;
    return String(fallback || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '');
  }

  // 按 canonicalAppId 聚合目录条目：自研优先（方案 B），其余按 updatedAt 倒序、id 升序。
  function groupCatalogVariants(items) {
    const groups = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || typeof item !== 'object') continue;
      const key = canonicalAppId(readString(item, 'name'), readString(item, 'sourceModuleId') || readString(item, 'id'));
      let list = groups.get(key);
      if (!list) {
        list = [];
        groups.set(key, list);
      }
      list.push(item);
    }
    const isOfficial = (r) => r.sourceType === 'official' || String(r.id || '').startsWith('kolaflow:');
    const result = [];
    for (const [key, variants] of groups.entries()) {
      variants.sort((a, b) => {
        const ao = isOfficial(a) ? 0 : 1;
        const bo = isOfficial(b) ? 0 : 1;
        if (ao !== bo) return ao - bo;
        const au = String(a.updatedAt || '');
        const bu = String(b.updatedAt || '');
        if (au !== bu) return au < bu ? 1 : -1;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
      result.push({ canonicalAppId: key, primary: variants[0], variants });
    }
    result.sort((a, b) => {
      const ao = isOfficial(a.primary) ? 0 : 1;
      const bo = isOfficial(b.primary) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return a.canonicalAppId.localeCompare(b.canonicalAppId);
    });
    return result;
  }

  const api = Object.freeze({
    loadCatalog,
    normalizeExternalModules,
    createIndex,
    facts,
    inspectConfig,
    riskBadgesOf,
    canonicalAppId,
    groupCatalogVariants,
    moduleVersionBadge,
    isTrustedIconUrl,
    defaultSemanticIcon,
    resolveModuleIcon,
    attachModuleIcons
  });
  if (typeof window !== 'undefined') window.KolaCatalog = api;
})();
