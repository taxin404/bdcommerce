import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/api/app';
import { checkoutBody, jsonRequest } from '../helpers/checkout-fixtures';
import {
  createTestDb,
  countRows,
  insertProduct,
  insertSetting,
  type TestEnvironment,
} from '../helpers/d1-sqlite';

let environment: TestEnvironment | null = null;

afterEach(() => {
  environment?.close();
  environment = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function env(extra: Record<string, string> = {}): Env {
  if (!environment) throw new Error('test database is not ready');
  return { DB: environment.adapter, ...extra } as unknown as Env;
}

function enableGateway(): void {
  if (!environment) throw new Error('test database is not ready');
  insertSetting(environment.sqlite, 'payments', {
    cod: { enabled: true },
    bkash: { enabled: false, number: '', type: 'personal', qr: '' },
    nagad: { enabled: false, number: '', type: 'personal', qr: '' },
    uddoktapay: { enabled: true, api_url: 'https://pay.example.com' },
  });
  insertProduct(environment.sqlite, {
    id: 1,
    title: 'Gateway item',
    price: 1000,
    variants: [{ id: 11, title: 'M', price: null, stock: 10 }],
  });
}

async function postCheckout(
  body = checkoutBody([{ product_id: 1, variant_id: 11, qty: 1 }], {
    payment_method: 'uddoktapay',
  }),
) {
  const response = await app.request(
    '/api/checkout',
    jsonRequest(body),
    env({ UDDOKTAPAY_API_KEY: 'secret-key' }),
  );
  const payload = (await response.json()) as {
    ok: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string };
  };
  return { response, payload };
}

function stubCharge(paymentUrl = 'https://sandbox.uddoktapay.com/payment/abc') {
  const fetchMock = vi.fn(async () =>
    new Response(
      JSON.stringify({ status: true, message: 'Payment Url', payment_url: paymentUrl }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('POST /api/checkout with UddoktaPay', () => {
  it('creates a pending gateway order and returns the payment URL', async () => {
    environment = createTestDb();
    enableGateway();
    const fetchMock = stubCharge();

    const { response, payload } = await postCheckout();

    expect(response.status).toBe(201);
    expect(payload.ok).toBe(true);
    expect(payload.data?.payment_url).toBe(
      'https://sandbox.uddoktapay.com/payment/abc',
    );
    const order = environment.sqlite
      .prepare(
        'SELECT payment_method, payment_status, payment_url, total FROM orders LIMIT 1',
      )
      .get() as {
      payment_method: string;
      payment_status: string;
      payment_url: string;
      total: number;
    };
    expect(order).toEqual({
      payment_method: 'uddoktapay',
      payment_status: 'pending_verification',
      payment_url: 'https://sandbox.uddoktapay.com/payment/abc',
      total: 1060,
    });
    expect(countRows(environment.sqlite, 'order_events')).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe('https://pay.example.com/api/checkout-v2');
  });

  it('returns the stored payment URL for an idempotent retry without charging twice', async () => {
    environment = createTestDb();
    enableGateway();
    const fetchMock = stubCharge();
    const body = checkoutBody([{ product_id: 1, variant_id: 11, qty: 1 }], {
      payment_method: 'uddoktapay',
    });

    const first = await postCheckout(body);
    const second = await postCheckout(body);

    expect(first.response.status).toBe(201);
    expect(second.response.status).toBe(200);
    expect(second.payload.data?.existing).toBe(true);
    expect(second.payload.data?.payment_url).toBe(first.payload.data?.payment_url);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(countRows(environment.sqlite, 'orders')).toBe(1);
  });

  it('keeps the order pending when the gateway charge fails', async () => {
    environment = createTestDb();
    enableGateway();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('down', { status: 503 })),
    );

    const { response, payload } = await postCheckout();

    expect(response.status).toBe(201);
    expect(payload.data?.payment_url).toBeNull();
    expect(payload.data?.payment_error).toBe('unavailable');
    const order = environment.sqlite
      .prepare('SELECT payment_method, payment_status, payment_url FROM orders LIMIT 1')
      .get() as {
      payment_method: string;
      payment_status: string;
      payment_url: string | null;
    };
    expect(order).toEqual({
      payment_method: 'uddoktapay',
      payment_status: 'pending_verification',
      payment_url: null,
    });
    expect(countRows(environment.sqlite, 'order_events')).toBe(2);
    const event = environment.sqlite
      .prepare("SELECT type FROM order_events WHERE type = 'payment_charge_failed'")
      .get() as { type: string } | undefined;
    expect(event?.type).toBe('payment_charge_failed');
  });

  it('rejects the method when the gateway is not configured', async () => {
    environment = createTestDb();
    insertProduct(environment.sqlite, {
      id: 1,
      title: 'Gateway item',
      price: 1000,
      variants: [{ id: 11, title: 'M', price: null, stock: 10 }],
    });

    const { response, payload } = await postCheckout();

    expect(response.status).toBe(400);
    expect(payload.error?.code).toBe('payment_unavailable');
    expect(countRows(environment.sqlite, 'orders')).toBe(0);
  });
});
