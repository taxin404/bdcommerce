import { describe, expect, it } from 'vitest';
import {
  cacheConfig,
  getCachedConfig,
  loadConfigFromRows,
  loadConfigRows,
} from '../../src/lib/config';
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
});
