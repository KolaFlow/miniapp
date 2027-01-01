import { queryOptions } from '@tanstack/react-query';
import schema from '../tide-next-api.json';
import type { CatalogIndexResponse } from './generated/tide-next-api';
import { contractValidator } from './lib/schema';

export type CatalogIndex = CatalogIndexResponse;
export const catalogIndexSchema = contractValidator(schema, 'catalogIndexResponse');

// B2 公开目录固定信任源：只读 Raw，来源不可由查询参数或客户端输入改变。
export const PUBLIC_CATALOG_DIST_URL =
  'https://raw.githubusercontent.com/KolaFlow/catalog/data/catalog/dist/';
const TRUSTED_ORIGIN = 'https://raw.githubusercontent.com';
const TRUSTED_PATH_PREFIX = '/KolaFlow/catalog/';
const MAX_POINTER_BYTES = 64 * 1024;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;
const SHA256_RE = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertTrustedResponseUrl(response: Response) {
  if (!response.url) return;
  const url = new URL(response.url);
  if (
    url.protocol !== 'https:' ||
    url.origin !== TRUSTED_ORIGIN ||
    !url.pathname.startsWith(TRUSTED_PATH_PREFIX)
  ) {
    throw new Error(`unexpected catalog response url: ${response.url}`);
  }
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function fetchVerifiedJson(
  fileName: string,
  options: { cache: RequestCache; bytes?: number; sha256?: string; maxBytes: number },
): Promise<unknown> {
  const response = await fetch(PUBLIC_CATALOG_DIST_URL + fileName, {
    mode: 'cors',
    credentials: 'omit',
    cache: options.cache,
    redirect: 'error',
  });
  assertTrustedResponseUrl(response);
  if (!response.ok) throw new Error(`${fileName} HTTP ${response.status}`);
  const body = await response.arrayBuffer();
  if (body.byteLength > options.maxBytes) throw new Error(`${fileName} size mismatch`);
  if (options.bytes !== undefined && body.byteLength !== options.bytes) {
    throw new Error(`${fileName} size mismatch`);
  }
  if (options.sha256) {
    const actual = await sha256Hex(body);
    if (actual !== options.sha256) throw new Error(`${fileName} digest mismatch`);
  }
  return JSON.parse(new TextDecoder().decode(body)) as unknown;
}

async function loadPublicCatalogIndex(): Promise<CatalogIndex> {
  // 1. 内容寻址指针（no-cache），校验 producerManifest 的长度与哈希承诺。
  const pointer = await fetchVerifiedJson('public-release.json', {
    cache: 'no-cache',
    maxBytes: MAX_POINTER_BYTES,
  });
  if (
    !isRecord(pointer) ||
    pointer.schemaVersion !== 1 ||
    typeof pointer.producerManifestSha256 !== 'string' ||
    !SHA256_RE.test(pointer.producerManifestSha256) ||
    typeof pointer.producerManifestBytes !== 'number' ||
    !Number.isSafeInteger(pointer.producerManifestBytes) ||
    pointer.producerManifestBytes <= 0 ||
    pointer.producerManifestBytes > MAX_MANIFEST_BYTES
  ) {
    throw new Error('invalid public-release.json');
  }

  // 2. 先核对 producer-manifest.json 的字节数与 SHA-256，再解析。
  const manifest = await fetchVerifiedJson('producer-manifest.json', {
    cache: 'default',
    bytes: pointer.producerManifestBytes,
    sha256: pointer.producerManifestSha256,
    maxBytes: MAX_MANIFEST_BYTES,
  });
  if (!isRecord(manifest) || !isRecord(manifest.files)) {
    throw new Error('invalid producer-manifest.json');
  }
  const indexEntry = manifest.files['catalog-index.json'];
  if (
    !isRecord(indexEntry) ||
    typeof indexEntry.sha256 !== 'string' ||
    !SHA256_RE.test(indexEntry.sha256) ||
    typeof indexEntry.bytes !== 'number' ||
    !Number.isSafeInteger(indexEntry.bytes) ||
    indexEntry.bytes <= 0 ||
    indexEntry.bytes > MAX_MANIFEST_BYTES
  ) {
    throw new Error('catalog-index.json not pinned in producer manifest');
  }

  // 3. 在 manifest 白名单与字节/SHA-256 核对通过后才按既有契约解析 index。
  const indexJson = await fetchVerifiedJson('catalog-index.json', {
    cache: 'default',
    bytes: indexEntry.bytes,
    sha256: indexEntry.sha256,
    maxBytes: MAX_MANIFEST_BYTES,
  });
  return catalogIndexSchema.parse(indexJson);
}

export function fetchCatalogIndex(): Promise<CatalogIndex> {
  return loadPublicCatalogIndex();
}

export const catalogIndexQueryOptions = queryOptions({
  queryKey: ['catalog-index'],
  queryFn: fetchCatalogIndex,
  retry: false,
  staleTime: 60_000,
});
