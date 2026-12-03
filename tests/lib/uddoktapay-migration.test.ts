import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

const migrations = readdirSync('migrations')
  .filter((file) => file.endsWith('.sql'))
  .sort();

function applyUpTo(version: string, sqlite: DatabaseSync): void {
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const file of migrations.filter((name) => name < version)) {
    sqlite.exec(readFileSync(join('migrations', file), 'utf8'));
  }
}

function insertOrder(sqlite: DatabaseSync, number: string, method = 'bkash'): number {
  const now = new Date().toISOString();
  const result = sqlite
    .prepare(
      `INSERT INTO orders (
         number, status, customer_name, phone, address, subtotal, shipping_fee,
         total, payment_method, payment_status, created_at, updated_at
       ) VALUES (?, 'pending', 'Test', '01712345678', 'House 1', 100, 60, 160, ?, ?, ?, ?)`,
    )
    .run(number, method, method === 'cod' ? 'unpaid' : 'pending_verification', now, now);
  return Number(result.lastInsertRowid);
}

describe('0012 UddoktaPay migration', () => {
  it('preserves orders, items, and events while widening the payment method', () => {
    const sqlite = new DatabaseSync(':memory:');
    applyUpTo('0012_uddoktapay.sql', sqlite);

    const orderId = insertOrder(sqlite, 'BDUPGRADE1');
    sqlite
      .prepare(
        `INSERT INTO order_items (order_id, product_id, title_snapshot, unit_price, qty, line_total)
         VALUES (?, 1, 'Item', 100, 1, 100)`,
      )
      .run(orderId);
    sqlite
      .prepare(`INSERT INTO order_events (order_id, type, created_at) VALUES (?, 'created', ?)`)
      .run(orderId, new Date().toISOString());

    sqlite.exec(readFileSync(join('migrations', '0012_uddoktapay.sql'), 'utf8'));

    expect(
      (sqlite.prepare('SELECT COUNT(*) AS count FROM orders').get() as { count: number }).count,
    ).toBe(1);
    expect(
      (sqlite.prepare('SELECT COUNT(*) AS count FROM order_items').get() as { count: number })
        .count,
    ).toBe(1);
    expect(
      (sqlite.prepare('SELECT COUNT(*) AS count FROM order_events').get() as { count: number })
        .count,
    ).toBe(1);
    expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const gatewayId = insertOrder(sqlite, 'BDUPGRADE2', 'uddoktapay');
    expect(
      (
        sqlite
          .prepare('SELECT payment_method FROM orders WHERE id = ?')
          .get(gatewayId) as { payment_method: string }
      ).payment_method,
    ).toBe('uddoktapay');

    expect(() => insertOrder(sqlite, 'BDUPGRADE3', 'unknown')).toThrow();
  });

  it('blocks a transaction id reused across payment methods', () => {
    const sqlite = new DatabaseSync(':memory:');
    applyUpTo('0012_uddoktapay.sql', sqlite);
    sqlite.exec(readFileSync(join('migrations', '0012_uddoktapay.sql'), 'utf8'));

    const wallet = insertOrder(sqlite, 'BDTRX1', 'bkash');
    const gateway = insertOrder(sqlite, 'BDTRX2', 'uddoktapay');
    sqlite.prepare('UPDATE orders SET payment_trx_id = ? WHERE id = ?').run('TRX-SAME', wallet);
    expect(() =>
      sqlite.prepare('UPDATE orders SET payment_trx_id = ? WHERE id = ?').run('TRX-SAME', gateway),
    ).toThrow(/duplicate_payment_trx/);
  });

  it('keeps the invoice id unique when it is present', () => {
    const sqlite = new DatabaseSync(':memory:');
    applyUpTo('0012_uddoktapay.sql', sqlite);
    sqlite.exec(readFileSync(join('migrations', '0012_uddoktapay.sql'), 'utf8'));

    const first = insertOrder(sqlite, 'BDINV1', 'uddoktapay');
    const second = insertOrder(sqlite, 'BDINV2', 'uddoktapay');
    sqlite.prepare('UPDATE orders SET payment_invoice_id = ? WHERE id = ?').run('INV-1', first);
    expect(() =>
      sqlite.prepare('UPDATE orders SET payment_invoice_id = ? WHERE id = ?').run('INV-1', second),
    ).toThrow(/UNIQUE/i);
  });
});
