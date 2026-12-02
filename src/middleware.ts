import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { validateAdminPassphrase } from './lib/admin-passphrase';
import { ADMIN_COOKIE_NAME, verifySessionCookie } from './lib/auth';
import {
  getDefaultCache,
  isCacheableRequest,
  isCacheableResponse,
  readCachedPage,
  refreshCachedPage,
  storeCachedPage,
  withCacheState,
} from './lib/cache';
import {
  databaseNotReadyResponse,
  getSchemaStatus,
  shouldCheckCoreSchema,
} from './lib/db-setup-guard';

function harden(response: Response): Response {
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;

  // API and image routes have their own JSON/binary responses. Every page,
  // public or admin, gets the friendly setup page while the schema is missing.
  if (shouldCheckCoreSchema(pathname)) {
    const schema = await getSchemaStatus(env.DB);
    if (!schema.ready) {
      return databaseNotReadyResponse();
    }
  }

  if (!pathname.startsWith('/admin')) {
    if (!isCacheableRequest(context.request, pathname)) {
      return next();
    }

    const cache = getDefaultCache(context.url.hostname);
    const cached = await readCachedPage({ request: context.request, cache }).catch(() => null);

    if (cached) {
      if (cached.state === 'stale') {
        const refresh = refreshCachedPage({
          request: context.request,
          cache,
          load: () => next(),
        });
        try {
          context.locals.cfContext?.waitUntil(refresh);
        } catch {
          // Without an execution context the refresh still runs in the background.
        }
      }

      return withCacheState(cached.response, cached.state === 'fresh' ? 'HIT' : 'STALE');
    }

    const response = await next();
    if (isCacheableResponse(response)) {
      const store = storeCachedPage({
        request: context.request,
        response: response.clone(),
        cache,
      }).catch(() => false);
      try {
        context.locals.cfContext?.waitUntil(store);
      } catch {
        // The response is already useful; a failed cache write must not fail it.
      }
      return withCacheState(response, 'MISS');
    }

    return response;
  }

  if (pathname === '/admin/login') {
    return harden(await next());
  }

  const configured = validateAdminPassphrase(env.ADMIN_PASSPHRASE);
  if (!configured.ok) {
    return harden(context.redirect('/admin/login'));
  }

  const cookie = context.cookies.get(ADMIN_COOKIE_NAME)?.value;
  const session = cookie
    ? await verifySessionCookie(cookie, env.DB, configured.passphrase)
    : null;

  if (!session) {
    const target = encodeURIComponent(pathname + search);
    return harden(context.redirect(`/admin/login?next=${target}`));
  }

  context.locals.admin = session;
  return harden(await next());
});
