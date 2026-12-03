import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSnapshot,
  invalidateSnapshotMemory,
  markSnapshotDirty,
  markSnapshotFailure,
  markSnapshotSuccess,
  parseSnapshot,
  PUBLIC_CONFIG_KEYS,
  readSnapshotStatus,
  readSnapshot,
  scheduleSnapshot,
  SNAPSHOT_MAX_ATTRIBUTES,
  SNAPSHOT_MAX_BYTES,
  SNAPSHOT_MAX_DESCRIPTION,
  SNAPSHOT_MAX_PRODUCTS,
  shouldRefreshSnapshot,
  snapshotKey,
  writeSnapshot,
} from '../../src/lib/snapshot';
import { FakeSnapshotBucket } from '../helpers/fake-r2';
import { createTestDb, insertProduct, insertSetting } from '../helpers/d1-sqlite';

const NOW = new Date('2026-01-01T00:00:00.000Z');

function insertBulkProducts(
  sqlite: ReturnType<typeof createTestDb>['sqlite'],
  count: number,
  options: { description?: string; attributes?: string; featured?: (id: number) => boolean } = {},
): void {
  const statement = sqlite.prepare(
    `INSERT INTO products
       (id, slug, title, title_bn, description, description_bn, category_id, price,
        compare_at_price, status, track_stock, attributes, featured, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL, 'active', 1, ?, ?, ?, ?)`,
  );
  const now = NOW.toISOString();
  sqlite.exec('BEGIN');
  try {
    for (let id = 1; id <= count; id += 1) {
      statement.run(
        id,
        `product-${id}`,
        `Product ${id}`,
        `পণ্য ${id}`,
        options.description ?? null,
        null,
        id * 10,
        options.attributes ?? null,
        options.featured?.(id) ? 1 : 0,
        now,
        now,
      );
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}

describe('public snapshot', () => {
  beforeEach(() => invalidateSnapshotMemory());

  it('contains only the public settings keys', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Public Shop', bn: 'পাবলিক শপ' });
    insertSetting(sqlite, 'tagline', { en: 'Public tagline', bn: 'পাবলিক ট্যাগলাইন' });
    insertSetting(sqlite, 'snapshot_id', '11111111-1111-1111-1111-111111111111');
    insertSetting(sqlite, 'tracking', { fbPixelId: '1234567890', capi: true });
    insertSetting(sqlite, 'fraud', {
      enabled: true,
      orderLimitPerPhone24h: 7,
      orderLimitPerIp24h: 70,
      advancePaymentForFlaggedPhones: true,
    });
    insertSetting(sqlite, 'smtp_password', 'private-sentinel-smtp');
    insertSetting(sqlite, 'admin_only_flag', 'private-sentinel-admin');
    insertSetting(sqlite, 'snapshot_updated_at', 'private-sentinel-updated');
    insertSetting(sqlite, 'snapshot_dirty_at', 'private-sentinel-dirty');
    insertSetting(sqlite, 'snapshot_ok', false);
    insertSetting(sqlite, 'home_sections', [
      { type: 'hero', title: { en: 'Welcome', bn: 'স্বাগতম' } },
    ]);

    const snapshot = await buildSnapshot(db, { now: NOW });
    const serialized = JSON.stringify(snapshot);

    expect(Object.keys(snapshot).sort()).toEqual(
      ['categories', 'config', 'generatedAt', 'products', 'sections', 'truncated', 'version'],
    );
    expect(Object.keys(snapshot.config).sort()).toEqual([...PUBLIC_CONFIG_KEYS].sort());
    for (const secret of [
      'fbPixelId',
      'orderLimitPerPhone24h',
      'advancePaymentForFlaggedPhones',
      'private-sentinel-smtp',
      'private-sentinel-admin',
      'private-sentinel-updated',
      'private-sentinel-dirty',
      'snapshot_id',
      'snapshot_ok',
    ]) {
      expect(serialized).not.toContain(secret);
    }
    expect(snapshot.config).not.toHaveProperty('tracking');
    expect(snapshot.config).not.toHaveProperty('fraud');
    expect(snapshot.generatedAt).toBe(NOW.toISOString());
  });

  it('caps active products at the free-plan limit, featured first', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Bulk Shop', bn: 'বাল্ক শপ' });
    const newest = SNAPSHOT_MAX_PRODUCTS + 5;
    insertBulkProducts(sqlite, newest, {
      featured: (id) => id === newest || id === newest - 1,
    });

    const snapshot = await buildSnapshot(db, { now: NOW });

    expect(snapshot.products).toHaveLength(SNAPSHOT_MAX_PRODUCTS);
    expect(snapshot.products[0]?.id).toBe(newest);
    expect(snapshot.products[1]?.id).toBe(newest - 1);
    expect(snapshot.truncated).toBe(true);
  });

  it('marks truncation when a product exceeds the per-product variant cap', async () => {
    const { db, sqlite } = createTestDb();
    insertProduct(sqlite, {
      id: 1,
      title: 'Many variants',
      price: 100,
      variants: Array.from({ length: 21 }, (_, index) => ({
        id: index + 1,
        title: `Variant ${index + 1}`,
        stock: 1,
      })),
    });

    const snapshot = await buildSnapshot(db, { now: NOW });
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.products[0]?.variants).toHaveLength(20);
  });

  it('keeps the serialized snapshot under 3 MB and truncates fields', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Big Shop', bn: 'বড় শপ' });
    insertBulkProducts(sqlite, 700, {
      description: 'd'.repeat(4_500),
      attributes: JSON.stringify({ note: 'a'.repeat(2_200) }),
    });

    const snapshot = await buildSnapshot(db, { now: NOW });
    const size = new TextEncoder().encode(JSON.stringify(snapshot)).length;

    expect(size).toBeLessThanOrEqual(SNAPSHOT_MAX_BYTES);
    expect(snapshot.truncated).toBe(true);
    expect(snapshot.products.length).toBeLessThan(700);
    for (const product of snapshot.products) {
      expect(product.description?.length ?? 0).toBeLessThanOrEqual(SNAPSHOT_MAX_DESCRIPTION);
      expect(product.attributes?.length ?? 0).toBeLessThanOrEqual(SNAPSHOT_MAX_ATTRIBUTES);
    }
  });
});

