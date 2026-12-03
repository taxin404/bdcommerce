import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/api/app';
import { createTestDb, insertSetting, type TestEnvironment } from '../helpers/d1-sqlite';
import { insertOrder } from '../helpers/order-fixtures';

let environment: TestEnvironment | null = null;

afterEach(() => {
  environment?.close();
  environment = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(paid = false): { orderId: number; number: string } {
  environment = createTestDb();
  insertSetting(environment.sqlite, 'payments', {
    cod: { enabled: true },
    bkash: { enabled: false, number: '', type: 'personal', qr: '' },
    nagad: { enabled: false, number: '', type: 'personal', qr: '' },
    uddoktapay: { enabled: true, api_url: 'https://pay.example.com' },
  });
  const number = paid ? 'BDWEBHOOK1' : 'BDRETURN1';
  const orderId = insertOrder(environment.sqlite, {
    number,
    paymentMethod: 'uddoktapay',
    paymentStatus: 'pending_verification',
    total: 1060,
  });
  environment.sqlite
    .prepare('UPDATE orders SET payment_invoice_id = ? WHERE id = ?')
    .run('INV-1', orderId);
  return { orderId, number };
}

function env(): Env {
  if (!environment) throw new Error('test database is not ready');
  return {
    DB: environment.adapter,
    UDDOKTAPAY_API_KEY: 'secret-key',
    ADMIN_PASSPHRASE: 'test-passphrase-at-least-16',
  } as unknown as Env;
}

function stubCompleted() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: 'COMPLETED',
          invoice_id: 'INV-1',
          amount: '1060.00',
          transaction_id: 'TRX-1',
          sender_number: '01712345678',
          metadata: { order_number: 'BDRETURN1' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    ),
  );
}

describe('UddoktaPay return and webhook routes', () => {
  it('verifies the return and redirects to the paid order page', async () => {
    const { number } = setup();
    stubCompleted();

    const response = await app.request(
      `/api/uddoktapay/return?order=${number}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ invoice_id: 'INV-1' }).toString(),
      },
      env(),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`/order/${number}?payment=paid`);
    expect(response.headers.get('set-cookie')).toContain('ot_');
    const order = environment!.sqlite
      .prepare('SELECT payment_status FROM orders WHERE number = ?')
      .get(number) as { payment_status: string };
    expect(order.payment_status).toBe('paid');
  });

  it('keeps a plain GET return read-only even with an invoice id', async () => {
    const { number } = setup();
    const response = await app.request(
      `/api/uddoktapay/return?order=${number}&invoice_id=INV-1`,
      { method: 'GET' },
      env(),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`/order/${number}?payment=pending`);
    expect(
      (
        environment!.sqlite
          .prepare('SELECT payment_status FROM orders WHERE number = ?')
          .get(number) as { payment_status: string }
      ).payment_status,
    ).toBe('pending_verification');
  });

  it('accepts the gateway POST return body', async () => {
    const { number } = setup();
    stubCompleted();

    const response = await app.request(
      `/api/uddoktapay/return?order=${number}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ invoice_id: 'INV-1' }).toString(),
      },
      env(),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`/order/${number}?payment=paid`);
    expect(
      (
        environment!.sqlite
          .prepare('SELECT payment_status FROM orders WHERE number = ?')
          .get(number) as { payment_status: string }
      ).payment_status,
    ).toBe('paid');
  });

  it('verifies a callback that has no order query parameter', async () => {
    const { number } = setup();
    stubCompleted();

    const response = await app.request(
      '/api/uddoktapay/return',
      {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ invoice_id: 'INV-1' }).toString(),
      },
      env(),
    );

    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`/order/${number}?payment=paid`);
    expect(
      (
        environment!.sqlite
          .prepare('SELECT payment_status FROM orders WHERE number = ?')
          .get(number) as { payment_status: string }
      ).payment_status,
    ).toBe('paid');
  });

  it('redirects a missing invoice back to the order as pending', async () => {
    const { number } = setup();
    const response = await app.request(
      `/api/uddoktapay/return?order=${number}`,
      { method: 'GET' },
      env(),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`/order/${number}?payment=pending`);
  });

  it('accepts an authenticated webhook and marks the order paid', async () => {
    const { number } = setup(true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: 'COMPLETED',
            invoice_id: 'INV-1',
            amount: '1060.00',
            transaction_id: 'TRX-1',
            metadata: { order_number: number },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const response = await app.request(
      '/api/uddoktapay/webhook',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'RT-UDDOKTAPAY-API-KEY': 'secret-key',
        },
        body: JSON.stringify({ invoice_id: 'INV-1' }),
      },
      env(),
    );

    expect(response.status).toBe(200);
    const order = environment!.sqlite
      .prepare('SELECT payment_status FROM orders WHERE number = ?')
      .get(number) as { payment_status: string };
    expect(order.payment_status).toBe('paid');
  });

  it('rejects a webhook with the wrong API key without calling the gateway', async () => {
    setup(true);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await app.request(
      '/api/uddoktapay/webhook',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'RT-UDDOKTAPAY-API-KEY': 'wrong',
        },
        body: JSON.stringify({ invoice_id: 'INV-1' }),
      },
      env(),
    );

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
