import { describe, expect, it } from 'vitest';
import {
  cacheConfig,
  getCachedConfig,
  loadConfigFromRows,
  loadConfigRows,
} from '../../src/lib/config';
import { buildSnapshot } from '../../src/lib/snapshot';
import { createTestDb, insertSetting } from '../helpers/d1-sqlite';

function percentile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
}

function measure(run: () => void, iterations: number): { p50: number; p95: number; mean: number } {
  for (let index = 0; index < 10; index += 1) run();

  const samples: number[] = [];
  for (let index = 0; index < iterations; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }

  return {
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    mean: samples.reduce((sum, value) => sum + value, 0) / samples.length,
  };
}

function insertSnapshotCatalog(
  sqlite: ReturnType<typeof createTestDb>['sqlite'],
  count: number,
): void {
  const now = new Date('2026-01-01T00:00:00.000Z').toISOString();
  sqlite.exec('BEGIN');
  try {
    sqlite
      .prepare(
        `INSERT INTO categories (id, slug, name, name_bn, parent_id, sort, active)
         VALUES (1, 'bench', 'Bench', NULL, NULL, 0, 1)`,
      )
      .run();
    const product = sqlite.prepare(
      `INSERT INTO products
         (id, slug, title, title_bn, description, category_id, price, compare_at_price,
          status, track_stock, attributes, featured, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, 1, ?, NULL, 'active', 1, ?, ?, ?, ?)`,
    );
    const variant = sqlite.prepare(
      `INSERT INTO variants (id, product_id, sku, title, options, price, stock, active)
       VALUES (?, ?, ?, 'Default', NULL, NULL, 5, 1)`,
    );
    for (let id = 1; id <= count; id += 1) {
      product.run(
        id,
        `bench-${id}`,
        `Bench ${id}`,
        'A benchmark product description.',
        id * 10,
        null,
        id % 4 === 0 ? 1 : 0,
        now,
        now,
      );
      variant.run(id, id, `BENCH-${id}`);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

describe.skipIf(process.env.BENCH !== '1')('config CPU benchmark', () => {
  it('compares a cold parse with a cached lookup', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Benchmark Shop', bn: 'বেঞ্চমার্ক শপ' });
    insertSetting(sqlite, 'tagline', { en: 'Quality goods', bn: 'ভালো পণ্য' });
    insertSetting(sqlite, 'shipping', {
      zones: [
        { id: 'dhaka', label: { en: 'Dhaka', bn: 'ঢাকা' }, fee: 60 },
        { id: 'outside', label: { en: 'Outside', bn: 'ঢাকার বাইরে' }, fee: 120 },
      ],
      districtZones: { Dhaka: 'dhaka' },
      fallbackZone: 'outside',
      freeShippingOver: 2000,
    });
    insertSetting(sqlite, 'home_sections', [
      { type: 'hero', title: { en: 'Welcome', bn: 'স্বাগতম' }, text: { en: 'Shop', bn: 'কিনুন' } },
      { type: 'featured', title: { en: 'Featured', bn: 'ফিচার্ড' } },
    ]);

    const rows = await loadConfigRows(db);
    const parsed = loadConfigFromRows(rows);
    cacheConfig(db, parsed);

    const cold = measure(() => loadConfigFromRows(rows), 200);
    const warm = measure(() => {
      const config = getCachedConfig(db);
      if (!config) throw new Error('cache miss');
    }, 200);

    console.log(
      `[cpu] config parse p50=${cold.p50.toFixed(4)}ms p95=${cold.p95.toFixed(4)}ms; ` +
        `cached p50=${warm.p50.toFixed(4)}ms p95=${warm.p95.toFixed(4)}ms; ` +
        `p50 reduction=${(cold.p50 / Math.max(warm.p50, 0.000001)).toFixed(1)}x`,
    );

    expect(parsed.name.en).toBe('Benchmark Shop');
    expect(warm.p50).toBeLessThan(cold.p50);
  });

  it('measures a 2,000-product snapshot build', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Snapshot Bench', bn: 'স্ন্যাপশট বেঞ্চ' });
    insertSnapshotCatalog(sqlite, 2_000);

    // Warm the module and the SQLite page cache.
    await buildSnapshot(db);

    const samples: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      const start = performance.now();
      const snapshot = await buildSnapshot(db);
      samples.push(performance.now() - start);
      expect(snapshot.products).toHaveLength(2_000);
    }

    console.log(
      `[cpu] snapshot 2000 products: p50=${percentile(samples, 0.5).toFixed(2)}ms ` +
        `p95=${percentile(samples, 0.95).toFixed(2)}ms`,
    );
  });
});
