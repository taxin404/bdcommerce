import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { z } from 'zod';
import { isD1Unavailable } from '../../lib/db-errors';
import { isAllowedOrigin } from '../../lib/http';
import { ORDER_NUMBER_PATTERN } from '../../lib/orders';
import { normalizePhone } from '../../lib/phone';
import { countRoundTrips, logQueryCount } from '../../lib/query-log';
import { hitRateLimit, rateLimitKey } from '../../lib/rate-limit';
import { badRequest, serverUnavailable, validationErrorResponse } from '../validation';

const lookupSchema = z.object({
  phone: z.string().trim().min(1).max(20),
  numbers: z.array(z.string().trim().min(6).max(32)).min(1).max(10),
});

interface SummaryRow {
  id: number;
  number: string;
  status: string;
  total: number;
  payment_method: string;
  payment_status: string;
  created_at: string;
}

interface CountRow {
  order_id: number;
  item_count: number;
  item_qty: number;
}

export const orderLookupRoutes = new Hono<{ Bindings: Env }>();

/**
 * Returns saved order summaries only when the supplied phone matches each
 * order. Read-only: one `db.batch` (orders + item counts), no D1 writes.
 */
orderLookupRoutes.post(
  '/orders/lookup',
  zValidator('json', lookupSchema, (result, c) => {
    if (!result.success) return validationErrorResponse(c, result.error);
  }),
  async (c) => {
    if (!isAllowedOrigin(c.req.raw)) {
      return c.json(
        { ok: false, error: { code: 'bad_origin', message: 'Cross-origin request rejected' } },
        403,
      );
    }

    const remoteIp = c.req.header('cf-connecting-ip')?.trim() || null;
    if (remoteIp) {
      const limit = hitRateLimit(rateLimitKey('orders-lookup', remoteIp), 10, 60_000);
      if (!limit.allowed) {
        c.header('Retry-After', String(limit.retryAfter));
        return c.json(
          {
            ok: false,
            error: {
              code: 'rate_limited',
              message: 'Too many order lookups. Please wait a minute and try again.',
            },
          },
          429,
        );
      }
    }

    const input = c.req.valid('json');
    const phone = normalizePhone(input.phone);
    if (!phone) return badRequest(c, 'invalid_phone', 'Enter a valid Bangladeshi mobile number.');

    const numbers = [
      ...new Set(
        input.numbers
          .map((number) => number.trim().toUpperCase())
          .filter((number) => ORDER_NUMBER_PATTERN.test(number)),
      ),
    ];
    if (!numbers.length) {
      return badRequest(c, 'invalid_order_number', 'Enter a valid order number.');
    }

    const placeholders = numbers.map(() => '?').join(', ');
    const { value: db, count } = countRoundTrips(c.env.DB);

    try {
      const results = await db.batch([
        db
          .prepare(
            `SELECT id, number, status, total, payment_method, payment_status, created_at
               FROM orders INDEXED BY idx_orders_phone_created_id
              WHERE phone = ? AND number IN (${placeholders})
              ORDER BY created_at DESC
              LIMIT 10`,
          )
          .bind(phone, ...numbers),
        db
          .prepare(
            `SELECT order_id, COUNT(*) AS item_count, COALESCE(SUM(qty), 0) AS item_qty
               FROM order_items
              WHERE order_id IN (
                SELECT id FROM orders WHERE phone = ? AND number IN (${placeholders})
              )
              GROUP BY order_id`,
          )
          .bind(phone, ...numbers),
      ]);

      const orders = (results[0]?.results ?? []) as SummaryRow[];
      const counts = new Map(
        ((results[1]?.results ?? []) as CountRow[]).map((row) => [row.order_id, row]),
      );

      return c.json({
        ok: true,
        data: {
          orders: orders.map((order) => ({
            number: order.number,
            status: order.status,
            total: order.total,
            payment_method: order.payment_method,
            payment_status: order.payment_status,
            created_at: order.created_at,
            item_count: counts.get(order.id)?.item_count ?? 0,
            item_qty: counts.get(order.id)?.item_qty ?? 0,
          })),
        },
      });
    } catch (error) {
      if (isD1Unavailable(error)) {
        return serverUnavailable(
          c,
          'db_unavailable',
          'Order lookup is temporarily unavailable. Please try again.',
        );
      }
      throw error;
    } finally {
      logQueryCount('orders-lookup', count());
    }
  },
);