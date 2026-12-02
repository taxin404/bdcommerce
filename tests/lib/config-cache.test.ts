import { describe, expect, it } from 'vitest';
import { saveSettings } from '../../src/lib/admin-settings';
import {
  cacheConfig,
  getCachedConfig,
  loadConfig,
  loadConfigFromRows,
} from '../../src/lib/config';
import { countRoundTrips } from '../../src/lib/query-log';
import { getCachedStorefront, loadStorefront } from '../../src/lib/storefront';
import { createTestDb, insertSetting } from '../helpers/d1-sqlite';

describe('parsed config cache', () => {
  it('reads settings once and reuses the parsed config', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Cached', bn: 'ক্যাশ' });

    const { value: counted, count } = countRoundTrips(db);
    const first = await loadConfig(counted);
    const second = await loadConfig(counted);

    expect(first.name.en).toBe('Cached');
    expect(second).toBe(first);
    expect(count()).toBe(1);
  });

  it('expires the cache after 30 seconds', () => {
    const { db } = createTestDb();
    const config = loadConfigFromRows([]);
    cacheConfig(db, config, 1_000);

    expect(getCachedConfig(db, 30_999)).toBe(config);
    expect(getCachedConfig(db, 31_001)).toBeNull();
  });

  it('refreshes immediately after a settings write', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Old', bn: 'পুরনো' });

    const before = await loadConfig(db);
    expect(before.name.en).toBe('Old');

    await saveSettings(db, { name: { en: 'New', bn: 'নতুন' } });
    const after = await loadConfig(db);
    expect(after.name.en).toBe('New');
  });
});

describe('storefront cache', () => {
  it('reads settings once for config, sections, and setup state', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'setup_completed', true);

    const { value: counted, count } = countRoundTrips(db);
    const first = await loadStorefront(counted);
    const second = await loadStorefront(counted);

    expect(first.setupCompleted).toBe(true);
    expect(second).toBe(first);
    expect(count()).toBe(1);

    // loadConfig reuses the config parsed by loadStorefront.
    const config = await loadConfig(counted);
    expect(config).toBe(first.config);
    expect(count()).toBe(1);
  });

  it('hits across per-request proxy wrappers and invalidates the raw binding', async () => {
    const { db, sqlite } = createTestDb();
    insertSetting(sqlite, 'name', { en: 'Proxy Shop', bn: 'প্রক্সি শপ' });

    const first = countRoundTrips(db);
    const second = countRoundTrips(db);
    const firstSettings = await loadStorefront(first.value);
    const secondSettings = await loadStorefront(second.value);

    expect(secondSettings).toBe(firstSettings);
    expect(first.count()).toBe(1);
    expect(second.count()).toBe(0);

    await saveSettings(db, { name: { en: 'After proxy save', bn: 'প্রক্সি সেভ' } });

    const third = countRoundTrips(db);
    const fresh = await loadStorefront(third.value);
    expect(fresh.config.name.en).toBe('After proxy save');
    expect(third.count()).toBe(1);
  });

  it('expires after the short TTL', async () => {
    const { db } = createTestDb();
    const settings = await loadStorefront(db);
    expect(getCachedStorefront(db, Date.now())).toBe(settings);
    expect(getCachedStorefront(db, Date.now() + 30_001)).toBeNull();
  });

  it('invalidates config and sections after a settings write', async () => {
    const { db } = createTestDb();
    await loadStorefront(db);

    await saveSettings(db, {
      name: { en: 'After save', bn: 'সেভের পরে' },
      home_sections: [{ type: 'announcement', text: { en: 'Sale', bn: 'সেল' } }],
    });

    const fresh = await loadStorefront(db);
    expect(fresh.config.name.en).toBe('After save');
    expect(fresh.sections[0]?.type).toBe('announcement');
  });
});
