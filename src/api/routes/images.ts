import { Hono } from 'hono';
import { isValidImageKey } from '../../lib/image';
import { withR2Timeout } from '../../lib/timeout';

export const imageRoutes = new Hono<{ Bindings: Env }>();

imageRoutes.get('/*', async (c) => {
  const pathname = new URL(c.req.url).pathname;
  let key: string;
  try {
    key = decodeURIComponent(pathname.replace(/^\/img\//, ''));
  } catch {
    return c.text('Not found', 404);
  }

  if (!isValidImageKey(key)) return c.text('Not found', 404);

  let object: Awaited<ReturnType<Env['IMAGES']['get']>>;
  try {
    object = await withR2Timeout(c.env.IMAGES.get(key), 'R2 image read');
  } catch {
    return c.text('Image unavailable', 503, {
      'Retry-After': '30',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
  }
  if (!object) return c.text('Not found', 404);

  const etag = object.httpEtag;
  if (c.req.header('if-none-match') === etag) {
    return new Response(null, {
      status: 304,
      headers: { etag, 'cache-control': 'public, max-age=31536000, immutable' },
    });
  }

  return new Response(object.body, {
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'content-length': String(object.size),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      etag,
    },
  });
});