describe('snapshot status flags', () => {
  it('is stale when missing or failed, fresh after a successful rewrite', async () => {
    const { db } = createTestDb();

    expect(await readSnapshotStatus(db)).toMatchObject({
      ok: false,
      updatedAt: null,
      stale: true,
    });

    await markSnapshotDirty(db, '2026-01-01T00:00:01.000Z');
    expect(await readSnapshotStatus(db)).toMatchObject({
      ok: false,
      dirtyAt: '2026-01-01T00:00:01.000Z',
      stale: true,
    });

    await markSnapshotSuccess(db, '2026-01-01T00:00:02.000Z');
    expect(await readSnapshotStatus(db)).toMatchObject({
      ok: true,
      updatedAt: '2026-01-01T00:00:02.000Z',
      stale: false,
    });

    await markSnapshotDirty(db, '2026-01-01T00:00:03.000Z');
    expect(await readSnapshotStatus(db)).toMatchObject({ stale: true });

    await markSnapshotSuccess(db, '2026-01-01T00:00:04.000Z');
    await markSnapshotFailure(db, '2026-01-01T00:00:05.000Z');
    expect(await readSnapshotStatus(db)).toMatchObject({ ok: false, stale: true });
  });

  it('records success and failure around a scheduled rewrite', async () => {
    const { db, sqlite } = createTestDb();
    insertProduct(sqlite, { id: 1, title: 'Status product', price: 100 });
    const bucket = new FakeSnapshotBucket();

    const waits: Promise<unknown>[] = [];
    scheduleSnapshot({ DB: db, IMAGES: bucket } as unknown as Env, {
      waitUntil(promise) {
        waits.push(promise);
      },
    });
    await Promise.all(waits);

    expect(await readSnapshotStatus(db)).toMatchObject({ ok: true, stale: false });

    const failing = new FakeSnapshotBucket();
    failing.put = async () => {
      throw new Error('R2 unavailable');
    };
    const failingWaits: Promise<unknown>[] = [];
    scheduleSnapshot({ DB: db, IMAGES: failing } as unknown as Env, {
      waitUntil(promise) {
        failingWaits.push(promise);
      },
    });
    await Promise.all(failingWaits);

    expect(await readSnapshotStatus(db)).toMatchObject({ ok: false, stale: true });
  });
});

