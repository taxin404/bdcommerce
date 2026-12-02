import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { validateAdminPassphrase } from './lib/admin-passphrase';
import { ADMIN_COOKIE_NAME, verifySessionCookie } from './lib/auth';
import {
  getDefaultCache,
  isCacheablePath,
  isCacheableRequest,
  isCacheableResponse,
  readCachedPage,
  refreshCachedPage,
  storeCachedPage,
  withCacheState,
} from './lib/cache';
import {
  isD1CircuitOpen,
  openD1Circuit,
  shouldSimulateD1Failure,
} from './lib/d1-breaker';
import { isD1Unavailable } from './lib/db-errors';
import {
  databaseNotReadyResponse,
  getSchemaStatus,
  shouldCheckCoreSchema,
} from './lib/db-setup-guard';
import {
  isOrderingPath,
  renderAdminUnavailableResponse,
  renderDegradedPage,
  renderUnavailableResponse,
  resolveDegradedLocale,
} from './lib/degraded';
import { resolveImageBase } from './lib/image';
import { readSnapshot, type SnapshotBucket } from './lib/snapshot';

function harden(response: Response): Response {
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

function requestedLocale(context: {
  url: URL;
  cookies: { get(name: string): { value: string } | undefined };
}): 'bn' | 'en' {
  const query = context.url.searchParams.get('lang');
  if (query === 'bn' || query === 'en') return query;
  const cookie = context.cookies.get('locale')?.value;
  return cookie === 'bn' ? 'bn' : 'en';
}

/** Serve the saved public catalog without touching D1. */
async function degradedStorefront(context: {
  url: URL;
  cookies: { get(name: string): { value: string } | undefined };
}): Promise<Response> {
  const snapshot = await readSnapshot(env.IMAGES as unknown as SnapshotBucket).catch(
    () => null,
  );
  if (!snapshot) return renderUnavailableResponse(requestedLocale(context));

  const locale = resolveDegradedLocale(
    snapshot,
    context.url,
    context.cookies.get('locale')?.value,
  );
  return renderDegradedPage({
    snapshot,
    url: context.url,
    locale,
    publicUrl: resolveImageBase(snapshot.config.images.address, env.R2_PUBLIC_URL),
  });
}

function degradedAdmin(context: {
  url: URL;
  cookies: { get(name: string): { value: string } | undefined };
}): Response {
  return harden(renderAdminUnavailableResponse(requestedLocale(context)));
}

async function degradedFor(
  context: {
    url: URL;
    cookies: { get(name: string): { value: string } | undefined };
  },
  pathname: string,
  admin: boolean,
): Promise<Response> {
  if (admin) return degradedAdmin(context);
  if (isCacheablePath(pathname) || isOrderingPath(pathname)) {
    return degradedStorefront(context);
  }
  return renderUnavailableResponse(requestedLocale(context));
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;
  const admin = pathname.startsWith('/admin');
  const loginPage = pathname === '/admin/login';
  const apiOrImage =
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/img' ||
    pathname.startsWith('/img/');

  // Development-only switch for exercising the degraded paths locally. Images
  // and APIs do not read D1 through this middleware and keep working.
  if (
    shouldSimulateD1Failure(env as unknown as { SIMULATE_D1_FAILURE?: string }) &&
    !apiOrImage
  ) {
    openD1Circuit();
    return degradedFor(context, pathname, admin);
  }

  // While the breaker is open, admin pages show a notice immediately and
  // storefront cache hits are still served below.
  if (admin && !loginPage && isD1CircuitOpen()) {
    return degradedAdmin(context);
  }

  if (shouldCheckCoreSchema(pathname) && !isD1CircuitOpen()) {
    try {
      const schema = await getSchemaStatus(env.DB);
      if (!schema.ready) return databaseNotReadyResponse();
    } catch (error) {
      if (!isD1Unavailable(error)) throw error;
      openD1Circuit();
      return degradedFor(context, pathname, admin);
    }
  }

  if (!admin) {
    if (isCacheableRequest(context.request, pathname)) {
      const cache = getDefaultCache(context.url.hostname);
      const cached = await readCachedPage({ request: context.request, cache }).catch(
        () => null,
      );

      if (cached) {
        if (cached.state === 'stale') {
          const refresh = refreshCachedPage({
            request: context.request,
            cache,
            load: () => next(),
          }).catch((error: unknown) => {
            if (isD1Unavailable(error)) openD1Circuit();
          });
          try {
            context.locals.cfContext?.waitUntil(refresh);
          } catch {
            // Without an execution context the refresh still runs in the background.
          }
        }

        return withCacheState(cached.response, cached.state === 'fresh' ? 'HIT' : 'STALE');
      }

      // A cache miss while the breaker is open must not touch D1.
      if (isD1CircuitOpen()) return degradedStorefront(context);

      let response: Response;
      try {
        response = await next();
      } catch (error) {
        if (!isD1Unavailable(error)) throw error;
        openD1Circuit();
        return degradedStorefront(context);
      }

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

    if (isD1CircuitOpen() && isOrderingPath(pathname)) {
      return degradedStorefront(context);
    }

    try {
      return await next();
    } catch (error) {
      if (!isD1Unavailable(error)) throw error;
      openD1Circuit();
      return degradedFor(context, pathname, false);
    }
  }

  if (loginPage) {
    return harden(await next());
  }

  const configured = validateAdminPassphrase(env.ADMIN_PASSPHRASE);
  if (!configured.ok) {
    return harden(context.redirect('/admin/login'));
  }

  let session: Awaited<ReturnType<typeof verifySessionCookie>>;
  try {
    const cookie = context.cookies.get(ADMIN_COOKIE_NAME)?.value;
    session = cookie
      ? await verifySessionCookie(cookie, env.DB, configured.passphrase)
      : null;
  } catch (error) {
    if (!isD1Unavailable(error)) throw error;
    openD1Circuit();
    return degradedAdmin(context);
  }

  if (!session) {
    const target = encodeURIComponent(pathname + search);
    return harden(context.redirect(`/admin/login?next=${target}`));
  }

  context.locals.admin = session;
  try {
    return harden(await next());
  } catch (error) {
    if (!isD1Unavailable(error)) throw error;
    openD1Circuit();
    return degradedAdmin(context);
  }
});
