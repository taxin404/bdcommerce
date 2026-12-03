import { Hono, type Context } from 'hono';
import { loadConfig } from '../../lib/config';
import {
  createOrderToken,
  orderCookieName,
  orderCookiePath,
  parseSaltValue,
  serializeOrderCookie,
} from '../../lib/order-token';
import { ORDER_NUMBER_PATTERN } from '../../lib/orders';
import { hitRateLimit, rateLimitKey } from '../../lib/rate-limit';
import { readUddoktaPayConfig } from '../../lib/uddoktapay';
import { verifyUddoktaPayOrder } from '../../lib/uddoktapay-payment';

export const uddoktapayRoutes = new Hono<{ Bindings: Env }>();

type GatewayContext = Context<{ Bindings: Env }>;

function clientIp(c: GatewayContext): string | null {
  return c.req.header('cf-connecting-ip')?.trim() || null;
}

function safeEqual(first: string, second: string): boolean {
  if (first.length !== second.length) return false;
  let diff = 0;
  for (let index = 0; index < first.length; index += 1) {
    diff |= first.charCodeAt(index) ^ second.charCodeAt(index);
  }
  return diff === 0;
}

async function setOrderCookie(c: GatewayContext, number: string): Promise<void> {
  const saltRow = await c.env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'ip_hash_salt' LIMIT 1",
  )
    .first<{ value: string }>()
    .catch(() => null);
  const salt = parseSaltValue(saltRow?.value);
  const passphrase = c.env.ADMIN_PASSPHRASE ?? '';
  if (!salt || !passphrase) return;

  try {
    const token = await createOrderToken({ passphrase, salt, number });
    c.header(
      'Set-Cookie',
      serializeOrderCookie({
        name: orderCookieName(number),
        value: token,
        path: orderCookiePath(number),
        secure: new URL(c.req.url).protocol === 'https:',
      }),
    );
  } catch {
    // The order page falls back to the phone form.
  }
}

function redirectOrder(c: GatewayContext, number: string, state: string) {
  return c.redirect(
    `/order/${encodeURIComponent(number)}?payment=${encodeURIComponent(state)}`,
    303,
  );
}

async function returnHandler(c: GatewayContext) {
  const ip = clientIp(c);
  if (ip && !hitRateLimit(rateLimitKey('uddoktapay-return', ip), 30, 60_000).allowed) {
    return c.redirect('/checkout?payment=rate_limited', 303);
  }

  const rawOrder = (c.req.query('order') ?? '').toUpperCase();
  const orderNumber = ORDER_NUMBER_PATTERN.test(rawOrder) ? rawOrder : null;

  let invoiceId = c.req.query('invoice_id') ?? '';
  if (!invoiceId && c.req.method === 'POST') {
    try {
      if ((c.req.header('content-type') ?? '').includes('application/json')) {
        const body = (await c.req.json()) as unknown;
        if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
          const value = (body as Record<string, unknown>).invoice_id;
          if (typeof value === 'string') invoiceId = value;
        }
      } else {
        const body = await c.req.parseBody();
        const value = body.invoice_id;
        if (typeof value === 'string') invoiceId = value;
      }
    } catch {
      // Leave it empty; the redirect below explains the failure.
    }
  }
  if (!invoiceId.trim()) {
    return orderNumber
      ? redirectOrder(c, orderNumber, 'pending')
      : c.redirect('/checkout?payment=pending', 303);
  }

  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return orderNumber
      ? redirectOrder(c, orderNumber, 'unavailable')
      : c.redirect('/checkout?payment=unavailable', 303);
  }

  const result = await verifyUddoktaPayOrder({
    db: c.env.DB,
    env: c.env,
    config,
    invoiceId: invoiceId.trim(),
    expectedOrderNumber: orderNumber,
  });

  if (result.ok) {
    await setOrderCookie(c, result.number);
    return redirectOrder(c, result.number, result.state === 'pending' ? 'pending' : 'paid');
  }

  if (result.code === 'not_found') {
    return c.redirect('/checkout?payment=invalid', 303);
  }
  if (result.code === 'mismatch' || result.code === 'duplicate') {
    return orderNumber
      ? redirectOrder(c, orderNumber, 'mismatch')
      : c.redirect('/checkout?payment=mismatch', 303);
  }
  if (result.code === 'invalid_state') {
    return orderNumber
      ? redirectOrder(c, orderNumber, 'cancelled')
      : c.redirect('/checkout?payment=cancelled', 303);
  }
  return orderNumber
    ? redirectOrder(c, orderNumber, 'unavailable')
    : c.redirect('/checkout?payment=unavailable', 303);
}

// UddoktaPay is configured with return_type=POST. A plain GET is read-only:
// it only sends the customer back to the order page. This keeps the AGENTS
// "zero D1 writes on GET" rule true even for payment callbacks.
uddoktapayRoutes.get('/return', (c) => {
  const rawOrder = (c.req.query('order') ?? '').toUpperCase();
  const orderNumber = ORDER_NUMBER_PATTERN.test(rawOrder) ? rawOrder : null;
  return orderNumber
    ? redirectOrder(c, orderNumber, 'pending')
    : c.redirect('/checkout?payment=pending', 303);
});
uddoktapayRoutes.post('/return', returnHandler);

uddoktapayRoutes.post('/webhook', async (c) => {
  const ip = clientIp(c);
  if (ip && !hitRateLimit(rateLimitKey('uddoktapay-webhook', ip), 60, 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }

  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  const gateway = readUddoktaPayConfig(c.env, config);
  if (!gateway) {
    return c.json({ ok: false, error: { code: 'not_configured' } }, 503);
  }

  const headerKey = c.req.header('RT-UDDOKTAPAY-API-KEY') ?? '';
  if (!safeEqual(headerKey, gateway.apiKey)) {
    return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }
  const invoiceId =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).invoice_id
      : null;
  if (typeof invoiceId !== 'string' || !invoiceId.trim()) {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }

  const result = await verifyUddoktaPayOrder({
    db: c.env.DB,
    env: c.env,
    config,
    invoiceId: invoiceId.trim(),
  });

  if (result.ok) {
    return c.json({ ok: true, data: { state: result.state } });
  }
  if (result.code === 'db_unavailable') {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  if (result.code === 'not_found') {
    return c.json({ ok: false, error: { code: 'not_found' } }, 404);
  }
  if (result.code === 'mismatch' || result.code === 'duplicate') {
    return c.json({ ok: false, error: { code: 'payment_mismatch' } }, 409);
  }
  if (result.code === 'gateway_error') {
    return c.json({ ok: false, error: { code: 'gateway_unavailable' } }, 502);
  }
  return c.json({ ok: false, error: { code: result.code } }, 409);
});
