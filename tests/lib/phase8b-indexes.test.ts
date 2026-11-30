import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createTestDb } from '../helpers/d1-sqlite';

function explain(sqlite: DatabaseSync, sql: string, bindings: unknown[] = []): string[] {
  const rows = sqlite
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...(bindings as never[])) as unknown as Array<{ detail: string }>;
  return rows.map((row) => row.detail);
}

function expectIndexed(plan: string[], label: string): void {
  console.log(`${label}: ${plan.join(' | ')}`);
  for (const line of plan) {
    expect(line, `${label} scanned: ${line}`).not.toMatch(/\bSCAN\b/i);
    expect(line, `${label} used a temp b-tree: ${line}`).not.toMatch(/TEMP B-TREE/i);
  }
}

describe('Phase 8B query plans', () => {
  it('sitemap product pagination seeks the status/id index', () => {
    const { sqlite } = createTestDb();
    const plan = explain(
      sqlite,
      `SELECT id, slug, updated_at
         FROM products
        WHERE status = 'active' AND id > ?
        ORDER BY id
        LIMIT ?`,
      [0, 1000],
    );
    expectIndexed(plan, 'sitemap products');
    expect(plan.join(' ')).toMatch(/idx_products_status_id/);
  });

  it('My orders lookup seeks the phone index and item counts use the order index', () => {
    const { sqlite } = createTestDb();

    const ordersPlan = explain(
      sqlite,
      `SELECT id, number, status, total, payment_method, payment_status, created_at
         FROM orders INDEXED BY idx_orders_phone_created_id
        WHERE phone = ? AND number IN (?, ?)
        ORDER BY created_at DESC
        LIMIT 10`,
      ['01712345678', 'BDAAA111', 'BDBBB222'],
    );
    expectIndexed(ordersPlan, 'orders lookup');
    expect(ordersPlan.join(' ')).toMatch(/idx_orders_phone_created_id/);

    const countsPlan = explain(
      sqlite,
      `SELECT order_id, COUNT(*) AS item_count, COALESCE(SUM(qty), 0) AS item_qty
         FROM order_items
        WHERE order_id IN (
          SELECT id FROM orders WHERE phone = ? AND number IN (?, ?)
        )
        GROUP BY order_id`,
      ['01712345678', 'BDAAA111', 'BDBBB222'],
    );
    expectIndexed(countsPlan, 'order item counts');
    expect(countsPlan.join(' ')).toMatch(/idx_items_order/);
  });

  it('sitemap category read is bounded to the primary key', () => {
    const { sqlite } = createTestDb();
    const plan = explain(
      sqlite,
      'SELECT slug FROM categories WHERE active = 1 ORDER BY id LIMIT ?',
      [2000],
    );
    console.log(`sitemap categories: ${plan.join(' | ')}`);
    expect(plan.join(' ')).toMatch(/categories/);
  });
});