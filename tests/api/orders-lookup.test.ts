import { afterEach, describe, expect, it } from 'vitest';
import { app } from '../../src/api/app';
import { jsonRequest } from '../helpers/checkout-fixtures';
import { createTestDb, type TestEnvironment } from '../helpers/d1-sqlite';
import { insertOrder, insertOrderItem } from '../helpers/order-fixtures';

let environment: TestEnvironment | null = null;

afterEach(() => {
  environment?.close();
  environment = null;
});

function env(): Env {
  if (!environment) throw new Error('test database is not ready');
  return { DB: environment.adapter } as unknown as Env;
}

function setup() {
  environment = createTestDb();
  const { sqlite, adapter } = environment;

  const first = insertOrder(sqlite, {
    number: 'BDAAA111',
    phone: '01712345678',
    total: 1060,
    createdAt: '2026-11-28T10:00:00.000Z',
  });
  insertOrderItem(sqlite, first, { qty: 2 });
  insertOrderItem(sqlite, first, { qty: 1 });

  const second = insertOrder(sqlite, {
    number: 'BDBBB222',
    phone: '01712345678',
    total: 500,
    createdAt: '2026-11-27T10:00:00.000Z',
  });
  insertOrderItem(sqlite, second, { qty: 4 });

  insertOrder(sqlite, { number: 'BDCCC333', phone: '01899999999', total: 999 });

  return { adapter, db: adapter };
}

describe('POST /api/orders/lookup', () => {
  it('returns only orders that match the confirmed phone number', async () => {
    const { adapter } = setup();
    const before = adapter.roundTrips;

    const response = await app.request(
      '/api/orders/lookup',
      jsonRequest({
        phone: '01712345678',
        numbers: ['BDAAA111', 'BDBBB222', 'BDCCC333'],
      }),
      env(),
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      ok: boolean;
      data: { orders: Array<{ number: string; item_qty: number }> };
    };
    expect(payload.ok).toBe(true);
    expect(payload.data.orders.map((order) => order.number)).toEqual([
      'BDAAA111',
      'BDBBB222',
    ]);
    expect(payload.data.orders[0]?.item_qty).toBe(3);
    expect(adapter.roundTrips - before).toBe(1);
  });

  it('returns nothing for a wrong phone number', async () => {
    setup();
    const response = await app.request(
      '/api/orders/lookup',
      jsonRequest({ phone: '01899999999', numbers: ['BDAAA111', 'BDBBB222'] }),
      env(),
    );

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: { orders: unknown[] } };
    expect(payload.data.orders).toEqual([]);
  });

  it('rejects an invalid phone number', async () => {
    setup();
    const response = await app.request(
      '/api/orders/lookup',
      jsonRequest({ phone: '123', numbers: ['BDAAA111'] }),
      env(),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe('invalid_phone');
  });

  it('rejects a request with no usable order numbers', async () => {
    setup();
    const response = await app.request(
      '/api/orders/lookup',
      jsonRequest({ phone: '01712345678', numbers: ['<script>'] }),
      env(),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe('invalid_order_number');
  });

  it('rejects more than ten saved numbers', async () => {
    setup();
    const numbers = Array.from({ length: 12 }, (_, index) => `BDBULK${index}`);
    const response = await app.request(
      '/api/orders/lookup',
      jsonRequest({ phone: '01712345678', numbers }),
      env(),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe('validation_error');
  });
});