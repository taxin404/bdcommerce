import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig, mergeConfig } from '../../src/lib/config';
import { createTestDb } from '../helpers/d1-sqlite';
import { insertOrder, orderStatusCount } from '../helpers/order-fixtures';
import {
  recheckUddoktaPayOrder,
  verifyUddoktaPayOrder,
} from '../../src/lib/uddoktapay-payment';

const config = mergeConfig(defaultConfig, {
  payments: {
    ...defaultConfig.payments,
    uddoktapay: { enabled: true, api_url: 'https://pay.example.com' },
  },
});
const env = { UDDOKTAPAY_API_KEY: 'secret-key' };

function verifyPayload(overrides: Record<string, unknown> = {}) {
  return {
    status: 'COMPLETED',
    invoice_id: 'INV-1',
    amount: '1060.00',
    transaction_id: 'TRX-1',
    sender_number: '01712345678',
    payment_method: 'bkash',
    metadata: { order_number: 'BDGATEWAY1' },
    ...overrides,
  };
}

function stubVerify(payload: Record<string, unknown>, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    ),
  );
}

function gatewayOrder() {
  const db = createTestDb();
  const orderId = insertOrder(db.sqlite, {
    number: 'BDGATEWAY1',
    paymentMethod: 'uddoktapay',
    paymentStatus: 'pending_verification',
    total: 1060,
  });
  return { ...db, orderId };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('UddoktaPay order verification', () => {
  it('marks one order paid after matching the number, amount, and invoice', async () => {
    const db = gatewayOrder();
    stubVerify(verifyPayload());

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });

    expect(result).toEqual({ ok: true, state: 'paid', number: 'BDGATEWAY1' });
    const order = db.sqlite
      .prepare(
        'SELECT payment_status, payment_invoice_id, payment_trx_id, payment_sender FROM orders WHERE id = ?',
      )
      .get(db.orderId) as {
      payment_status: string;
      payment_invoice_id: string;
      payment_trx_id: string;
      payment_sender: string;
    };
    expect(order).toEqual({
      payment_status: 'paid',
      payment_invoice_id: 'INV-1',
      payment_trx_id: 'TRX-1',
      payment_sender: '01712345678',
    });
    expect(orderStatusCount(db.sqlite, db.orderId, 'payment_verified')).toBe(1);
    db.close();
  });

  it('is idempotent and never writes a second paid event', async () => {
    const db = gatewayOrder();
    stubVerify(verifyPayload());

    await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });
    stubVerify(verifyPayload());
    const second = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });

    expect(second).toEqual({ ok: true, state: 'already_paid', number: 'BDGATEWAY1' });
    expect(orderStatusCount(db.sqlite, db.orderId, 'payment_verified')).toBe(1);
    db.close();
  });

  it('rejects an amount mismatch without changing the order', async () => {
    const db = gatewayOrder();
    stubVerify(verifyPayload({ amount: '999.00' }));

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });

    expect(result).toMatchObject({ ok: false, code: 'mismatch' });
    expect(
      (
        db.sqlite
          .prepare('SELECT payment_status FROM orders WHERE id = ?')
          .get(db.orderId) as { payment_status: string }
      ).payment_status,
    ).toBe('pending_verification');
    db.close();
  });

  it('rejects an order-number mismatch', async () => {
    const db = gatewayOrder();
    stubVerify(verifyPayload({ metadata: { order_number: 'BDOTHER' } }));

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });
    expect(result).toMatchObject({ ok: false, code: 'mismatch' });
    db.close();
  });

  it('requires the order number in gateway metadata', async () => {
    const db = gatewayOrder();
    stubVerify(verifyPayload({ metadata: {} }));

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });
    expect(result).toMatchObject({ ok: false, code: 'mismatch' });
    db.close();
  });

  it('stores a pending invoice but does not mark it paid', async () => {
    const db = gatewayOrder();
    stubVerify(verifyPayload({ status: 'PENDING' }));

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });

    expect(result).toMatchObject({ ok: true, state: 'pending' });
    const order = db.sqlite
      .prepare('SELECT payment_status, payment_invoice_id FROM orders WHERE id = ?')
      .get(db.orderId) as { payment_status: string; payment_invoice_id: string };
    expect(order.payment_status).toBe('pending_verification');
    expect(order.payment_invoice_id).toBe('INV-1');
    expect(orderStatusCount(db.sqlite, db.orderId, 'payment_pending')).toBe(1);
    db.close();
  });

  it('does not let one invoice mark two orders paid', async () => {
    const db = createTestDb();
    const first = insertOrder(db.sqlite, {
      number: 'BDGATEWAY1',
      paymentMethod: 'uddoktapay',
      paymentStatus: 'pending_verification',
      total: 1060,
    });
    insertOrder(db.sqlite, {
      number: 'BDGATEWAY2',
      paymentMethod: 'uddoktapay',
      paymentStatus: 'pending_verification',
      total: 1060,
    });
    db.sqlite
      .prepare('UPDATE orders SET payment_invoice_id = ? WHERE id = ?')
      .run('INV-1', first);
    stubVerify(verifyPayload({ metadata: { order_number: 'BDGATEWAY2' } }));

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY2',
    });

    expect(result).toMatchObject({ ok: false, code: 'duplicate' });
    expect(
      (
        db.sqlite
          .prepare("SELECT payment_status FROM orders WHERE number = 'BDGATEWAY2'")
          .get() as { payment_status: string }
      ).payment_status,
    ).toBe('pending_verification');
    db.close();
  });

  it('never flips a refunded order back to paid', async () => {
    const db = gatewayOrder();
    db.sqlite
      .prepare("UPDATE orders SET payment_status = 'refunded', status = 'delivered' WHERE id = ?")
      .run(db.orderId);
    stubVerify(verifyPayload());

    const result = await verifyUddoktaPayOrder({
      db: db.db,
      env,
      config,
      invoiceId: 'INV-1',
      expectedOrderNumber: 'BDGATEWAY1',
    });

    expect(result).toMatchObject({ ok: false, code: 'invalid_state' });
    expect(
      (
        db.sqlite
          .prepare('SELECT payment_status FROM orders WHERE id = ?')
          .get(db.orderId) as { payment_status: string }
      ).payment_status,
    ).toBe('refunded');
    db.close();
  });

  it('admin recheck needs the stored invoice id and then verifies', async () => {
    const db = gatewayOrder();
    const noInvoice = await recheckUddoktaPayOrder({
      db: db.db,
      env,
      config,
      orderId: db.orderId,
    });
    expect(noInvoice).toMatchObject({ ok: false, code: 'invoice_missing' });

    db.sqlite
      .prepare('UPDATE orders SET payment_invoice_id = ? WHERE id = ?')
      .run('INV-1', db.orderId);
    stubVerify(verifyPayload());
    const result = await recheckUddoktaPayOrder({
      db: db.db,
      env,
      config,
      orderId: db.orderId,
    });
    expect(result).toEqual({ ok: true, state: 'paid', number: 'BDGATEWAY1' });
    db.close();
  });
});
