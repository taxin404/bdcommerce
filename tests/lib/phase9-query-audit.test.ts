import { describe, expect, it } from 'vitest';
import { buildAdminDashboardQueries } from '../../src/lib/admin-dashboard';
import { SITEMAP_MAX_CATEGORIES } from '../../src/lib/sitemap';
import { createTestDb } from '../helpers/d1-sqlite';

/**
 * Phase 9 query audit on a synthetic 5,000-product shop.
 *
 * The test prints the SQLite plans and the candidate/returned row counts so a
 * reviewer can compare them with the storefront query budgets. It does not
 * pretend to measure Cloudflare wall-clock time; timings in the final report
 * come from the local CPU benchmark.
 */
const PRODUCTS = 5_000;

function seed(sqlite: ReturnType<typeof createTestDb>['sqlite']) {
  const now = new Date().toISOString();
  const category = sqlite.prepare(
    `INSERT INTO categories (id, slug, name, name_bn, parent_id, sort, active)
     VALUES (?, ?, ?, ?, ?, 0, 1)`,
  );
  category.run(1, 'clothing', 'Clothing', 'পোশাক', null);
  for (let child = 11; child <= 15; child += 1) {
    category.run(child, `clothing-${child}`, `Clothing ${child}`, null, 1);
  }
  category.run(2, 'electronics', 'Electronics', null, null);
  for (let child = 21; child <= 25; child += 1) {
    category.run(child, `electronics-${child}`, `Electronics ${child}`, null, 2);
  }

  const product = sqlite.prepare(
    `INSERT INTO products
       (id, slug, title, title_bn, description, category_id, price, compare_at_price,
        status, track_stock, attributes, featured, created_at, updated_at)
     VALUES (?, ?, ?, NULL, NULL, ?, ?, NULL, 'active', 1, NULL, ?, ?, ?)`,
  );
  const variant = sqlite.prepare(
    `INSERT INTO variants (id, product_id, sku, title, options, price, stock, active)
     VALUES (?, ?, ?, 'Default', NULL, NULL, ?, 1)`,
  );
  const children = [11, 12, 13, 14, 15];

  sqlite.exec('BEGIN');
  try {
    for (let id = 1; id <= PRODUCTS; id += 1) {
      const categoryId = id % 10 === 0 ? 2 : children[id % children.length]!;
      product.run(
        id,
        `product-${id}`,
        `Product ${id}`,
        categoryId,
        100 + (id % 900),
        id % 7 === 0 ? 1 : 0,
        now,
        now,
      );
      variant.run(id, id, `SKU-${id}`, id % 17);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

function plan(
  sqlite: ReturnType<typeof createTestDb>['sqlite'],
  sql: string,
  bindings: unknown[] = [],
): string[] {
  return (
    sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(bindings as never[])) as Array<{
      detail: string;
    }>
  ).map((row) => row.detail);
}

function scalar(
  sqlite: ReturnType<typeof createTestDb>['sqlite'],
  sql: string,
  bindings: unknown[] = [],
): number {
  const row = sqlite.prepare(sql).get(...(bindings as never[])) as { value: number };
  return Number(row.value);
}

describe('Phase 9 query audit (5,000 products)', () => {
  it('reports parent-category price sorting, low-stock, and sitemap plans', () => {
    const { sqlite, close } = createTestDb();
    try {
      seed(sqlite);

      const categoryIds = [1, 11, 12, 13, 14, 15];
      const shopSql = `SELECT p.id, p.price
                         FROM products p
                        WHERE p.status = 'active'
                          AND p.category_id IN (${categoryIds.map(() => '?').join(', ')})
                        ORDER BY p.price ASC, p.id DESC
                        LIMIT 13`;
      const shopPlan = plan(sqlite, shopSql, categoryIds);
      const parentProducts = scalar(
        sqlite,
        `SELECT COUNT(*) AS value FROM products
          WHERE status = 'active' AND category_id IN (${categoryIds.map(() => '?').join(', ')})`,
        categoryIds,
      );
      console.log(
        `[phase9-audit] parent price: candidates=${parentProducts}, returned=${Math.min(parentProducts, 13)}`,
      );
      console.log(`[phase9-audit] parent price plan: ${shopPlan.join(' | ')}`);

      const dashboard = buildAdminDashboardQueries(new Date('2026-01-01T00:00:00Z'), 5);
      const lowStock = dashboard.queries.find((query) => query.label === 'low_stock_count')!;
      const lowStockPlan = plan(sqlite, lowStock.sql, lowStock.bindings);
      const lowStockCandidates = scalar(
        sqlite,
        `SELECT COUNT(*) AS value
           FROM variants v INDEXED BY idx_variants_stock
           JOIN products p ON p.id = v.product_id
          WHERE v.active = 1 AND v.stock <= 5 AND p.track_stock = 1 AND p.status = 'active'`,
      );
      console.log(
        `[phase9-audit] low stock: candidates=${lowStockCandidates}, returned=1 aggregate`,
      );
      console.log(`[phase9-audit] low stock plan: ${lowStockPlan.join(' | ')}`);

      const sitemapSql = `SELECT c.slug
                            FROM categories c
                           WHERE c.active = 1
                             AND (
                               c.parent_id IS NULL
                               OR EXISTS (
                                 SELECT 1 FROM categories parent
                                  WHERE parent.id = c.parent_id AND parent.active = 1
                               )
                             )
                             AND (
                               EXISTS (
                                 SELECT 1 FROM products p
                                  WHERE p.status = 'active' AND p.category_id = c.id
                               )
                               OR EXISTS (
                                 SELECT 1 FROM products p
                                   JOIN categories child ON child.id = p.category_id
                                  WHERE p.status = 'active' AND child.parent_id = c.id
                               )
                             )
                           ORDER BY c.id
                           LIMIT ?`;
      const sitemapPlan = plan(sqlite, sitemapSql, [SITEMAP_MAX_CATEGORIES]);
      const sitemapCategories = (
        sqlite.prepare(sitemapSql).all(SITEMAP_MAX_CATEGORIES) as Array<{ slug: string }>
      ).length;
      console.log(
        `[phase9-audit] sitemap categories: candidates/returned=${sitemapCategories} (bounded ${SITEMAP_MAX_CATEGORIES})`,
      );
      console.log(`[phase9-audit] sitemap categories plan: ${sitemapPlan.join(' | ')}`);

      expect(parentProducts).toBeGreaterThan(4_000);
      // The planner prefers the global status/price index so it can satisfy
      // ORDER BY without a temporary sort; it filters the category while
      // walking that index. For a large active set this is a deliberate
      // trade-off between a sort and a scan.
      expect(shopPlan.join(' ')).toContain('idx_products_status_price');
      expect(shopPlan.join(' ')).not.toContain('TEMP B-TREE');
      expect(lowStockPlan.join(' ')).toContain('idx_variants_stock');
      expect(sitemapCategories).toBe(7);
      expect(sitemapPlan.join(' ')).toContain('idx_products_status_cat');
    } finally {
      close();
    }
  });
});
