import { ADMIN_COOKIE_NAME, parseCookieHeader } from './auth';

/**
 * Anonymous storefront page cache.
 *
 * The Cache API is per data center and is only reliable on a custom domain.
 * On `*.workers.dev` (and localhost) we keep a small in-isolate memory cache
 * instead, so development and preview deployments still get the same rules.
 *
 * Fresh responses are served for 60 seconds. A response may be served stale
 * for another 2 minutes while one background request refreshes it. The key
 * always contains the resolved language (query `?lang=` first, then the
 * `locale` cookie), because serving a Bangla page to an English visitor is a
 * correctness bug, not a cache miss.
 */

export const CACHE_FRESH_SECONDS = 60;
export const CACHE_STALE_SECONDS = 120;
export const CACHE_STORED_AT_HEADER = 'x-bd-cache-stored-at';
export const CACHE_STATUS_HEADER = 'x-bd-cache';

const MEMORY_MAX_ENTRIES = 100;
const MEMORY_MAX_BYTES = 2 * 1024 * 1024;
const MEMORY_MAX_ENTRY_BYTES = 256 * 1024;

const NEVER_CACHE_PREFIXES = [
  '/admin',
  '/api',
  '/cart',
  '/checkout',
  '/order',
  '/orders',
  '/track',
] as const;

const PRODUCT_PATH = /^\/p\/[a-z0-9-]{1,100}$/;
const STATIC_PAGE_PATH = /^\/page\/[a-z0-9-]{1,40}$/;

export interface CacheLike {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
  delete(key: string): Promise<boolean>;
}

export type CacheState = 'fresh' | 'stale';

export interface CachedPage {
  key: string;
  response: Response;
  storedAt: number;
  state: CacheState;
}

interface MemoryEntry {
  status: number;
  statusText: string;
  headers: [string, string][];
  body: ArrayBuffer;
  storedAt: number;
  generation: number;
}

const memory = new Map<string, MemoryEntry>();
const refreshing = new Set<string>();
let memoryBytes = 0;
let generation = 0;

/** Only real storefront pages are cached; everything else passes through. */
export function isCacheablePath(pathname: string): boolean {
  if (NEVER_CACHE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return false;
  }
  return pathname === '/' || pathname === '/shop' || PRODUCT_PATH.test(pathname) || STATIC_PAGE_PATH.test(pathname);
}

export function resolveCacheLanguage(
  url: URL,
  cookieHeader: string | null | undefined,
): 'bn' | 'en' | 'default' {
  const requested = url.searchParams.get('lang');
  if (requested === 'bn' || requested === 'en') return requested;

  const cookie = parseCookieHeader(cookieHeader ?? null, 'locale');
  if (cookie === 'bn' || cookie === 'en') return cookie;
  return 'default';
}

const SHOP_QUERY_KEYS = new Set(['q', 'category', 'sort', 'featured', 'cursor']);
const SHOP_SORTS = new Set(['new', 'price-asc', 'price-desc']);

/**
 * Shop filters are cached; tracking/click-id params and unknown params are
 * normalized away so an ad click or a bot cannot create unbounded cache keys.
 * Home/product/static pages ignore the query string entirely.
 */
function normalizedQuery(url: URL): string {
  const params = [...url.searchParams.entries()]
    .filter(([key]) => key !== 'lang' && url.pathname === '/shop' && SHOP_QUERY_KEYS.has(key))
    .map(([key, value]): [string, string] | null => {
      if (key === 'q') {
        const query = value.slice(0, 100);
        return query ? [key, query] : null;
      }
      if (key === 'category') {
        const category = value.trim().toLowerCase().slice(0, 80);
        return category ? [key, category] : null;
      }
      if (key === 'sort') {
        return SHOP_SORTS.has(value) && value !== 'new' ? [key, value] : null;
      }
      if (key === 'featured') return value === '1' ? [key, '1'] : null;
      if (key === 'cursor') return value.length <= 200 ? [key, value] : null;
      return null;
    })
    .filter((entry): entry is [string, string] => entry !== null)
    .sort(([firstKey, firstValue], [secondKey, secondValue]) => {
      const keyOrder = firstKey.localeCompare(secondKey);
      return keyOrder !== 0 ? keyOrder : firstValue.localeCompare(secondValue);
    });

  return params
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

export function getPageCacheGeneration(): number {
  return generation;
}

export function buildCacheKey(input: {
  url: string;
  cookieHeader?: string | null;
}): string {
  const url = new URL(input.url);
  const language = resolveCacheLanguage(url, input.cookieHeader);
  const query = normalizedQuery(url);

  // Do not put language in a URL fragment: the Cache API stores keys as
  // Requests and fragments are not part of a Request URL, so every language
  // would collide on a custom domain. A synthetic path namespace is stable
  // and cannot collide with a real storefront path. The purge generation is a
  // response header, not a key segment, so old entries are overwritten instead
  // of accumulating as unreachable objects in every colo.
  return `${url.origin}/.bd-cache/${language}${url.pathname}${query ? `?${query}` : ''}`;
}

export function isCacheableRequest(request: Request, pathname: string): boolean {
  if (request.method !== 'GET') return false;
  if (!isCacheablePath(pathname)) return false;
  if (request.headers.has('authorization') || request.headers.has('range')) return false;

  // `?lang=` sets the locale cookie on the response. Astro applies that cookie
  // after middleware, so the response is not visibly `Set-Cookie` yet; skip
  // these requests instead of caching a response that must also set a cookie.
  const lang = new URL(request.url).searchParams.get('lang');
  if (lang === 'bn' || lang === 'en') return false;

  const cookieHeader = request.headers.get('cookie');
  if (parseCookieHeader(cookieHeader, ADMIN_COOKIE_NAME)) return false;
  return true;
}

export function isCacheableResponse(response: Response): boolean {
  if (response.status !== 200) return false;

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('text/html')) return false;
  if (response.headers.has('set-cookie')) return false;

  const cacheControl = (response.headers.get('cache-control') ?? '').toLowerCase();
  if (/\b(?:no-store|private)\b/.test(cacheControl)) return false;

  const vary = (response.headers.get('vary') ?? '').toLowerCase();
  if (vary.includes('*') || vary.includes('cookie')) return false;

  return true;
}

