import { Hono, type Context } from 'hono';
import { loadConfig } from '../../lib/config';
import {
  googleRedirectUri,
  readEmailAccountConfig,
  readGoogleAccountConfig,
  safeNextPath,
} from '../../lib/account-config';
import {
  CUSTOMER_COOKIE_NAME,
  createCustomerToken,
  readCustomerSession,
  serializeClearedCustomerCookie,
  serializeCustomerCookie,
} from '../../lib/customer-auth';
import { consumeEmailLoginToken, createEmailLoginToken } from '../../lib/customer-login';
import {
  addAddress,
  claimOrder,
  deleteAddress,
  findOrCreateEmailCustomer,
  listAddresses,
  normalizeEmail,
  upsertGoogleCustomer,
} from '../../lib/customers';
import { sendMagicLinkEmail } from '../../lib/email';
import { parseCookieHeader } from '../../lib/auth';
import { hitRateLimit, rateLimitKey } from '../../lib/rate-limit';

type AccountContext = Context<{ Bindings: Env }>;
const OAUTH_STATE_COOKIE = 'bd_oauth_state';

function secureRequest(c: AccountContext): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

function randomState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let value = '';
  for (const byte of bytes) value += byte.toString(16).padStart(2, '0');
  return value;
}

async function setCustomerSession(
  c: AccountContext,
  customer: { id: number; email: string; name: string | null },
): Promise<void> {
  const passphrase = c.env.ADMIN_PASSPHRASE ?? '';
  if (!passphrase) return;
  const token = await createCustomerToken({
    passphrase,
    session: { id: customer.id, email: customer.email, name: customer.name },
  });
  c.header(
    'Set-Cookie',
    serializeCustomerCookie({ token, secure: secureRequest(c) }),
  );
}

async function googleFetch(url: string, init: RequestInit): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const accountRoutes = new Hono<{ Bindings: Env }>();

accountRoutes.get('/google/start', async (c) => {
  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.redirect('/account/login?error=unavailable', 303);
  }
  const google = readGoogleAccountConfig(c.env, config);
  if (!google) return c.redirect('/account/login?error=google_unavailable', 303);

  const state = randomState();
  const next = safeNextPath(c.req.query('next'));
  c.header(
    'Set-Cookie',
    `${OAUTH_STATE_COOKIE}=${state}|${encodeURIComponent(next)}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${secureRequest(c) ? '; Secure' : ''}`,
  );
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', google.clientId);
  url.searchParams.set('redirect_uri', googleRedirectUri(new URL(c.req.url).origin));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');
  return c.redirect(url.href, 303);
});

accountRoutes.get('/google/callback', async (c) => {
  const cookie = parseCookieHeader(c.req.header('cookie') ?? null, OAUTH_STATE_COOKIE);
  const state = c.req.query('state') ?? '';
  if (!cookie || !state) return c.redirect('/account/login?error=google_failed', 303);
  const [expectedState, encodedNext] = cookie.split('|');
  if (!expectedState || expectedState !== state) {
    return c.redirect('/account/login?error=google_failed', 303);
  }
  const next = safeNextPath(encodedNext ? decodeURIComponent(encodedNext) : '/account');

  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.redirect('/account/login?error=unavailable', 303);
  }
  const google = readGoogleAccountConfig(c.env, config);
  const code = c.req.query('code');
  if (!google || !code) return c.redirect('/account/login?error=google_failed', 303);

  const tokenResponse = await googleFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: google.clientId,
      client_secret: google.clientSecret,
      redirect_uri: googleRedirectUri(new URL(c.req.url).origin),
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenResponse?.ok) return c.redirect('/account/login?error=google_failed', 303);
  const tokenData = (await tokenResponse.json().catch(() => null)) as {
    access_token?: unknown;
  } | null;
  if (typeof tokenData?.access_token !== 'string') {
    return c.redirect('/account/login?error=google_failed', 303);
  }

  const userResponse = await googleFetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userResponse?.ok) return c.redirect('/account/login?error=google_failed', 303);
  const profile = (await userResponse.json().catch(() => null)) as {
    sub?: unknown;
    email?: unknown;
    name?: unknown;
    email_verified?: unknown;
  } | null;
  if (
    typeof profile?.sub !== 'string' ||
    typeof profile.email !== 'string' ||
    profile.email_verified !== true
  ) {
    return c.redirect('/account/login?error=google_failed', 303);
  }
  const email = normalizeEmail(profile.email);
  if (!email) return c.redirect('/account/login?error=google_failed', 303);

  const customer = await upsertGoogleCustomer({
    db: c.env.DB,
    email,
    name: typeof profile.name === 'string' ? profile.name.slice(0, 100) : null,
    googleSub: profile.sub,
  });
  if (!customer) return c.redirect('/account/login?error=google_failed', 303);
  await setCustomerSession(c, customer);
  return c.redirect(next, 303);
});

