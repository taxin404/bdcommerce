import type { SiteConfig } from './config';
import { errorMessage, isD1Unavailable } from './db-errors';
import {
  readUddoktaPayConfig,
  verifyUddoktaPayPayment,
  type GatewayErrorCode,
} from './uddoktapay';

export type GatewayVerifyCode =
  | 'not_configured'
  | 'not_found'
  | 'invoice_missing'
  | 'mismatch'
  | 'invalid_state'
  | 'duplicate'
  | 'gateway_pending'
  | 'gateway_failed'
  | 'gateway_error'
  | 'db_unavailable';

export type GatewayVerifyResult =
  | { ok: true; state: 'paid' | 'already_paid' | 'pending'; number: string }
  | {
      ok: false;
      code: GatewayVerifyCode;
      message?: string;
      gatewayCode?: GatewayErrorCode;
      status?: number;
    };

interface GatewayOrderRow {
  id: number;
  number: string;
  status: string;
  payment_method: string;
  payment_status: string;
  total: number;
  payment_invoice_id: string | null;
}

function isGuardError(message: string): boolean {
  return /order_transition_guard/i.test(message) && /CHECK constraint failed/i.test(message);
}

function isInvoiceConflict(message: string): boolean {
  return /idx_orders_payment_invoice|payment_invoice_id/i.test(message);
}

function isDuplicateTrx(message: string): boolean {
  return /duplicate_payment_trx/i.test(message);
}

function amountMatches(expected: number, received: string): boolean {
  const amount = Number(received);
  return Number.isFinite(amount) && Math.abs(amount - expected) < 0.01;
}

async function loadOrder(
  db: D1Database,
  number: string,
): Promise<GatewayOrderRow | null> {
  return db
    .prepare(
      `SELECT id, number, status, payment_method, payment_status, total,
              payment_invoice_id
         FROM orders WHERE number = ? LIMIT 1`,
    )
    .bind(number.toUpperCase())
    .first<GatewayOrderRow>();
}