/**
 * Cache API operations only work on a custom domain. A `*.workers.dev`
 * hostname and local development fall back to the in-isolate map.
 */
export function shouldUseCacheApi(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (!host.includes('.')) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) return false;
  if (host === '127.0.0.1' || host === '[::1]' || host === '::1') return false;
  if (host.endsWith('.workers.dev')) return false;
  return true;
}

export function getDefaultCache(hostname: string): CacheLike | null {
  if (!shouldUseCacheApi(hostname)) return null;
  try {
    const storage = caches as unknown as { default?: CacheLike };
    return typeof caches !== 'undefined' && storage.default ? storage.default : null;
  } catch {
    return null;
  }
}

function stateForAge(ageSeconds: number): CacheState | null {
  if (ageSeconds <= CACHE_FRESH_SECONDS) return 'fresh';
  if (ageSeconds <= CACHE_FRESH_SECONDS + CACHE_STALE_SECONDS) return 'stale';
  return null;
}

function headerPairs(headers: Headers): [string, string][] {
  const pairs: [string, string][] = [];
  headers.forEach((value, key) => pairs.push([key, value]));
  return pairs;
}

function responseFromMemory(entry: MemoryEntry): Response {
  return new Response(entry.body, {
    status: entry.status,
    statusText: entry.statusText,
    headers: entry.headers,
  });
}

function deleteMemory(key: string): void {
  const entry = memory.get(key);
  if (!entry) return;
  memoryBytes -= entry.body.byteLength;
  memory.delete(key);
}

function writeMemory(key: string, entry: MemoryEntry): void {
  if (entry.body.byteLength > MEMORY_MAX_ENTRY_BYTES) return;

  deleteMemory(key);
  while (
    memory.size >= MEMORY_MAX_ENTRIES ||
    memoryBytes + entry.body.byteLength > MEMORY_MAX_BYTES
  ) {
    const oldest = memory.keys().next().value as string | undefined;
    if (!oldest) break;
    deleteMemory(oldest);
  }

  memory.set(key, entry);
  memoryBytes += entry.body.byteLength;
}

function readMemory(key: string, now: number): { entry: MemoryEntry; state: CacheState } | null {
  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.generation !== generation) {
    deleteMemory(key);
    return null;
  }

  const state = stateForAge((now - entry.storedAt) / 1000);
  if (!state) {
    deleteMemory(key);
    return null;
  }
  return { entry, state };
}

async function readCacheApi(
  cache: CacheLike,
  key: string,
  now: number,
): Promise<{ entry: MemoryEntry; state: CacheState } | null> {
  const response = await cache.match(key);
  if (!response) return null;

  const storedAt = Number(response.headers.get(CACHE_STORED_AT_HEADER) ?? 0);
  const state = storedAt > 0 ? stateForAge((now - storedAt) / 1000) : null;
  if (!state) {
    await cache.delete(key);
    return null;
  }

  const body = await response.arrayBuffer();
  const headers = headerPairs(response.headers);
  const entry: MemoryEntry = {
    status: response.status,
    statusText: response.statusText,
    headers,
    body,
    storedAt,
    generation,
  };
  writeMemory(key, entry);
  return { entry, state };
}