accountRoutes.post('/email/start', async (c) => {
  const ip = c.req.header('cf-connecting-ip')?.trim() || null;
  if (ip && !hitRateLimit(rateLimitKey('account-email', ip), 5, 15 * 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }

  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  const emailConfig = readEmailAccountConfig(c.env, config);
  if (!emailConfig) {
    return c.json({ ok: false, error: { code: 'email_unavailable' } }, 400);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }
  const rawEmail =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).email
      : null;
  const email = typeof rawEmail === 'string' ? normalizeEmail(rawEmail) : null;
  if (!email) return c.json({ ok: false, error: { code: 'invalid_email' } }, 400);
  if (ip && !hitRateLimit(rateLimitKey(`account-email-${email}`, ip), 3, 15 * 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }

  let token: string;
  try {
    ({ token } = await createEmailLoginToken({ db: c.env.DB, email }));
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  const link = `${new URL(c.req.url).origin}/account/verify?token=${token}`;
  const sent = await sendMagicLinkEmail({
    apiKey: emailConfig.apiKey,
    from: emailConfig.from,
    to: email,
    link,
    shopName: config.name.en || config.name.bn,
  });
  if (!sent.ok) {
    return c.json({ ok: false, error: { code: 'email_unavailable' } }, 503);
  }
  return c.json({ ok: true });
});

accountRoutes.post('/email/verify', async (c) => {
  let token = '';
  try {
    const body = await c.req.parseBody();
    if (typeof body.token === 'string') token = body.token;
  } catch {
    // The verify page posts a form; a malformed body is invalid.
  }
  let email: string | null = null;
  try {
    email = await consumeEmailLoginToken({ db: c.env.DB, token });
  } catch {
    return c.redirect('/account/login?error=unavailable', 303);
  }
  if (!email) return c.redirect('/account/login?error=email_invalid', 303);

  const customer = await findOrCreateEmailCustomer({ db: c.env.DB, email });
  if (!customer) return c.redirect('/account/login?error=unavailable', 303);
  await setCustomerSession(c, customer);
  return c.redirect('/account', 303);
});

accountRoutes.post('/logout', (c) => {
  c.header(
    'Set-Cookie',
    serializeClearedCustomerCookie(secureRequest(c)),
  );
  return c.json({ ok: true });
});

accountRoutes.post('/claim', async (c) => {
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);

  const ip = c.req.header('cf-connecting-ip')?.trim() || null;
  if (ip && !hitRateLimit(rateLimitKey('account-claim', ip), 10, 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }
  const record =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const number = typeof record.order_number === 'string' ? record.order_number : '';
  const phone = typeof record.phone === 'string' ? record.phone : '';
  if (!number || !phone) {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }

  const result = await claimOrder({
    db: c.env.DB,
    customerId: session.id,
    number,
    phone,
  });
  if (result.ok) return c.json({ ok: true, data: { state: result.state } });
  const status = result.code === 'not_found' ? 404 : result.code === 'other_customer' ? 409 : 403;
  return c.json({ ok: false, error: { code: result.code } }, status);
});

accountRoutes.get('/addresses', async (c) => {
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);
  const addresses = await listAddresses(c.env.DB, session.id);
  return c.json({ ok: true, data: { addresses } });
});

accountRoutes.post('/addresses', async (c) => {
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }
  const record =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const address = {
    label: typeof record.label === 'string' ? record.label : null,
    name: typeof record.name === 'string' ? record.name : '',
    phone: typeof record.phone === 'string' ? record.phone : '',
    division: typeof record.division === 'string' ? record.division : null,
    district: typeof record.district === 'string' ? record.district : null,
    upazila: typeof record.upazila === 'string' ? record.upazila : null,
    address: typeof record.address === 'string' ? record.address : '',
    isDefault: record.is_default === true,
  };
  const saved = await addAddress({
    db: c.env.DB,
    customerId: session.id,
    address,
  });
  if (!saved) return c.json({ ok: false, error: { code: 'invalid_address' } }, 400);
  return c.json({ ok: true, data: { address: saved } }, 201);
});

accountRoutes.delete('/addresses/:id', async (c) => {
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);
  const id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id) || id <= 0) {
    return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }
  const deleted = await deleteAddress({ db: c.env.DB, customerId: session.id, id });
  if (!deleted) return c.json({ ok: false, error: { code: 'not_found' } }, 404);
  return c.json({ ok: true });
});

export { CUSTOMER_COOKIE_NAME };
