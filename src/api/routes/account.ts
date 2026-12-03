import { zValidator } from '@hono/zod-validator';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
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
import { isAllowedOrigin } from '../../lib/http';
import { hitRateLimit, rateLimitKey } from '../../lib/rate-limit';

type AccountContext = Context<{ Bindings: Env }>;
const OAUTH_STATE_COOKIE = 'bd_oauth_state';
const LOGIN_NONCE_COOKIE = 'bd_login_nonce';
const tokenPattern = /^[a-f0-9]{64}$/i;

const emailStartSchema = z.object({
  email: z.string().trim().max(200),
  locale: z.enum(['bn', 'en']).optional(),
});
const emailVerifySchema = z.object({
  token: z.string().regex(tokenPattern),
  nonce: z.string().regex(tokenPattern),
});
const claimSchema = z.object({
  order_number: z
    .string()
    .trim()
    .min(6)
    .max(32)
    .regex(/^[A-Za-z0-9]+$/),
  phone: z.string().trim().min(11).max(20),
});
const addressSchema = z.object({
  label: z.string().trim().max(40).optional().nullable(),
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(11).max(20),
  division: z.string().trim().max(80).optional().nullable(),
  district: z.string().trim().max(80).optional().nullable(),
  upazila: z.string().trim().max(80).optional().nullable(),
  address: z.string().trim().min(5).max(500),
  is_default: z.boolean().optional(),
});
const addressIdSchema = z.object({ id: z.coerce.number().int().positive() });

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
  if (!config.accounts.enabled) return c.redirect('/404', 303);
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
  const next = safeNextPath(encodedNext ?? '/account');

  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.redirect('/account/login?error=unavailable', 303);
  }
  if (!config.accounts.enabled) return c.redirect('/404', 303);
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

