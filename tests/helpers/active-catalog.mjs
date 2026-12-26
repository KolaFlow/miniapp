import { createHash } from 'node:crypto';

const sha256hex = (input) => createHash('sha256').update(Buffer.from(input)).digest('hex');

export const CORE_META_FILES = ['status.json', 'changelog.json', 'authors.json', 'module-notes.json', 'dead-links.json'];

export function makeShard(sourceId, items) {
  const fields = [...new Set(items.flatMap((item) => Object.keys(item)))];
  return {
    v: 1,
    sourceId,
    fields,
    rows: items.map((item) => fields.map((f) => item[f] ?? '')),
  };
}

export function makeItem(id, name, extra = {}) {
  const [sourceId, slug] = id.split(':');
  return {
    id,
    sourceId,
    sourceModuleId: slug,
    sourceType: 'third_party',
    sourceName: sourceId,
    name,
    description: '合成测试模块',
    author: '测试作者',
    categoryId: 'adblock',
    tags: ['去广告'],
    rawUrl: `https://raw.githubusercontent.com/example/${sourceId}/main/${slug}.sgmodule`,
    version: '1.0.0',
    updatedAt: '2026-12-26T00:00:00Z',
    status: 'active',
    reviewStatus: 'approved',
    ...extra,
  };
}

// 映射生效时，旧镜像仍可能在同一代的已批准分片中。全程仅使用合成数据。
export function pinnedCatalog(items, moduleAliases, revokedModuleIds = [], provenance = {}, generation = 11) {
  const manifestDigest = sha256hex(JSON.stringify({ items, moduleAliases, revokedModuleIds, provenance }));
  const docs = Object.fromEntries(CORE_META_FILES.map(file => [file, {}]));
  docs['aliases.json'] = { schemaVersion: 1, aliases: moduleAliases };
  docs['provenance.json'] = provenance;
  const index = {
    schemaVersion: 1, generation, manifestDigest, moduleAliases, revokedModuleIds,
    shards: [], metaFiles: {}, legacyAliases: {},
  };
  const urls = new Map();
  const set = (url, doc) => {
    urls.set(url + '?digest=' + manifestDigest, doc);
    return sha256hex(JSON.stringify(doc));
  };
  for (const sourceId of new Set(items.map(item => item.sourceId))) {
    const rows = items.filter(item => item.sourceId === sourceId);
    const sha256 = set('/catalog/sources/' + sourceId, makeShard(sourceId, rows));
    index.shards.push({ sourceId, count: rows.length, sha256 });
  }
  for (const [name, doc] of Object.entries(docs)) index.metaFiles[name] = set('/catalog/meta/' + name, doc);
  urls.set('/catalog/index', index);
  urls.set('/catalog/version', { generation, manifestDigest });
  const get = url => {
    if (!urls.has(url)) throw new Error('unexpected URL: ' + url);
    return urls.get(url);
  };
  const fetchApi = target => {
    const url = new URL(target, 'https://miniapp.invalid');
    if (url.pathname.startsWith('/catalog/')) return Response.json(get(url.pathname + url.search));
    if (url.pathname === '/ext-config') return new Response('#!name=测试模块\n[Rule]\nDOMAIN,example.com,REJECT\n');
  };
  return { index, get, fetchApi };
}