async function recordMismatch(
  db: D1Database,
  orderId: number,
  message: string,
  now: string,
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO order_events (order_id, type, message, created_at)
         VALUES (?, 'payment_mismatch', ?, ?)`,
      )
      .bind(orderId, message.slice(0, 500), now)
      .run();
  } catch {
    // The admin still sees the API error; a failed audit event must not hide it.
  }
}

async function markPending(
  db: D1Database,
  order: GatewayOrderRow,
  invoiceId: string,
  now: string,
): Promise<GatewayVerifyResult> {
  if (order.payment_invoice_id) {
    return { ok: true, state: 'pending', number: order.number };
  }
  try {
    const result = await db
      .prepare(
        `UPDATE orders SET payment_invoice_id = ?, updated_at = ?
          WHERE id = ? AND payment_method = 'uddoktapay'
            AND payment_invoice_id IS NULL`,
      )
      .bind(invoiceId, now, order.id)
      .run();
    if (result.meta.changes) {
      await db
        .prepare(
          `INSERT INTO order_events (order_id, type, message, created_at)
           VALUES (?, 'payment_pending', ?, ?)`,
        )
        .bind(order.id, `UddoktaPay invoice ${invoiceId}`, now)
        .run();
    }
  } catch (error) {
    if (isD1Unavailable(error)) return { ok: false, code: 'db_unavailable' };
    // A unique/race conflict is harmless: the other request stored the same invoice.
  }
  return { ok: true, state: 'pending', number: order.number };
}

/**
 * Verifies the gateway payment server-side and marks exactly one order paid.
 * The amount, order number, and invoice id must all match; an idempotent retry
 * returns already_paid without writing another event.
 */
export async function verifyUddoktaPayOrder(input: {
  db: D1Database;
  env: Pick<Env, 'UDDOKTAPAY_API_KEY'>;
  config: SiteConfig;
  invoiceId: string;
  expectedOrderNumber?: string | null;
  recordMismatch?: boolean;
  now?: string;
}): Promise<GatewayVerifyResult> {
  const gateway = readUddoktaPayConfig(input.env, input.config);
  if (!gateway) return { ok: false, code: 'not_configured' };

  const verified = await verifyUddoktaPayPayment({
    gateway,
    invoiceId: input.invoiceId,
  });
  if (!verified.ok) {
    return {
      ok: false,
      code: 'gateway_error',
      gatewayCode: verified.code,
      status: verified.status,
    };
  }

  const payment = verified.data;
  const expected = input.expectedOrderNumber?.trim().toUpperCase() || null;
  const fromMetadata = payment.orderNumber?.trim().toUpperCase() || null;

  // The return URL's ?order= value is user-controlled. The gateway metadata
  // must carry the order number, and it must agree with the expected order.
  if (!fromMetadata) {
    return { ok: false, code: 'mismatch', message: 'Missing gateway order number' };
  }
  if (expected && expected !== fromMetadata) {
    return { ok: false, code: 'mismatch', message: 'Order number does not match' };
  }
  const orderNumber = fromMetadata;

  let order: GatewayOrderRow | null;
  try {
    order = await loadOrder(input.db, orderNumber);
  } catch (error) {
    if (isD1Unavailable(error)) return { ok: false, code: 'db_unavailable' };
    throw error;
  }
  if (!order) return { ok: false, code: 'not_found' };

  const now = input.now ?? new Date().toISOString();
  const mismatch = async (message: string): Promise<GatewayVerifyResult> => {
    if (input.recordMismatch) await recordMismatch(input.db, order!.id, message, now);
    return { ok: false, code: 'mismatch', message };
  };

  if (order.payment_method !== 'uddoktapay') {
    return mismatch('Order is not an UddoktaPay order');
  }
  if (order.status === 'cancelled' || order.status === 'returned') {
    return { ok: false, code: 'invalid_state', message: 'Order is no longer open' };
  }
  if (payment.invoiceId !== input.invoiceId) {
    return mismatch('Invoice id does not match');
  }
  if (!amountMatches(order.total, payment.amount)) {
    return mismatch('Amount does not match the order total');
  }
  if (order.payment_invoice_id && order.payment_invoice_id !== input.invoiceId) {
    return mismatch('Order already has a different invoice');
  }

  if (order.payment_status === 'paid') {
    return { ok: true, state: 'already_paid', number: order.number };
  }

  if (payment.status === 'PENDING') {
    return markPending(input.db, order, input.invoiceId, now);
  }
  if (payment.status !== 'COMPLETED') {
    return { ok: false, code: 'gateway_failed', message: `Gateway status ${payment.status}` };
  }

  try {
    const duplicate = await input.db
      .prepare(
        `SELECT id FROM orders
          WHERE payment_invoice_id = ? AND id <> ? LIMIT 1`,
      )
      .bind(input.invoiceId, order.id)
      .first<{ id: number }>();
    if (duplicate) return { ok: false, code: 'duplicate' };
  } catch (error) {
    if (isD1Unavailable(error)) return { ok: false, code: 'db_unavailable' };
    throw error;
  }

  try {
    const results = await input.db.batch([
      input.db
        .prepare(
          `UPDATE orders
              SET payment_status = 'paid',
                  payment_trx_id = ?,
                  payment_sender = ?,
                  payment_invoice_id = ?,
                  updated_at = ?
            WHERE id = ?
              AND payment_method = 'uddoktapay'
              AND payment_status IN ('unpaid', 'pending_verification')
              AND status NOT IN ('cancelled', 'returned')`,
        )
        .bind(
          payment.transactionId,
          payment.senderNumber,
          input.invoiceId,
          now,
          order.id,
        ),
      input.db.prepare(
        'INSERT OR REPLACE INTO order_transition_guard (id, ok) VALUES (1, changes() = 1)',
      ),
      input.db
        .prepare(
          `INSERT INTO order_events (order_id, type, message, created_at)
           VALUES (?, 'payment_verified', ?, ?)`,
        )
        .bind(order.id, `UddoktaPay invoice ${input.invoiceId}`, now),
    ]);

    if (!results[0]?.meta.changes) {
      const current = await loadOrder(input.db, order.number);
      if (current?.payment_status === 'paid') {
        return { ok: true, state: 'already_paid', number: order.number };
      }
      return { ok: false, code: 'invalid_state' };
    }
  } catch (error) {
    const message = errorMessage(error);
    if (isGuardError(message)) {
      const current = await loadOrder(input.db, order.number).catch(() => null);
      if (current?.payment_status === 'paid') {
        return { ok: true, state: 'already_paid', number: order.number };
      }
      return { ok: false, code: 'invalid_state' };
    }
    if (isInvoiceConflict(message)) return { ok: false, code: 'duplicate' };
    if (isDuplicateTrx(message)) return { ok: false, code: 'duplicate' };
    if (isD1Unavailable(error)) return { ok: false, code: 'db_unavailable' };
    throw error;
  }

  return { ok: true, state: 'paid', number: order.number };
}

/** Admin "Re-check payment": needs the invoice id stored by a return/webhook. */
export async function recheckUddoktaPayOrder(input: {
  db: D1Database;
  env: Pick<Env, 'UDDOKTAPAY_API_KEY'>;
  config: SiteConfig;
  orderId: number;
  now?: string;
}): Promise<GatewayVerifyResult> {
  let order: {
    number: string;
    payment_method: string;
    payment_invoice_id: string | null;
  } | null;
  try {
    order = await input.db
      .prepare(
        `SELECT number, payment_method, payment_invoice_id
           FROM orders WHERE id = ? LIMIT 1`,
      )
      .bind(input.orderId)
      .first();
  } catch (error) {
    if (isD1Unavailable(error)) return { ok: false, code: 'db_unavailable' };
    throw error;
  }

  if (!order) return { ok: false, code: 'not_found' };
  if (order.payment_method !== 'uddoktapay') {
    return { ok: false, code: 'mismatch', message: 'Not an UddoktaPay order' };
  }
  if (!order.payment_invoice_id) {
    return {
      ok: false,
      code: 'invoice_missing',
      message: 'No invoice id yet; the customer must return from the gateway first.',
    };
  }

  return verifyUddoktaPayOrder({
    db: input.db,
    env: input.env,
    config: input.config,
    invoiceId: order.payment_invoice_id,
    expectedOrderNumber: order.number,
    recordMismatch: true,
    now: input.now,
  });
}
