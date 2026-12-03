import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { openD1Circuit } from '../lib/d1-breaker';
import { isD1Unavailable } from '../lib/db-errors';
import { TimeoutError } from '../lib/timeout';
import type { AdminEnv } from './middleware/admin';
import { accountRoutes } from './routes/account';
import { adminRoutes } from './routes/admin';
import { cartRoutes } from './routes/cart';
import { checkoutRoutes } from './routes/checkout';
import { couponRoutes } from './routes/coupons';
import { healthRoutes } from './routes/health';
import { imageRoutes } from './routes/images';
import { orderLookupRoutes } from './routes/orders';
import { trackRoutes } from './routes/track';
import { uddoktapayRoutes } from './routes/uddoktapay';

export const app = new Hono<AdminEnv>();

app.use('/api/cart/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

app.use('/api/checkout', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.use('/api/track', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.use('/api/coupons/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.use('/api/orders/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.use('/api/uddoktapay/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.use('/api/account/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.route('/api', healthRoutes);
app.route('/api', cartRoutes);
app.route('/api', checkoutRoutes);
app.route('/api', couponRoutes);
app.route('/api', trackRoutes);
app.route('/api', orderLookupRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/uddoktapay', uddoktapayRoutes);

app.use('/api/admin/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

app.route('/api/admin', adminRoutes);
app.route('/img', imageRoutes);

app.notFound((c) =>
  c.json({ ok: false, error: { code: 'not_found', message: 'Not found' } }, 404),
);

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    const code = error.status === 400 ? 'invalid_request' : 'http_error';
    return c.json(
      { ok: false, error: { code, message: error.message || 'Request rejected' } },
      error.status,
    );
  }

  if (error instanceof TimeoutError) {
    return c.json(
      {
        ok: false,
        error: {
          code: 'storage_unavailable',
          message: 'Storage is slow right now. Try again.',
        },
      },
      503,
      { 'Retry-After': '30' },
    );
  }

  if (isD1Unavailable(error)) {
    openD1Circuit();
    return c.json(
      {
        ok: false,
        error: { code: 'db_unavailable', message: 'The database is unavailable right now.' },
      },
      503,
      { 'Retry-After': '30' },
    );
  }

  console.error(error);
  return c.json(
    { ok: false, error: { code: 'internal_error', message: 'Something went wrong' } },
    500,
  );
});