describe('snapshot storage', () => {
  beforeEach(() => invalidateSnapshotMemory());
  afterEach(() => vi.useRealTimers());

  it('uses a random per-install key and discovers it without settings', async () => {
    const { db, adapter, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Stored Shop', bn: 'সংরক্ষিত শপ' });
    insertProduct(sqlite, { id: 1, slug: 'stored-product', title: 'Stored', price: 100 });

    const bucket = new FakeSnapshotBucket();
    const first = await writeSnapshot(db, bucket);

    expect(first.key).toMatch(/^snapshot\/catalog-[0-9a-f-]{36}\.json$/);
    expect(bucket.objects.has(first.key)).toBe(true);

    const idRow = sqlite
      .prepare("SELECT value FROM settings WHERE key = 'snapshot_id'")
      .get() as { value: string };
    const id = JSON.parse(idRow.value) as string;
    expect(first.key).toBe(snapshotKey(id));

    const second = await writeSnapshot(db, bucket);
    expect(second.key).toBe(first.key);
    expect(bucket.objects.size).toBe(1);

    invalidateSnapshotMemory();
    const withDb = await readSnapshot(bucket, { db });
    expect(withDb?.products[0]?.slug).toBe('stored-product');

    invalidateSnapshotMemory();
    adapter.unavailable = true;
    const withoutDb = await readSnapshot(bucket, { db });
    expect(withoutDb?.products[0]?.slug).toBe('stored-product');
  });

  it('ignores corrupt objects', () => {
    expect(parseSnapshot('not json')).toBeNull();
    expect(parseSnapshot(JSON.stringify({ version: 99 }))).toBeNull();
    expect(parseSnapshot(JSON.stringify({ version: 1, config: {}, sections: [] }))).toBeNull();
  });

  it('returns null when the only object is corrupt', async () => {
    const bucket = new FakeSnapshotBucket();
    await bucket.put('snapshot/catalog-bad.json', '{"version":1}');
    expect(await readSnapshot(bucket)).toBeNull();
  });

  it('returns null instead of hanging when R2 is slow', async () => {
    vi.useFakeTimers();
    const bucket = {
      get: () => new Promise<never>(() => undefined),
      put: async () => undefined,
      delete: async () => true,
      list: async () => ({
        objects: [{ key: 'snapshot/catalog-slow.json', uploaded: new Date() }],
      }),
    };

    const pending = readSnapshot(bucket);
    await vi.advanceTimersByTimeAsync(5_001);

    await expect(pending).resolves.toBeNull();
  });

  it('rebuilds only for successful admin mutations', () => {
    expect(shouldRefreshSnapshot('POST', '/api/admin/products', 200)).toBe(true);
    expect(shouldRefreshSnapshot('PATCH', '/api/admin/categories/4', 200)).toBe(true);
    expect(shouldRefreshSnapshot('PUT', '/api/admin/settings', 200)).toBe(true);
    expect(shouldRefreshSnapshot('POST', '/api/admin/upload', 201)).toBe(true);
    expect(shouldRefreshSnapshot('POST', '/api/admin/products', 400)).toBe(false);
    expect(shouldRefreshSnapshot('GET', '/api/admin/products', 200)).toBe(false);
    expect(shouldRefreshSnapshot('POST', '/api/admin/session', 200)).toBe(false);
  });

  it('schedules the rewrite without blocking the response', async () => {
    const { db, sqlite } = createTestDb();
    insertProduct(sqlite, { id: 1, title: 'Scheduled', price: 100 });
    const bucket = new FakeSnapshotBucket();
    const waits: Promise<unknown>[] = [];

    scheduleSnapshot({ DB: db, IMAGES: bucket } as unknown as Env, {
      waitUntil(promise) {
        waits.push(promise);
      },
    });

    await Promise.all(waits);
    expect(bucket.objects.size).toBe(1);
  });
});
