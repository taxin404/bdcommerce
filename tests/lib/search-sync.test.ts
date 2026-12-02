import { describe, expect, it } from 'vitest';
import { syncProductFts } from '../../src/lib/search';
import { createTestDb, insertProduct } from '../helpers/d1-sqlite';

interface Call {
  sql: string;
  args: unknown[];
}

function fakeDb(product: Record<string, unknown> | null) {
  const calls: Call[] = [];
  const batches: unknown[][] = [];

  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          calls.push({ sql, args });
          return {
            first: async () => product,
            all: async () => ({ results: [{ sku: 'DRAFT-1', active: 1 }] }),
            run: async () => ({ success: true }),
          };
        },
      };
    },
    async batch(statements: unknown[]) {
      batches.push(statements);
      return statements.map(() => ({ success: true, results: [] }));
    },
  } as unknown as D1Database;

  return { db, calls, batches };
}

describe('syncProductFts', () => {
  it('indexes drafts as well as active products and includes the slug', async () => {
    const { db, calls, batches } = fakeDb({
      slug: 'draft-product',
      title: 'Draft Product',
      title_bn: null,
      description: null,
      description_bn: null,
    });

    await syncProductFts(db, 7);

    expect(calls[0]?.sql).toContain('SELECT slug, title');
    expect(calls[0]?.args).toEqual([7]);
    expect(calls[1]?.sql).toContain('SELECT sku, active FROM variants');
    expect(calls[2]?.sql).toContain('DELETE FROM product_fts WHERE rowid = ?');
    expect(calls[3]?.sql).toContain('INSERT INTO product_fts');
    expect(calls[3]?.sql).toContain('slug');
    expect(calls[3]?.args).toContain('draft-product');
    expect(calls[3]?.args).toContain('DRAFT-1');
    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(2);
  });

  it('removes a missing product without inserting a row', async () => {
    const { db, calls, batches } = fakeDb(null);

    await syncProductFts(db, 9);

    expect(calls).toHaveLength(2);
    expect(calls[1]?.sql).toContain('DELETE FROM product_fts');
    expect(batches).toHaveLength(0);
  });

  it('keeps the old index row when the atomic write fails', async () => {
    const { db, sqlite, adapter } = createTestDb();
    insertProduct(sqlite, { id: 5, title: 'Atomic', price: 100 });
    sqlite
      .prepare(
        `INSERT INTO product_fts (rowid, title, title_bn, description, description_bn, skus, slug)
         VALUES (5, 'Old title', '', '', '', '', 'atomic')`,
      )
      .run();

    adapter.failWhenSqlIncludes = 'INSERT INTO product_fts';

    await expect(syncProductFts(db, 5)).rejects.toThrow();
    const row = sqlite
      .prepare('SELECT title FROM product_fts WHERE rowid = 5')
      .get() as { title: string };
    expect(row.title).toBe('Old title');
  });
});
