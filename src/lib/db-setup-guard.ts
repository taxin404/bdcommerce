/**
 * Detects a database whose migrations have not run yet (for example on the
 * first Workers Builds deploy, or after a failed migration). The check is
 * read-only: it only looks at sqlite_master, never writes.
 */
export const CORE_TABLES = [
  'blocklist',
  'categories',
  'checkout_guard',
  'coupon_guard',
  'coupons',
  'login_attempts',
  'order_events',
  'order_items',
  'order_transition_guard',
  'orders',
  'phone_flags',
  'product_fts',
  'product_images',
  'products',
  'settings',
  'variants',
] as const;

export interface DatabaseSchemaStatus {
  ready: boolean;
  missing: string[];
}

const PLACEHOLDERS = CORE_TABLES.map(() => '?').join(', ');

const STATIC_ASSET = /\.(?:avif|css|gif|ico|jpe?g|js|json|map|mjs|otf|png|svg|ttf|txt|webp|woff2?|xml)$/i;

/** API and static/image routes must keep working while the database is not set up. */
export function shouldCheckCoreSchema(pathname: string): boolean {
  if (pathname.startsWith('/_')) return false;
  if (STATIC_ASSET.test(pathname)) return false;
  const isApiOrImage =
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/img' ||
    pathname.startsWith('/img/');
  return !isApiOrImage;
}

export async function checkCoreSchema(db: D1Database): Promise<DatabaseSchemaStatus> {
  const { results } = await db
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${PLACEHOLDERS})`,
    )
    .bind(...CORE_TABLES)
    .all<{ name: string }>();

  const present = new Set(results.map((row) => row.name));
  const missing = CORE_TABLES.filter((table) => !present.has(table));
  return { ready: missing.length === 0, missing };
}

// Per-isolate cache. A successful check is cached so normal page requests do
// not pay the sqlite_master scan. A failed check is deliberately not cached:
// the next request re-checks, so the site recovers as soon as migrations run.
let schemaReady = false;

export function resetSchemaCacheForTests(): void {
  schemaReady = false;
}

export async function getSchemaStatus(db: D1Database): Promise<DatabaseSchemaStatus> {
  if (schemaReady) return { ready: true, missing: [] };

  const status = await checkCoreSchema(db);
  if (import.meta.env?.DEV && import.meta.env?.MODE === 'development') {
    console.info('[queries] schema-guard: 1');
  }
  if (status.ready) schemaReady = true;
  return status;
}

const PAGE = `<!doctype html>
<html lang="bn">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>Database not set up · ডেটাবেস সেটআপ হয়নি</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f8fafc; color: #0f172a; font: 16px/1.6 system-ui, sans-serif; }
      main { max-width: 42rem; margin: 2rem; padding: 2rem; background: #fff; border: 1px solid #e2e8f0; border-radius: 1rem; box-shadow: 0 1px 2px rgb(15 23 42 / 0.06); }
      h1 { margin: 0 0 0.75rem; font-size: 1.5rem; color: #0f766e; }
      h2 { margin: 1.5rem 0 0.5rem; font-size: 1.125rem; }
      p { margin: 0.5rem 0; }
      code { padding: 0.15rem 0.35rem; background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: 0.35rem; font-size: 0.95em; }
    </style>
  </head>
  <body>
    <main>
      <h1>ডেটাবেস সেটআপ হয়নি</h1>
      <p>Cloudflare-এ আপনার Worker → Settings → Build খুলুন। <strong>Deploy command</strong> হিসেবে <code>pnpm run deploy</code> দিন, তারপর আবার deploy (Redeploy) করুন।</p>
      <p>Deploy শেষ হলে এই পাতাটি নিজে থেকেই কাজ করবে।</p>
      <h2>Database not set up</h2>
      <p>In Cloudflare, open your Worker → Settings → Build. Set the <strong>Deploy command</strong> to <code>pnpm run deploy</code>, then redeploy.</p>
      <p>This page will work automatically after the deploy finishes.</p>
    </main>
  </body>
</html>`;

export function databaseNotReadyPage(): string {
  return PAGE;
}

export function databaseNotReadyResponse(): Response {
  return new Response(PAGE, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': '60',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}