accountRoutes.post('/email/start', zValidator('json', emailStartSchema), async (c) => {
  if (!isAllowedOrigin(c.req.raw)) return c.json({ ok: false, error: { code: 'bad_origin' } }, 403);
  const input = c.req.valid('json');
  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  if (!config.accounts.enabled) {
    return c.json({ ok: false, error: { code: 'not_found' } }, 404);
  }
  const emailConfig = readEmailAccountConfig(c.env, config);
  if (!emailConfig) {
    return c.json({ ok: false, error: { code: 'email_unavailable' } }, 400);
  }

  const ip = c.req.header('cf-connecting-ip')?.trim() || null;
  if (ip && !hitRateLimit(rateLimitKey('account-email-ip', ip), 5, 15 * 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }
  const email = normalizeEmail(input.email);
  if (!email) return c.json({ ok: false, error: { code: 'invalid_email' } }, 400);
  if (!hitRateLimit(rateLimitKey('account-email-global', email), 5, 15 * 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }
  if (ip && !hitRateLimit(rateLimitKey('account-email-pair', `${ip}:${email}`), 3, 15 * 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }

  let token: string;
  let nonce: string;
  try {
    ({ token, nonce } = await createEmailLoginToken({ db: c.env.DB, email }));
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }

  // Bind the one-time token to the browser that requested it. This blocks
  // login CSRF: a victim cannot complete a token minted in an attacker's
  // browser because the HttpOnly nonce cookie is different.
  c.header(
    'Set-Cookie',
    `${LOGIN_NONCE_COOKIE}=${nonce}; Path=/; Max-Age=900; HttpOnly; SameSite=Lax${secureRequest(c) ? '; Secure' : ''}`,
  );

  const locale = input.locale ?? config.locale.default;
  const link = `${new URL(c.req.url).origin}/account/verify?token=${token}`;
  const sent = await sendMagicLinkEmail({
    apiKey: emailConfig.apiKey,
    from: emailConfig.from,
    to: email,
    link,
    locale,
    shopName: config.name[locale] || config.name.en,
  });
  if (!sent.ok) {
    return c.json({ ok: false, error: { code: 'email_unavailable' } }, 503);
  }
  return c.json({ ok: true });
});

accountRoutes.post(
  '/email/verify',
  zValidator('form', emailVerifySchema, (result, c) => {
    if (!result.success) return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }),
  async (c) => {
    if (!isAllowedOrigin(c.req.raw)) {
      return c.json({ ok: false, error: { code: 'bad_origin' } }, 403);
    }
    let config;
    try {
      config = await loadConfig(c.env.DB);
    } catch {
      return c.redirect('/account/login?error=unavailable', 303);
    }
    if (!config.accounts.enabled) return c.redirect('/404', 303);

    const token = (c.req.valid('form') as { token: string }).token;
    const nonce = (c.req.valid('form') as { nonce: string }).nonce;
    let email: string | null = null;
    try {
      email = await consumeEmailLoginToken({ db: c.env.DB, token, nonce });
    } catch {
      return c.redirect('/account/login?error=unavailable', 303);
    }
    if (!email) return c.redirect('/account/login?error=email_invalid', 303);

    const customer = await findOrCreateEmailCustomer({ db: c.env.DB, email });
    if (!customer) return c.redirect('/account/login?error=unavailable', 303);
    await setCustomerSession(c, customer);
    return c.redirect('/account', 303);
  },
);

accountRoutes.post('/logout', (c) => {
  if (!isAllowedOrigin(c.req.raw)) return c.json({ ok: false, error: { code: 'bad_origin' } }, 403);
  c.header('Set-Cookie', serializeClearedCustomerCookie(secureRequest(c)));
  return c.json({ ok: true });
});

accountRoutes.post('/claim', zValidator('json', claimSchema), async (c) => {
  if (!isAllowedOrigin(c.req.raw)) return c.json({ ok: false, error: { code: 'bad_origin' } }, 403);
  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  if (!config.accounts.enabled) {
    return c.json({ ok: false, error: { code: 'not_found' } }, 404);
  }
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);

  const ip = c.req.header('cf-connecting-ip')?.trim() || null;
  if (ip && !hitRateLimit(rateLimitKey('account-claim', ip), 10, 60_000).allowed) {
    return c.json({ ok: false, error: { code: 'rate_limited' } }, 429);
  }

  const input = c.req.valid('json');
  const result = await claimOrder({
    db: c.env.DB,
    customerId: session.id,
    number: input.order_number,
    phone: input.phone,
  });
  if (result.ok) return c.json({ ok: true, data: { state: result.state } });
  const status = result.code === 'not_found' ? 404 : result.code === 'other_customer' ? 409 : 403;
  return c.json({ ok: false, error: { code: result.code } }, status);
});

accountRoutes.get('/addresses', async (c) => {
  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  if (!config.accounts.enabled) {
    return c.json({ ok: false, error: { code: 'not_found' } }, 404);
  }
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);
  const addresses = await listAddresses(c.env.DB, session.id);
  return c.json({ ok: true, data: { addresses } });
});

accountRoutes.post('/addresses', zValidator('json', addressSchema), async (c) => {
  if (!isAllowedOrigin(c.req.raw)) return c.json({ ok: false, error: { code: 'bad_origin' } }, 403);
  let config;
  try {
    config = await loadConfig(c.env.DB);
  } catch {
    return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
  }
  if (!config.accounts.enabled) {
    return c.json({ ok: false, error: { code: 'not_found' } }, 404);
  }
  const session = await readCustomerSession(c.req.raw, c.env);
  if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);

  const input = c.req.valid('json');
  const saved = await addAddress({
    db: c.env.DB,
    customerId: session.id,
    address: {
      label: input.label ?? null,
      name: input.name,
      phone: input.phone,
      division: input.division ?? null,
      district: input.district ?? null,
      upazila: input.upazila ?? null,
      address: input.address,
      isDefault: input.is_default ?? false,
    },
  });
  if (!saved) return c.json({ ok: false, error: { code: 'invalid_address' } }, 400);
  return c.json({ ok: true, data: { address: saved } }, 201);
});

accountRoutes.delete(
  '/addresses/:id',
  zValidator('param', addressIdSchema, (result, c) => {
    if (!result.success) return c.json({ ok: false, error: { code: 'invalid_request' } }, 400);
  }),
  async (c) => {
    if (!isAllowedOrigin(c.req.raw)) return c.json({ ok: false, error: { code: 'bad_origin' } }, 403);
    let config;
    try {
      config = await loadConfig(c.env.DB);
    } catch {
      return c.json({ ok: false, error: { code: 'db_unavailable' } }, 503);
    }
    if (!config.accounts.enabled) {
      return c.json({ ok: false, error: { code: 'not_found' } }, 404);
    }
    const session = await readCustomerSession(c.req.raw, c.env);
    if (!session) return c.json({ ok: false, error: { code: 'unauthorized' } }, 401);
    const deleted = await deleteAddress({
      db: c.env.DB,
      customerId: session.id,
      id: c.req.valid('param').id,
    });
    if (!deleted) return c.json({ ok: false, error: { code: 'not_found' } }, 404);
    return c.json({ ok: true });
  },
);

export { CUSTOMER_COOKIE_NAME };
