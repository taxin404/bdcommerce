import { afterEach, describe, expect, it, vi } from 'vitest';
import { imageRoutes } from '../../src/api/routes/images';

function object(body = 'image') {
  const bytes = new TextEncoder().encode(body);
  return {
    body: bytes,
    size: bytes.byteLength,
    httpEtag: '"etag-1"',
    httpMetadata: { contentType: 'image/webp' },
  };
}

function env(images: Record<string, unknown>): Env {
  return { IMAGES: images } as unknown as Env;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('image route fail-soft behavior', () => {
  it('serves a valid image', async () => {
    const response = await imageRoutes.request(
      'https://shop.example/img/products/1/abc-md.webp',
      {},
      env({ get: async () => object() }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('cache-control')).toContain('immutable');
    expect(response.headers.get('etag')).toBe('"etag-1"');
    await expect(response.text()).resolves.toBe('image');
  });

  it('returns 304 for a matching ETag', async () => {
    const response = await imageRoutes.request(
      'https://shop.example/img/products/1/abc-md.webp',
      { headers: { 'if-none-match': '"etag-1"' } },
      env({ get: async () => object() }),
    );
    expect(response.status).toBe(304);
  });

  it('rejects invalid keys and missing objects', async () => {
    const invalid = await imageRoutes.request(
      'https://shop.example/img/../secret',
      {},
      env({ get: async () => object() }),
    );
    expect(invalid.status).toBe(404);

    const missing = await imageRoutes.request(
      'https://shop.example/img/products/1/abc-md.webp',
      {},
      env({ get: async () => null }),
    );
    expect(missing.status).toBe(404);
  });

  it('stops waiting for a slow R2 read and returns 503', async () => {
    vi.useFakeTimers();
    const pending = imageRoutes.request(
      'https://shop.example/img/products/1/abc-md.webp',
      {},
      env({ get: () => new Promise(() => undefined) }),
    );

    await vi.advanceTimersByTimeAsync(5_001);
    const response = await pending;

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
