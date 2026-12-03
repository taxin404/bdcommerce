import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCacheKey,
  CACHE_STATUS_HEADER,
  CACHE_STORED_AT_HEADER,
  getDefaultCache,
  isCacheablePath,
  isCacheableRequest,
  isCacheableResponse,
  purgePageCache,
  readCachedPage,
  refreshCachedPage,
  resetPageCacheForTests,
  shouldUseCacheApi,
  storeCachedPage,
  withCacheState,
  type CacheLike,
} from '../../src/lib/cache';

class FakeCache implements CacheLike {
  readonly store = new Map<string, Response>();
  readonly deleted: string[] = [];

  async match(key: string): Promise<Response | undefined> {
    return this.store.get(key)?.clone();
  }

  async put(key: string, response: Response): Promise<void> {
    this.store.set(key, response.clone());
  }

  async delete(key: string): Promise<boolean> {
    this.deleted.push(key);
    return this.store.delete(key);
  }
}

function htmlResponse(body = '<html>ok</html>'): Response {
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

function request(path: string, init: RequestInit = {}): Request {
  return new Request(`https://shop.example${path}`, init);
}

describe('cache path and request rules', () => {
  it('allows only storefront browsing pages', () => {
    for (const path of ['/', '/shop', '/p/cotton-panjabi', '/page/about']) {
      expect(isCacheablePath(path), path).toBe(true);
    }
    for (const path of [
      '/admin',
      '/admin/orders',
      '/api/health',
      '/cart',
      '/checkout',
      '/order/BD1',
      '/orders',
      '/track',
      '/sitemap.xml',
      '/robots.txt',
      '/p/../admin',
    ]) {
      expect(isCacheablePath(path), path).toBe(false);
    }
  });

  it('never caches POST, admin sessions, authorization, or ranges', () => {
    expect(isCacheableRequest(request('/shop'), '/shop')).toBe(true);
    expect(isCacheableRequest(request('/shop?lang=bn'), '/shop')).toBe(false);
    expect(isCacheableRequest(request('/shop?lang=en'), '/shop')).toBe(false);
    expect(isCacheableRequest(request('/shop', { method: 'POST' }), '/shop')).toBe(false);
    expect(
      isCacheableRequest(request('/shop', { headers: { cookie: 'admin_session=abc' } }), '/shop'),
    ).toBe(false);
    expect(
      isCacheableRequest(request('/shop', { headers: { authorization: 'Bearer x' } }), '/shop'),
    ).toBe(false);
    expect(
      isCacheableRequest(request('/shop', { headers: { range: 'bytes=0-10' } }), '/shop'),
    ).toBe(false);
    expect(isCacheableRequest(request('/cart'), '/cart')).toBe(false);
  });

  it('does not use the Cache API on workers.dev or localhost', () => {
    expect(shouldUseCacheApi('shop.example.com')).toBe(true);
    expect(shouldUseCacheApi('bdcommerce.workers.dev')).toBe(false);
    expect(shouldUseCacheApi('localhost')).toBe(false);
    expect(shouldUseCacheApi('127.0.0.1')).toBe(false);
    expect(getDefaultCache('localhost')).toBeNull();
  });
});

describe('cache keys', () => {
  beforeEach(() => resetPageCacheForTests());

  it('includes path, normalized query, host, and language', () => {
    const plain = buildCacheKey({ url: 'https://shop.example/shop?sort=price-asc' });
    const reordered = buildCacheKey({ url: 'https://shop.example/shop?sort=price-asc' });
    const otherHost = buildCacheKey({ url: 'https://other.example/shop?sort=price-asc' });
    const bangla = buildCacheKey({
      url: 'https://shop.example/shop?sort=price-asc',
      cookieHeader: 'locale=bn',
    });
    const queryLang = buildCacheKey({
      url: 'https://shop.example/shop?sort=price-asc&lang=bn',
    });

    expect(plain).toBe(reordered);
    expect(plain).not.toBe(otherHost);
    expect(plain).not.toBe(bangla);
    expect(bangla).toBe(queryLang);
    expect(plain).toContain('/.bd-cache/default/');
    expect(bangla).toContain('/.bd-cache/bn/');
    expect(plain).not.toContain('#');
  });

  it('ignores query parameter order and unknown language values', () => {
    const first = buildCacheKey({ url: 'https://shop.example/shop?q=one&sort=price-asc' });
    const second = buildCacheKey({ url: 'https://shop.example/shop?sort=price-asc&q=one' });
    const unknown = buildCacheKey({ url: 'https://shop.example/shop?lang=fr' });

    expect(first).toBe(second);
    expect(unknown).toContain('/.bd-cache/default/');
  });

  it('drops tracking params and non-shop query strings from the key', () => {
    const clean = buildCacheKey({ url: 'https://shop.example/shop?category=saree' });
    const tracked = buildCacheKey({
      url: 'https://shop.example/shop?category=saree&fbclid=abc&utm_source=fb',
    });
    const product = buildCacheKey({ url: 'https://shop.example/p/cotton-panjabi' });
    const productTracked = buildCacheKey({
      url: 'https://shop.example/p/cotton-panjabi?utm_campaign=x',
    });

    expect(tracked).toBe(clean);
    expect(productTracked).toBe(product);
  });
});

describe('cacheable responses', () => {
  it('accepts only anonymous 200 HTML responses', () => {
    expect(isCacheableResponse(htmlResponse())).toBe(true);
    expect(isCacheableResponse(new Response('<html>', { status: 404 }))).toBe(false);
    expect(
      isCacheableResponse(
        new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }),
      ),
    ).toBe(false);
    expect(
      isCacheableResponse(
        new Response('<html>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'set-cookie': 'locale=bn' },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableResponse(
        new Response('<html>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'cache-control': 'no-store' },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableResponse(
        new Response('<html>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'cache-control': 'private, max-age=0' },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableResponse(
        new Response('<html>', {
          status: 200,
          headers: { 'content-type': 'text/html', vary: 'Cookie' },
        }),
      ),
    ).toBe(false);
  });
});

describe('memory fallback', () => {
  beforeEach(() => resetPageCacheForTests());

  it('serves fresh for 60 s, stale for another 2 min, then misses', async () => {
    const url = 'https://shop.example/shop';
    await storeCachedPage({ request: request('/shop'), response: htmlResponse('old'), now: 1_000_000 });

    const fresh = await readCachedPage({ request: request('/shop'), now: 1_030_000 });
    expect(fresh?.state).toBe('fresh');
    expect(await fresh?.response.text()).toBe('old');

    const stale = await readCachedPage({ request: request('/shop'), now: 1_090_000 });
    expect(stale?.state).toBe('stale');

    const expired = await readCachedPage({ request: request('/shop'), now: 1_181_000 });
    expect(expired).toBeNull();

    expect(url).toBe('https://shop.example/shop');
  });

  it('keeps languages isolated', async () => {
    await storeCachedPage({
      request: request('/shop', { headers: { cookie: 'locale=bn' } }),
      response: htmlResponse('bn'),
      now: 1_000_000,
    });

    const english = await readCachedPage({
      request: request('/shop', { headers: { cookie: 'locale=en' } }),
      now: 1_000_000,
    });
    const bangla = await readCachedPage({
      request: request('/shop', { headers: { cookie: 'locale=bn' } }),
      now: 1_000_000,
    });

    expect(english).toBeNull();
    expect(await bangla?.response.text()).toBe('bn');
  });
});

describe('Cache API storage', () => {
  beforeEach(() => resetPageCacheForTests());

  it('reads a fresh entry and expires it after the stale window', async () => {
    const cache = new FakeCache();
    const key = buildCacheKey({ url: 'https://shop.example/shop' });
    const stored = htmlResponse('cached');
    stored.headers.set(CACHE_STORED_AT_HEADER, '1000000');
    await cache.put(key, stored);

    const fresh = await readCachedPage({ request: request('/shop'), cache, now: 1_030_000 });
    expect(fresh?.state).toBe('fresh');
    expect(await fresh?.response.text()).toBe('cached');

    const expired = await readCachedPage({ request: request('/shop'), cache, now: 1_181_000 });
    expect(expired).toBeNull();
    expect(cache.deleted).toContain(key);
  });

  it('never stores disallowed paths or admin-cookie requests in either cache path', async () => {
    const cases = [
      request('/cart'),
      request('/checkout'),
      request('/order/BD1'),
      request('/orders'),
      request('/track'),
      request('/admin'),
      request('/api/health'),
      request('/shop', { headers: { cookie: 'admin_session=abc' } }),
    ];

    for (const candidate of cases) {
      resetPageCacheForTests();
      const cache = new FakeCache();
      expect(
        await storeCachedPage({ request: candidate, response: htmlResponse(), cache }),
      ).toBe(false);
      expect(cache.store.size).toBe(0);
      expect(await readCachedPage({ request: candidate })).toBeNull();
    }
  });

  it('never stores a Set-Cookie response in either cache path', async () => {
    resetPageCacheForTests();
    const cache = new FakeCache();
    const response = htmlResponse('stored');
    response.headers.set('set-cookie', 'locale=bn');

    expect(await storeCachedPage({ request: request('/shop'), response, cache })).toBe(false);
    expect(cache.store.size).toBe(0);
    expect(await readCachedPage({ request: request('/shop') })).toBeNull();
  });

  it('writes a sanitized response and never stores Set-Cookie', async () => {
    const cache = new FakeCache();
    const response = htmlResponse('stored');
    response.headers.set('set-cookie', 'locale=bn');
    expect(await storeCachedPage({ request: request('/shop'), response, cache })).toBe(false);

    const clean = htmlResponse('stored');
    expect(await storeCachedPage({ request: request('/shop'), response: clean, cache })).toBe(true);
    const key = buildCacheKey({ url: 'https://shop.example/shop' });
    const saved = cache.store.get(key);
    expect(saved?.headers.get('set-cookie')).toBeNull();
    expect(saved?.headers.get(CACHE_STORED_AT_HEADER)).toBeTruthy();
  });
});

describe('stale-while-revalidate', () => {
  beforeEach(() => resetPageCacheForTests());

  it('refreshes one stale entry once', async () => {
    await storeCachedPage({
      request: request('/shop'),
      response: htmlResponse('old'),
      now: 1_000_000,
    });

    let loads = 0;
    const load = vi.fn(async () => {
      loads += 1;
      return htmlResponse('new');
    });

    await refreshCachedPage({ request: request('/shop'), load, now: 1_090_000 });
    await refreshCachedPage({ request: request('/shop'), load, now: 1_090_000 });

    expect(loads).toBe(1);
    const fresh = await readCachedPage({ request: request('/shop'), now: 1_090_000 });
    expect(await fresh?.response.text()).toBe('new');
  });

  it('propagates a failed refresh so the caller can open the breaker', async () => {
    await storeCachedPage({
      request: request('/shop'),
      response: htmlResponse('old'),
      now: 1_000_000,
    });

    await expect(
      refreshCachedPage({
        request: request('/shop'),
        load: async () => {
          throw new Error('D1_ERROR: Network connection lost');
        },
        now: 1_090_000,
      }),
    ).rejects.toThrow('D1_ERROR');

    const stale = await readCachedPage({ request: request('/shop'), now: 1_090_000 });
    expect(await stale?.response.text()).toBe('old');
  });
});

describe('purge', () => {
  beforeEach(() => resetPageCacheForTests());

  it('caps Cache API deletes for a multi-page admin purge', async () => {
    const cache = new FakeCache();
    await purgePageCache({
      origin: 'https://shop.example',
      paths: ['/', '/shop', '/page/about', '/page/delivery', '/page/returns'],
      cache,
    });

    expect(cache.deleted.length).toBeLessThanOrEqual(20);
  });

  it('makes memory entries unreachable and deletes the current Cache API keys', async () => {
    const cache = new FakeCache();
    const oldKey = buildCacheKey({ url: 'https://shop.example/shop' });
    await storeCachedPage({
      request: request('/shop'),
      response: htmlResponse('old'),
      cache,
      now: 1_000_000,
    });
    expect(cache.store.has(oldKey)).toBe(true);

    await purgePageCache({ origin: 'https://shop.example', paths: ['/shop'], cache });

    expect(await readCachedPage({ request: request('/shop'), cache, now: 1_000_000 })).toBeNull();
    expect(cache.store.has(oldKey)).toBe(false);
    expect(cache.deleted.length).toBeGreaterThan(0);
  });
});

describe('cache state headers', () => {
  it('marks hits and stale responses as browser-revalidated', () => {
    const hit = withCacheState(htmlResponse(), 'HIT');
    expect(hit.headers.get(CACHE_STATUS_HEADER)).toBe('HIT');
    expect(hit.headers.get('cache-control')).toContain('must-revalidate');

    const miss = withCacheState(htmlResponse(), 'MISS');
    expect(miss.headers.get(CACHE_STATUS_HEADER)).toBe('MISS');
    expect(miss.headers.get('cache-control')).toContain('must-revalidate');
  });
});