export async function readCachedPage(input: {
  request: Request;
  cache?: CacheLike | null;
  now?: number;
}): Promise<CachedPage | null> {
  const now = input.now ?? Date.now();
  const key = buildCacheKey({
    url: input.request.url,
    cookieHeader: input.request.headers.get('cookie'),
  });

  const inMemory = readMemory(key, now);
  if (inMemory) {
    return {
      key,
      response: responseFromMemory(inMemory.entry),
      storedAt: inMemory.entry.storedAt,
      state: inMemory.state,
    };
  }

  if (!input.cache) return null;
  const fromCacheApi = await readCacheApi(input.cache, key, now);
  if (!fromCacheApi) return null;

  return {
    key,
    response: responseFromMemory(fromCacheApi.entry),
    storedAt: fromCacheApi.entry.storedAt,
    state: fromCacheApi.state,
  };
}

export async function storeCachedPage(input: {
  request: Request;
  response: Response;
  cache?: CacheLike | null;
  now?: number;
  cacheGeneration?: number;
}): Promise<boolean> {
  // Defense in depth: middleware already filters requests, but a future caller
  // must not be able to store an admin/cart/order page by bypassing it.
  if (!isCacheableRequest(input.request, new URL(input.request.url).pathname)) {
    return false;
  }
  if (!isCacheableResponse(input.response)) return false;

  const now = input.now ?? Date.now();
  const cacheGeneration = input.cacheGeneration ?? generation;
  const key = buildCacheKey({
    url: input.request.url,
    cookieHeader: input.request.headers.get('cookie'),
  });
  const body = await input.response.clone().arrayBuffer();
  const headers = new Headers(input.response.headers);
  headers.delete('set-cookie');
  headers.set(CACHE_STORED_AT_HEADER, String(now));

  const entry: MemoryEntry = {
    status: input.response.status,
    statusText: input.response.statusText,
    headers: headerPairs(headers),
    body,
    storedAt: now,
    generation: cacheGeneration,
  };
  writeMemory(key, entry);

  if (input.cache) {
    await input.cache.put(
      key,
      new Response(body, {
        status: input.response.status,
        statusText: input.response.statusText,
        headers,
      }),
    );
  }

  return true;
}

function beginRefresh(key: string): boolean {
  if (refreshing.has(key)) return false;
  refreshing.add(key);
  return true;
}

function endRefresh(key: string): void {
  refreshing.delete(key);
}

/**
 * Refresh one stale entry in the background. `load` must be the middleware's
 * `next()`; it is only called when another request is not already refreshing
 * the same key.
 */
export async function refreshCachedPage(input: {
  request: Request;
  load: () => Promise<Response>;
  cache?: CacheLike | null;
  now?: number;
}): Promise<void> {
  const cacheGeneration = getPageCacheGeneration();
  const key = buildCacheKey({
    url: input.request.url,
    cookieHeader: input.request.headers.get('cookie'),
  });

  // A request that arrives after the background refresh finished must not
  // refresh the same page again.
  const current = await readCachedPage({
    request: input.request,
    cache: input.cache,
    now: input.now,
  }).catch(() => null);
  if (current?.state === 'fresh') return;
  if (!beginRefresh(key)) return;

  try {
    const response = await input.load();
    await storeCachedPage({
      request: input.request,
      response,
      cache: input.cache,
      now: input.now,
      cacheGeneration,
    });
  } catch (error) {
    // A failed refresh keeps the stale entry until its stale window expires.
    // Propagate so the middleware can open the D1 breaker on a real outage.
    throw error;
  } finally {
    endRefresh(key);
  }
}

/**
 * Best-effort local purge. The generation bump makes every memory and Cache
 * API entry written by this isolate unreachable immediately. Exact Cache API
 * deletes are capped because the free plan allows 50 Cache API calls per
 * request; other isolates and old objects expire by the fresh/stale window.
 * The generation lives in a response header, so an old entry is overwritten
 * on the next store instead of becoming an unreachable Cache API object.
 */
export async function purgePageCache(input: {
  origin?: string;
  paths?: readonly string[];
  cache?: CacheLike | null;
} = {}): Promise<void> {
  generation += 1;
  memory.clear();
  memoryBytes = 0;

  if (!input.cache || !input.origin || !input.paths?.length) return;

  const keys: string[] = [];
  for (const path of input.paths) {
    for (const language of ['default', 'bn', 'en'] as const) {
      const url = new URL(path, input.origin);
      keys.push(
        buildCacheKey({
          url: url.toString(),
          cookieHeader: language === 'default' ? null : `locale=${language}`,
        }),
      );
    }
  }

  await Promise.allSettled(keys.slice(0, 20).map((key) => input.cache!.delete(key)));
}

export function withCacheState(response: Response, state: 'HIT' | 'STALE' | 'MISS'): Response {
  const copy = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  copy.headers.set(CACHE_STATUS_HEADER, state);
  // Browsers must revalidate every storefront page, including a MISS, so an
  // admin edit is not hidden behind a heuristic browser cache.
  copy.headers.set('Cache-Control', 'private, max-age=0, must-revalidate');
  return copy;
}

/** Test-only reset for module-level memory and generation. */
export function resetPageCacheForTests(): void {
  memory.clear();
  refreshing.clear();
  memoryBytes = 0;
  generation = 0;
}
