import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { validateAdminPassphrase } from './lib/admin-passphrase';
import { ADMIN_COOKIE_NAME, verifySessionCookie } from './lib/auth';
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
    return next();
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
