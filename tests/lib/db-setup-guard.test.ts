import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CORE_TABLES,
  checkCoreSchema,
  databaseNotReadyPage,
  databaseNotReadyResponse,
  getSchemaStatus,
  resetSchemaCacheForTests,
  shouldCheckCoreSchema,
} from '../../src/lib/db-setup-guard';
import { countRoundTrips } from '../../src/lib/query-log';
import { TestD1, applyMigrations, createTestDb } from '../helpers/d1-sqlite';

describe('database setup guard', () => {
  beforeEach(() => resetSchemaCacheForTests());
  it('reports every core table missing on an empty local database', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const adapter = new TestD1(sqlite);

    const status = await checkCoreSchema(adapter as unknown as D1Database);

    expect(status.ready).toBe(false);
    expect(status.missing).toEqual([...CORE_TABLES]);
    expect(status.missing).toContain('products');
    expect(status.missing).toContain('orders');
    expect(status.missing).toContain('settings');
    sqlite.close();
  });

  it('is ready once the migrations have run', async () => {
    const env = createTestDb();

    const status = await checkCoreSchema(env.db);

    expect(status.ready).toBe(true);
    expect(status.missing).toEqual([]);
    env.close();
  });

  it('checks once per isolate after the schema is ready', async () => {
    const env = createTestDb();
    const { value: db, count } = countRoundTrips(env.db);

    expect((await getSchemaStatus(db)).ready).toBe(true);
    expect((await getSchemaStatus(db)).ready).toBe(true);
    expect((await getSchemaStatus(db)).ready).toBe(true);

    expect(count()).toBe(1);
    env.close();
  });

  it('re-checks after a failure until migrations make the schema ready', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const adapter = new TestD1(sqlite);
    const { value: db, count } = countRoundTrips(adapter as unknown as D1Database);

    expect((await getSchemaStatus(db)).ready).toBe(false);
    expect((await getSchemaStatus(db)).ready).toBe(false);
    expect(count()).toBe(2);

    applyMigrations(sqlite);
    expect((await getSchemaStatus(db)).ready).toBe(true);
    expect(count()).toBe(3);

    expect((await getSchemaStatus(db)).ready).toBe(true);
    expect(count()).toBe(3);
    sqlite.close();
  });

  it('renders the exact fix in Bangla and English without raw details', () => {
    const page = databaseNotReadyPage();

    expect(page).toContain('pnpm run deploy');
    expect(page).toContain('Deploy command');
    expect(page).toContain('Settings → Build');
    expect(page).toContain('ডেটাবেস সেটআপ হয়নি');
    expect(page).toContain('Database not set up');
    expect(page).not.toContain('no such table');
    expect(page).not.toContain('D1_ERROR');
    expect(page).not.toMatch(/[0-9a-f]{32}/);
  });

  it('returns a no-store 503 response', async () => {
    const response = databaseNotReadyResponse();

    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(await response.text()).toContain('pnpm run deploy');
  });

  it('leaves /api/health and image routes untouched', () => {
    expect(shouldCheckCoreSchema('/api/health')).toBe(false);
    expect(shouldCheckCoreSchema('/api/checkout')).toBe(false);
    expect(shouldCheckCoreSchema('/img/products/x.webp')).toBe(false);
    expect(shouldCheckCoreSchema('/_astro/app.css')).toBe(false);
    expect(shouldCheckCoreSchema('/favicon.svg')).toBe(false);
    expect(shouldCheckCoreSchema('/placeholder.svg')).toBe(false);
    expect(shouldCheckCoreSchema('/robots.txt')).toBe(false);
    expect(shouldCheckCoreSchema('/')).toBe(true);
    expect(shouldCheckCoreSchema('/shop')).toBe(true);
    expect(shouldCheckCoreSchema('/admin/orders')).toBe(true);
  });
});