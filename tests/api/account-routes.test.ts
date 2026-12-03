import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/api/app';
import { checkoutBody, jsonRequest } from '../helpers/checkout-fixtures';
import {
  createTestDb,
  insertProduct,
  insertSetting,
  type TestEnvironment,
} from '../helpers/d1-sqlite';
import { insertOrder } from '../helpers/order-fixtures';

let environment: TestEnvironment | null = null;

afterEach(() => {
  environment?.close();
  environment = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(): void {
  environment = createTestDb();
  insertSetting(environment.sqlite, 'accounts', {
    enabled: true,
    google_client_id: '123-abc.apps.googleusercontent.com',
    magic_link_enabled: true,
    email_from: 'shop@example.com',
  });
}

function env(): Env {
  if (!environment) throw new Error('test database is not ready');
  return {
    DB: environment.adapter,
    ADMIN_PASSPHRASE: 'test-passphrase-at-least-16',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    RESEND_API_KEY: 'resend-key',
  } as unknown as Env;
}

function customerCookie(response: Response): string {
  const header = response.headers.get('set-cookie') ?? '';
  const match = header.match(/bd_customer=([^;]+)/);
  if (!match) throw new Error(`No customer cookie in ${header}`);
  return `bd_customer=${match[1]}`;
}

describe('customer account routes', () => {
  it('completes Google sign-in and creates one customer', async () => {
    setup();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: 'access-token' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              sub: 'google-sub-1',
              email: 'google@example.com',
              name: 'Google User',
              email_verified: true,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        ),
    );

    const response = await app.request(
      '/api/account/google/callback?state=STATE&code=CODE',
      { headers: { cookie: 'bd_oauth_state=STATE|%2Faccount' } },
      env(),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account');
    expect(customerCookie(response)).toContain('bd_customer=');
    const customer = environment!.sqlite
      .prepare('SELECT email, google_sub FROM customers LIMIT 1')
      .get() as { email: string; google_sub: string };
    expect(customer).toEqual({ email: 'google@example.com', google_sub: 'google-sub-1' });
  });

  it('rejects a Google state mismatch without calling Google', async () => {
    setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await app.request(
      '/api/account/google/callback?state=WRONG&code=CODE',
      { headers: { cookie: 'bd_oauth_state=EXPECTED|%2Faccount' } },
      env(),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account/login?error=google_failed');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an unverified Google email', async () => {
    setup();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: 'access-token' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              sub: 'google-sub-1',
              email: 'google@example.com',
              name: 'Google User',
              email_verified: false,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        ),
    );

    const response = await app.request(
      '/api/account/google/callback?state=STATE&code=CODE',
      { headers: { cookie: 'bd_oauth_state=STATE|%2Faccount' } },
      env(),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('/account/login?error=google_failed');
    expect(
      (environment!.sqlite.prepare('SELECT COUNT(*) AS count FROM customers').get() as {
        count: number;
      }).count,
    ).toBe(0);
  });

  it('creates and consumes a single-use email magic link', async () => {
    setup();
    let sentBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        sentBody = String(init?.body ?? '');
        return new Response(JSON.stringify({ id: 'email-1' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    const start = await app.request(
      '/api/account/email/start',
      jsonRequest({ email: 'Magic@Example.com' }),
      env(),
    );
    expect(start.status).toBe(200);
    const token = sentBody.match(/token=([a-f0-9]{64})/)?.[1];
    const nonce = start.headers.get('set-cookie')?.match(/bd_login_nonce=([a-f0-9]{64})/)?.[1];
    expect(token).toBeTruthy();
    expect(nonce).toBeTruthy();

    const wrongNonce = await app.request(
      '/api/account/email/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: token!, nonce: 'f'.repeat(64) }).toString(),
      },
      env(),
    );
    expect(wrongNonce.status).toBe(303);
    expect(wrongNonce.headers.get('location')).toBe('/account/login?error=email_invalid');

    const crossOrigin = await app.request(
      '/api/account/email/verify',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://evil.example',
        },
        body: new URLSearchParams({ token: token!, nonce: nonce! }).toString(),
      },
      env(),
    );
    expect(crossOrigin.status).toBe(403);

    const verify = await app.request(
      '/api/account/email/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: token!, nonce: nonce! }).toString(),
      },
      env(),
    );
    expect(verify.status).toBe(303);
    expect(verify.headers.get('location')).toBe('/account');
    const cookie = customerCookie(verify);
    expect(cookie).toContain('bd_customer=');

    const second = await app.request(
      '/api/account/email/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: token!, nonce: nonce! }).toString(),
      },
      env(),
    );
    expect(second.status).toBe(303);
    expect(second.headers.get('location')).toBe('/account/login?error=email_invalid');

    const customer = environment!.sqlite
      .prepare('SELECT email FROM customers LIMIT 1')
      .get() as { email: string };
    expect(customer.email).toBe('magic@example.com');
  });

  it('claims an order and manages saved addresses with the session', async () => {
    setup();
    const customer = await environment!.db
      .prepare(
        `INSERT INTO customers (email, name, google_sub, created_at, updated_at)
         VALUES ('a@example.com', 'Alice', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      )
      .run();
    const customerId = Number(customer.meta.last_row_id);
    const orderId = insertOrder(environment!.sqlite, {
      number: 'BDACCOUNT1',
      phone: '01712345678',
      total: 1060,
    });

    const { createCustomerToken } = await import('../../src/lib/customer-auth');
    const token = await createCustomerToken({
      passphrase: 'test-passphrase-at-least-16',
      session: { id: customerId, email: 'a@example.com', name: 'Alice' },
    });
    const cookie = `bd_customer=${token}`;

    const claim = await app.request(
      '/api/account/claim',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ order_number: 'BDACCOUNT1', phone: '01712345678' }),
      },
      env(),
    );
    expect(claim.status).toBe(200);
    expect(
      (
        environment!.sqlite
          .prepare('SELECT customer_id FROM orders WHERE id = ?')
          .get(orderId) as { customer_id: number }
      ).customer_id,
    ).toBe(customerId);

    const add = await app.request(
      '/api/account/addresses',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({
          label: 'Home',
          name: 'Alice',
          phone: '01712345678',
          division: 'Dhaka',
          district: 'Dhaka',
          upazila: 'Savar',
          address: 'House 1, Savar',
          is_default: true,
        }),
      },
      env(),
    );
    expect(add.status).toBe(201);
    const added = (await add.json()) as { data: { address: { id: number } } };
    const list = await app.request(
      '/api/account/addresses',
      { headers: { cookie } },
      env(),
    );
    expect(list.status).toBe(200);

    const remove = await app.request(
      `/api/account/addresses/${added.data.address.id}`,
      { method: 'DELETE', headers: { cookie } },
      env(),
    );
    expect(remove.status).toBe(200);
  });

  it('does not attach a customer when accounts are disabled', async () => {
    setup();
    insertSetting(environment!.sqlite, 'accounts', {
      enabled: false,
      google_client_id: '',
      magic_link_enabled: false,
      email_from: '',
    });
    const customer = await environment!.db
      .prepare(
        `INSERT INTO customers (email, name, google_sub, created_at, updated_at)
         VALUES ('disabled@example.com', 'Disabled', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      )
      .run();
    const customerId = Number(customer.meta.last_row_id);
    insertProduct(environment!.sqlite, {
      id: 1,
      title: 'Item',
      price: 1000,
      variants: [{ id: 11, title: 'M', stock: 10 }],
    });
    const { createCustomerToken } = await import('../../src/lib/customer-auth');
    const token = await createCustomerToken({
      passphrase: 'test-passphrase-at-least-16',
      session: { id: customerId, email: 'disabled@example.com', name: 'Disabled' },
    });

    const response = await app.request(
      '/api/checkout',
      {
        ...jsonRequest(checkoutBody([{ product_id: 1, variant_id: 11, qty: 1 }])),
        headers: { 'content-type': 'application/json', cookie: `bd_customer=${token}` },
      },
      env(),
    );
    expect(response.status).toBe(201);
    expect(
      (
        environment!.sqlite.prepare('SELECT customer_id FROM orders LIMIT 1').get() as {
          customer_id: number | null;
        }
      ).customer_id,
    ).toBeNull();
  });

  it('returns 404 when account APIs are disabled', async () => {
    setup();
    insertSetting(environment!.sqlite, 'accounts', {
      enabled: false,
      google_client_id: '',
      magic_link_enabled: false,
      email_from: '',
    });
    const response = await app.request(
      '/api/account/addresses',
      { headers: { cookie: 'bd_customer=anything' } },
      env(),
    );
    expect(response.status).toBe(404);
  });

  it('attaches a signed-in customer to a new checkout order', async () => {
    setup();
    const customer = await environment!.db
      .prepare(
        `INSERT INTO customers (email, name, google_sub, created_at, updated_at)
         VALUES ('buyer@example.com', 'Buyer', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      )
      .run();
    const customerId = Number(customer.meta.last_row_id);
    insertProduct(environment!.sqlite, {
      id: 1,
      title: 'Item',
      price: 1000,
      variants: [{ id: 11, title: 'M', stock: 10 }],
    });
    const { createCustomerToken } = await import('../../src/lib/customer-auth');
    const token = await createCustomerToken({
      passphrase: 'test-passphrase-at-least-16',
      session: { id: customerId, email: 'buyer@example.com', name: 'Buyer' },
    });

    const response = await app.request(
      '/api/checkout',
      {
        ...jsonRequest(checkoutBody([{ product_id: 1, variant_id: 11, qty: 1 }])),
        headers: {
          'content-type': 'application/json',
          cookie: `bd_customer=${token}`,
        },
      },
      env(),
    );
    expect(response.status).toBe(201);
    const order = environment!.sqlite
      .prepare('SELECT customer_id FROM orders LIMIT 1')
      .get() as { customer_id: number };
    expect(order.customer_id).toBe(customerId);
  });
});
