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
});