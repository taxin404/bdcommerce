import { describe, expect, it } from 'vitest';
import { createTestDb } from '../helpers/d1-sqlite';
import { insertOrder } from '../helpers/order-fixtures';

describe('0013 customer-accounts migration', () => {
  it('sets orders.customer_id to null when a customer is deleted', () => {
    const db = createTestDb();
    const customer = db.sqlite
      .prepare(
        `INSERT INTO customers (email, name, google_sub, created_at, updated_at)
         VALUES ('a@example.com', 'Alice', NULL, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
      )
      .run();
    const customerId = Number(customer.lastInsertRowid);
    const orderId = insertOrder(db.sqlite, { number: 'BDMIG1', phone: '01712345678' });
    db.sqlite.prepare('UPDATE orders SET customer_id = ? WHERE id = ?').run(customerId, orderId);

    db.sqlite.prepare('DELETE FROM customers WHERE id = ?').run(customerId);
    expect(
      (
        db.sqlite.prepare('SELECT customer_id FROM orders WHERE id = ?').get(orderId) as {
          customer_id: number | null;
        }
      ).customer_id,
    ).toBeNull();
    db.close();
  });

  it('has the magic-link nonce/expiry columns and indexes', () => {
    const db = createTestDb();
    const columns = db.sqlite
      .prepare('PRAGMA table_info(customer_login_tokens)')
      .all() as Array<{ name: string }>;
    expect(columns.map((column) => column.name)).toContain('nonce_hash');
    const indexes = db.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
      .all() as Array<{ name: string }>;
    expect(indexes.map((index) => index.name)).toContain('idx_login_tokens_expires');
    db.close();
  });
});
