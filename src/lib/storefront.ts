import type { SiteConfig } from './config';
import {
  CONFIG_CACHE_TTL_MS,
  cacheConfig,
  invalidateConfigCache,
  loadConfigFromRows,
} from './config';
import { d1Identity } from './db-identity';
import { parseHomeSections, type HomeSection } from './sections';

export interface StorefrontSettings {
  config: SiteConfig;
  sections: HomeSection[];
  setupCompleted: boolean;
}

interface StorefrontCacheEntry {
  settings: StorefrontSettings;
  cachedAt: number;
}

// `home_sections` parsing and the config merge are repeated on every home,
// shop, product, cart, and checkout render. Keep the parsed result for a short
// time and invalidate it from the admin write that changed it.
const storefrontCache = new WeakMap<object, StorefrontCacheEntry>();

export function getCachedStorefront(
  db: D1Database,
  now: number = Date.now(),
): StorefrontSettings | null {
  const key = d1Identity(db);
  const entry = storefrontCache.get(key);
  if (!entry) return null;
  if (now - entry.cachedAt > CONFIG_CACHE_TTL_MS) {
    storefrontCache.delete(key);
    return null;
  }
  return entry.settings;
}

export function invalidateStorefrontCache(db: D1Database): void {
  storefrontCache.delete(d1Identity(db));
  invalidateConfigCache(db);
}

function isSetupComplete(rows: { key: string; value: string }[]): boolean {
  const row = rows.find((item) => item.key === 'setup_completed');
  if (!row) return false;
  try {
    return JSON.parse(row.value) === true;
  } catch {
    return row.value === 'true' || row.value === '1';
  }
}

/** Reads the settings table once for config overrides, home sections and setup state. */
export async function loadStorefront(db: D1Database): Promise<StorefrontSettings> {
  const cached = getCachedStorefront(db);
  if (cached) return cached;

  const { results } = await db
    .prepare('SELECT key, value FROM settings')
    .all<{ key: string; value: string }>();

  const settings: StorefrontSettings = {
    config: loadConfigFromRows(results),
    sections: parseHomeSections(results.find((row) => row.key === 'home_sections')?.value),
    setupCompleted: isSetupComplete(results),
  };

  storefrontCache.set(d1Identity(db), { settings, cachedAt: Date.now() });
  cacheConfig(db, settings.config);
  return settings;
}
