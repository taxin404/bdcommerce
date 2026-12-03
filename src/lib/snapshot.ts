import type { SiteConfig } from './config';
import { loadConfigFromRows, type SettingsRow } from './config';
import { parseHomeSections, type HomeSection } from './sections';
import { withR2Timeout } from './timeout';

/**
 * A read-only copy of the public storefront, stored in R2 so browsing keeps
 * working while D1 is unavailable.
 *
 * Only data the storefront already renders is copied. The snapshot key is a
 * random per-install id kept in `settings`, never a fixed path: the images
 * bucket may be public under `R2_PUBLIC_URL`, so a guessable key would expose
 * the object. When D1 is down the key is rediscovered with a prefix listing.
 */

export const SNAPSHOT_PREFIX = 'snapshot/catalog-';
export const SNAPSHOT_ID_SETTING = 'snapshot_id';
export const SNAPSHOT_VERSION = 1;
export const SNAPSHOT_UPDATED_AT_SETTING = 'snapshot_updated_at';
export const SNAPSHOT_DIRTY_AT_SETTING = 'snapshot_dirty_at';
export const SNAPSHOT_OK_SETTING = 'snapshot_ok';
// Free-plan Workers get 10 ms CPU per invocation. The local 2,000-product
// measurement was ~25 ms, so the free-plan snapshot is capped at 500
// products (~6 ms locally) to leave headroom for variants, images, and JSON
// serialization inside waitUntil.
export const SNAPSHOT_MAX_PRODUCTS = 400;
export const SNAPSHOT_MAX_BYTES = 3 * 1024 * 1024;
export const SNAPSHOT_MAX_CATEGORIES = 500;
export const SNAPSHOT_MAX_DESCRIPTION = 4_000;
export const SNAPSHOT_MAX_ATTRIBUTES = 2_000;
export const SNAPSHOT_MAX_OPTIONS = 500;
export const SNAPSHOT_MAX_IMAGES_PER_PRODUCT = 10;
export const SNAPSHOT_MAX_VARIANTS_PER_PRODUCT = 20;
export const SNAPSHOT_MAX_VARIANT_ROWS = 20_000;
export const SNAPSHOT_MAX_IMAGE_ROWS = 20_000;
export const SNAPSHOT_MEMORY_TTL_MS = 60_000;

/** The subset of `SiteConfig` that is already public on the storefront. */
export type SnapshotConfig = Pick<
  SiteConfig,
  | 'name'
  | 'tagline'
  | 'logo'
  | 'theme'
  | 'locale'
  | 'currency'
  | 'features'
  | 'shipping'
  | 'payments'
  | 'images'
  | 'inventory'
  | 'social'
  | 'contact'
  | 'pages'
>;

export interface SnapshotVariant {
  id: number;
  sku: string | null;
  title: string;
  options: string | null;
  price: number | null;
  stock: number;
}

export interface SnapshotImage {
  id: number;
  r2_key: string;
  alt: string | null;
  sort: number;
}

export interface SnapshotProduct {
  id: number;
  slug: string;
  title: string;
  title_bn: string | null;
  description: string | null;
  description_bn: string | null;
  category_id: number | null;
  price: number;
  compare_at_price: number | null;
  track_stock: number;
  attributes: string | null;
  featured: number;
  created_at: string;
  variants: SnapshotVariant[];
  images: SnapshotImage[];
}

export interface SnapshotCategory {
  id: number;
  slug: string;
  name: string;
  name_bn: string | null;
  parent_id: number | null;
  image_key: string | null;
  sort: number;
}

export interface StorefrontSnapshot {
  version: number;
  generatedAt: string;
  config: SnapshotConfig;
  sections: HomeSection[];
  categories: SnapshotCategory[];
  products: SnapshotProduct[];
  truncated: boolean;
}

/** The R2 methods the snapshot uses; `R2Bucket` satisfies this shape. */
export interface SnapshotBucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<unknown>;
  delete(key: string): Promise<unknown>;
  list(options: {
    prefix: string;
    limit?: number;
  }): Promise<{ objects: Array<{ key: string; uploaded?: Date }> }>;
}

interface SnapshotMemoryEntry {
  snapshot: StorefrontSnapshot;
  cachedAt: number;
}

// A mutable binding because WeakMap has no clear(); replacing it drops every
// entry on a snapshot write or in tests.
let snapshotMemory = new WeakMap<object, SnapshotMemoryEntry>();

export function invalidateSnapshotMemory(bucket?: object): void {
  if (bucket) {
    snapshotMemory.delete(bucket);
    return;
  }
  snapshotMemory = new WeakMap<object, SnapshotMemoryEntry>();
}

function readMemory(bucket: object, now: number): StorefrontSnapshot | null {
  const entry = snapshotMemory.get(bucket);
  if (!entry) return null;
  if (now - entry.cachedAt > SNAPSHOT_MEMORY_TTL_MS) {
    snapshotMemory.delete(bucket);
    return null;
  }
  return entry.snapshot;
}

function writeMemory(bucket: object, snapshot: StorefrontSnapshot, now: number): void {
  snapshotMemory.set(bucket, { snapshot, cachedAt: now });
}

function bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function truncate(value: string | null, limit: number): string | null {
  if (value === null) return null;
  return value.length > limit ? value.slice(0, limit) : value;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Build the public config from an explicit allowlist. Adding a config section
 * to `SiteConfig` must never silently add it to the snapshot; `tracking`
 * (pixel id) and `fraud` are deliberately absent.
 */
export function pickPublicConfig(config: SiteConfig): SnapshotConfig {
  return {
    name: config.name,
    tagline: config.tagline,
    logo: config.logo,
    theme: config.theme,
    locale: config.locale,
    currency: config.currency,
    features: config.features,
    shipping: config.shipping,
    payments: config.payments,
    images: config.images,
    inventory: config.inventory,
    social: config.social,
    contact: config.contact,
    pages: config.pages,
  };
}

export const PUBLIC_CONFIG_KEYS = [
  'name',
  'tagline',
  'logo',
  'theme',
  'locale',
  'currency',
  'features',
  'shipping',
  'payments',
  'images',
  'inventory',
  'social',
  'contact',
  'pages',
] as const satisfies readonly (keyof SnapshotConfig)[];

/** The complete settings-table allowlist copied into the snapshot. */
export const SNAPSHOT_PUBLIC_SETTING_KEYS = [
  ...PUBLIC_CONFIG_KEYS,
  'home_sections',
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A light structural check so a corrupt R2 object cannot crash the renderer. */
export function parseSnapshot(raw: string): StorefrontSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }

  if (!isObject(parsed) || parsed.version !== SNAPSHOT_VERSION) return null;
  if (!isObject(parsed.config) || !Array.isArray(parsed.products)) return null;
  if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.sections)) return null;
  if (typeof parsed.generatedAt !== 'string') return null;

  const config = parsed.config;
  for (const key of PUBLIC_CONFIG_KEYS) {
    if (!(key in config)) return null;
  }
  for (const key of [
    'name',
    'tagline',
    'locale',
    'currency',
    'theme',
    'features',
    'shipping',
    'payments',
    'images',
    'inventory',
    'social',
    'contact',
    'pages',
  ]) {
    if (!isObject(config[key])) return null;
  }

  const pages = config.pages as Record<string, unknown>;
  for (const slug of ['about', 'delivery', 'returns']) {
    const page = pages[slug];
    if (!isObject(page) || typeof page.en !== 'string' || typeof page.bn !== 'string') {
      return null;
    }
  }

  const contact = config.contact as Record<string, unknown>;
  const address = contact.address;
  if (
    typeof contact.phone !== 'string' ||
    typeof contact.email !== 'string' ||
    !isObject(address) ||
    typeof address.en !== 'string' ||
    typeof address.bn !== 'string'
  ) {
    return null;
  }

  const social = config.social as Record<string, unknown>;
  for (const key of ['facebook', 'messenger', 'whatsapp', 'instagram']) {
    if (typeof social[key] !== 'string') return null;
  }

  const currency = config.currency as Record<string, unknown>;
  const features = config.features as Record<string, unknown>;
  const inventory = config.inventory as Record<string, unknown>;
  const theme = config.theme as Record<string, unknown>;
  if (typeof currency.symbol !== 'string' || typeof currency.bnDigits !== 'boolean') {
    return null;
  }
  if (typeof features.stockTracking !== 'boolean') return null;
  if (typeof inventory.lowStockThreshold !== 'number') return null;
  if (
    typeof theme.primary !== 'string' ||
    typeof theme.font !== 'string' ||
    typeof theme.preset !== 'string'
  ) {
    return null;
  }

  for (const section of parsed.sections) {
    if (!isObject(section) || typeof section.type !== 'string') return null;
  }

  for (const product of parsed.products) {
    if (!isObject(product)) return null;
    if (typeof product.slug !== 'string' || typeof product.title !== 'string') return null;
    if (typeof product.price !== 'number') return null;
    if (!Array.isArray(product.variants) || !Array.isArray(product.images)) return null;

    for (const variant of product.variants) {
      if (!isObject(variant) || typeof variant.title !== 'string') return null;
      if (typeof variant.stock !== 'number') return null;
    }
    for (const image of product.images) {
      if (!isObject(image) || typeof image.r2_key !== 'string') return null;
    }
  }

  for (const category of parsed.categories) {
    if (!isObject(category)) return null;
    if (typeof category.slug !== 'string' || typeof category.name !== 'string') return null;
  }

  return parsed as unknown as StorefrontSnapshot;
}

export async function readSnapshotId(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(SNAPSHOT_ID_SETTING)
    .first<{ value: string }>();
  if (!row) return null;

  let value: unknown;
  try {
    value = JSON.parse(row.value) as unknown;
  } catch {
    value = row.value;
  }

  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
}

async function ensureSnapshotId(db: D1Database): Promise<string> {
  const existing = await readSnapshotId(db);
  if (existing) return existing;

  const id = crypto.randomUUID();
  await db
    .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
    .bind(SNAPSHOT_ID_SETTING, JSON.stringify(id))
    .run();
  return id;
}

export function snapshotKey(id: string): string {
  return `${SNAPSHOT_PREFIX}${id}.json`;
}

/** Newest object wins; used only when the settings table cannot be read. */
async function discoverSnapshotKey(bucket: SnapshotBucket): Promise<string | null> {
  const listed = await withR2Timeout(
    bucket.list({ prefix: SNAPSHOT_PREFIX, limit: 1000 }),
    'R2 snapshot list',
  );
  const objects = [...listed.objects].sort((first, second) => {
    const uploaded =
      (second.uploaded?.getTime() ?? 0) - (first.uploaded?.getTime() ?? 0);
    return uploaded !== 0 ? uploaded : second.key.localeCompare(first.key);
  });
  return objects[0]?.key ?? null;
}

async function loadObject(
  bucket: SnapshotBucket,
  key: string,
): Promise<StorefrontSnapshot | null> {
  const object = await withR2Timeout(bucket.get(key), 'R2 snapshot read');
  if (!object) return null;

  const text = await withR2Timeout(object.text(), 'R2 snapshot body');
  if (bytes(text) > SNAPSHOT_MAX_BYTES) return null;
  return parseSnapshot(text);
}

/**
 * Read the newest snapshot. A live database lets us use the exact key; a dead
 * one falls back to an R2 prefix listing, which is why the id lives in
 * `settings` but the object key is still discoverable.
 */
export async function readSnapshot(
  bucket: SnapshotBucket,
  options: { db?: D1Database; now?: number } = {},
): Promise<StorefrontSnapshot | null> {
  const now = options.now ?? Date.now();
  const cached = readMemory(bucket, now);
  if (cached) return cached;

  try {
    let key: string | null = null;
    if (options.db) {
      const id = await readSnapshotId(options.db).catch(() => null);
      if (id) key = snapshotKey(id);
    }

    if (key) {
      const snapshot = await loadObject(bucket, key);
      if (snapshot) {
        writeMemory(bucket, snapshot, now);
        return snapshot;
      }
    }

    key = await discoverSnapshotKey(bucket);
    if (!key) return null;

    const snapshot = await loadObject(bucket, key);
    if (snapshot) writeMemory(bucket, snapshot, now);
    return snapshot;
  } catch {
    // A slow or unavailable bucket degrades exactly like a missing snapshot.
    return null;
  }
}

async function readSettingsRows(db: D1Database): Promise<SettingsRow[]> {
  const { results } = await db
    .prepare('SELECT key, value FROM settings')
    .all<SettingsRow>();
  return results;
}

interface ProductRow {
  id: number;
  slug: string;
  title: string;
  title_bn: string | null;
  description: string | null;
  description_bn: string | null;
  category_id: number | null;
  price: number;
  compare_at_price: number | null;
  track_stock: number;
  attributes: string | null;
  featured: number;
  created_at: string;
}

interface VariantRow {
  product_id: number;
  id: number;
  sku: string | null;
  title: string;
  options: string | null;
  price: number | null;
  stock: number;
}

interface ImageRow {
  product_id: number;
  id: number;
  r2_key: string;
  alt: string | null;
  sort: number;
}

interface CategoryRow {
  id: number;
  slug: string;
  name: string;
  name_bn: string | null;
  parent_id: number | null;
  image_key: string | null;
  sort: number;
}

/**
 * Build a snapshot capped at 2,000 products / 3 MB. Products are ordered
 * featured-first then newest, so a cap always drops the least important tail
 * and sets `truncated` deterministically.
 */
export async function buildSnapshot(
  db: D1Database,
  options: { now?: Date } = {},
): Promise<StorefrontSnapshot> {
  const now = options.now ?? new Date();
  const rows = await readSettingsRows(db);
  const config = loadConfigFromRows(rows);
  const sections = parseHomeSections(
    rows.find((row) => row.key === 'home_sections')?.value,
  );

  const categoriesResult = await db
    .prepare(
      `SELECT id, slug, name, name_bn, parent_id, image_key, sort
         FROM categories
        WHERE active = 1
        ORDER BY parent_id IS NOT NULL, sort, id
        LIMIT ?`,
    )
    .bind(SNAPSHOT_MAX_CATEGORIES + 1)
    .all<CategoryRow>();

  const categories = categoriesResult.results.slice(0, SNAPSHOT_MAX_CATEGORIES);
  const categoriesTruncated =
    categoriesResult.results.length > SNAPSHOT_MAX_CATEGORIES;

  const productsResult = await db
    .prepare(
      `SELECT id, slug, title, title_bn, description, description_bn, category_id,
              price, compare_at_price, track_stock, attributes, featured, created_at
         FROM products
        WHERE status = 'active'
        ORDER BY featured DESC, id DESC
        LIMIT ?`,
    )
    .bind(SNAPSHOT_MAX_PRODUCTS + 1)
    .all<ProductRow>();

  const selected = productsResult.results.slice(0, SNAPSHOT_MAX_PRODUCTS);
  let truncated =
    productsResult.results.length > SNAPSHOT_MAX_PRODUCTS || categoriesTruncated;

  // Restrict the child rows to the products that are actually in the snapshot;
  // a large catalog must not make every admin save read every variant/image.
  const variantsResult = await db
    .prepare(
      `SELECT v.product_id, v.id, v.sku, v.title, v.options, v.price, v.stock
         FROM variants v
         JOIN (
           SELECT id FROM products
            WHERE status = 'active'
            ORDER BY featured DESC, id DESC
            LIMIT ?
         ) p ON p.id = v.product_id
        WHERE v.active = 1
        ORDER BY v.product_id, v.id
        LIMIT ?`,
    )
    .bind(SNAPSHOT_MAX_PRODUCTS, SNAPSHOT_MAX_VARIANT_ROWS + 1)
    .all<VariantRow>();

  const imagesResult = await db
    .prepare(
      `SELECT i.product_id, i.id, i.r2_key, i.alt, i.sort
         FROM product_images i
         JOIN (
           SELECT id FROM products
            WHERE status = 'active'
            ORDER BY featured DESC, id DESC
            LIMIT ?
         ) p ON p.id = i.product_id
        ORDER BY i.product_id, i.sort, i.id
        LIMIT ?`,
    )
    .bind(SNAPSHOT_MAX_PRODUCTS, SNAPSHOT_MAX_IMAGE_ROWS + 1)
    .all<ImageRow>();

  if (
    variantsResult.results.length > SNAPSHOT_MAX_VARIANT_ROWS ||
    imagesResult.results.length > SNAPSHOT_MAX_IMAGE_ROWS
  ) {
    truncated = true;
  }

  const variantsByProduct = new Map<number, SnapshotVariant[]>();
  for (const row of variantsResult.results) {
    const list = variantsByProduct.get(row.product_id) ?? [];
    if (list.length >= SNAPSHOT_MAX_VARIANTS_PER_PRODUCT) {
      truncated = true;
      continue;
    }
    list.push({
      id: row.id,
      sku: truncate(row.sku, 100),
      title: truncate(row.title, 200) ?? '',
      options: truncate(row.options, SNAPSHOT_MAX_OPTIONS),
      price: numberOrNull(row.price),
      stock: row.stock,
    });
    variantsByProduct.set(row.product_id, list);
  }

  const imagesByProduct = new Map<number, SnapshotImage[]>();
  for (const row of imagesResult.results) {
    const list = imagesByProduct.get(row.product_id) ?? [];
    if (list.length >= SNAPSHOT_MAX_IMAGES_PER_PRODUCT) {
      truncated = true;
      continue;
    }
    list.push({
      id: row.id,
      r2_key: truncate(row.r2_key, 300) ?? '',
      alt: truncate(row.alt, 300),
      sort: row.sort,
    });
    imagesByProduct.set(row.product_id, list);
  }

  const publicConfig = pickPublicConfig(config);
  const base: StorefrontSnapshot = {
    version: SNAPSHOT_VERSION,
    generatedAt: now.toISOString(),
    config: publicConfig,
    sections,
    categories,
    products: [],
    truncated,
  };

  const products: SnapshotProduct[] = selected.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    title_bn: row.title_bn,
    description: truncate(row.description, SNAPSHOT_MAX_DESCRIPTION),
    description_bn: truncate(row.description_bn, SNAPSHOT_MAX_DESCRIPTION),
    category_id: row.category_id,
    price: row.price,
    compare_at_price: row.compare_at_price,
    track_stock: row.track_stock,
    attributes: truncate(row.attributes, SNAPSHOT_MAX_ATTRIBUTES),
    featured: row.featured,
    created_at: row.created_at,
    variants: variantsByProduct.get(row.id) ?? [],
    images: imagesByProduct.get(row.id) ?? [],
  }));

  base.products = products;
  base.truncated = truncated;

  // One serialization is cheaper than measuring every product separately.
  // Drop the tail only if the complete object is over the byte cap.
  let serialized = JSON.stringify(base);
  while (products.length && bytes(serialized) > SNAPSHOT_MAX_BYTES) {
    products.pop();
    base.truncated = true;
    serialized = JSON.stringify(base);
  }

  return base;
}

export interface SnapshotWriteResult {
  key: string;
  bytes: number;
  products: number;
  truncated: boolean;
  generatedAt: string;
}

export interface SnapshotStatus {
  ok: boolean;
  updatedAt: string | null;
  dirtyAt: string | null;
  stale: boolean;
}

function settingString(value: string | undefined): string | null {
  if (value === undefined) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return typeof parsed === 'string' ? parsed : null;
  } catch {
    return value || null;
  }
}

function settingBoolean(value: string | undefined): boolean {
  if (value === undefined) return false;
  try {
    return JSON.parse(value) === true;
  } catch {
    return value === 'true' || value === '1';
  }
}

/**
 * The admin warning is based on the last successful rewrite and the last
 * admin mutation, which is marked before the snapshot job starts. A missing
 * row, a failed rewrite, or a mutation newer than the rewrite is stale.
 */
export async function readSnapshotStatus(db: D1Database): Promise<SnapshotStatus> {
  const { results } = await db
    .prepare(
      'SELECT key, value FROM settings WHERE key IN (?, ?, ?)',
    )
    .bind(
      SNAPSHOT_UPDATED_AT_SETTING,
      SNAPSHOT_DIRTY_AT_SETTING,
      SNAPSHOT_OK_SETTING,
    )
    .all<{ key: string; value: string }>();

  const rows = new Map(results.map((row) => [row.key, row.value]));
  const ok = settingBoolean(rows.get(SNAPSHOT_OK_SETTING));
  const updatedAt = settingString(rows.get(SNAPSHOT_UPDATED_AT_SETTING));
  const dirtyAt = settingString(rows.get(SNAPSHOT_DIRTY_AT_SETTING));

  return {
    ok,
    updatedAt,
    dirtyAt,
    stale: !ok || !updatedAt || (dirtyAt !== null && updatedAt < dirtyAt),
  };
}

async function writeSnapshotFlags(
  db: D1Database,
  values: Array<[string, unknown]>,
): Promise<void> {
  await db.batch(
    values.map(([key, value]) =>
      db
        .prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
        .bind(key, JSON.stringify(value)),
    ),
  );
}

export async function markSnapshotDirty(
  db: D1Database,
  at: string = new Date().toISOString(),
): Promise<void> {
  await writeSnapshotFlags(db, [
    [SNAPSHOT_DIRTY_AT_SETTING, at],
    [SNAPSHOT_OK_SETTING, false],
  ]);
}

export async function markSnapshotSuccess(
  db: D1Database,
  at: string,
): Promise<void> {
  await writeSnapshotFlags(db, [
    [SNAPSHOT_UPDATED_AT_SETTING, at],
    [SNAPSHOT_OK_SETTING, true],
  ]);
}

export async function markSnapshotFailure(
  db: D1Database,
  at: string = new Date().toISOString(),
): Promise<void> {
  await writeSnapshotFlags(db, [
    [SNAPSHOT_DIRTY_AT_SETTING, at],
    [SNAPSHOT_OK_SETTING, false],
  ]);
}

async function deleteOldSnapshots(
  bucket: SnapshotBucket,
  keepKey: string,
): Promise<void> {
  const listed = await withR2Timeout(
    bucket.list({ prefix: SNAPSHOT_PREFIX, limit: 1000 }),
    'R2 snapshot list',
  );
  const stale = listed.objects
    .filter((object) => object.key !== keepKey)
    .slice(0, 5);
  await Promise.allSettled(
    stale.map((object) =>
      withR2Timeout(bucket.delete(object.key), 'R2 snapshot delete'),
    ),
  );
}

/** Build and store a fresh snapshot, then remove older objects (best effort). */
export async function writeSnapshot(
  db: D1Database,
  bucket: SnapshotBucket,
): Promise<SnapshotWriteResult> {
  const snapshot = await buildSnapshot(db);
  const body = JSON.stringify(snapshot);
  const id = await ensureSnapshotId(db);
  const key = snapshotKey(id);

  await withR2Timeout(
    bucket.put(key, body, {
      httpMetadata: {
        contentType: 'application/json',
        cacheControl: 'no-store',
      },
    }),
    'R2 snapshot write',
  );

  invalidateSnapshotMemory(bucket);
  await deleteOldSnapshots(bucket, key).catch(() => undefined);
  await markSnapshotSuccess(db, snapshot.generatedAt);

  return {
    key,
    bytes: bytes(body),
    products: snapshot.products.length,
    truncated: snapshot.truncated,
    generatedAt: snapshot.generatedAt,
  };
}

/** Fire-and-forget rewrite used by admin writes; never blocks the response. */
export function scheduleSnapshot(
  env: Env,
  executionCtx?: { waitUntil(promise: Promise<unknown>): void },
): void {
  // Real Worker requests always provide an execution context; unit tests and
  // other callers without one should not start an unobserved background job.
  if (!executionCtx) return;

  executionCtx.waitUntil(
    (async () => {
      // Mark the catalog dirty before the build starts, so a crash or a CPU
      // termination still leaves the admin warning visible.
      await markSnapshotDirty(env.DB).catch(() => undefined);

      try {
        await writeSnapshot(env.DB, env.IMAGES as unknown as SnapshotBucket);
      } catch (error) {
        console.error('Snapshot refresh failed', error);
        await markSnapshotFailure(env.DB).catch(() => undefined);
      }
    })(),
  );
}

const SNAPSHOT_WRITE_PATH =
  /^\/api\/admin\/(?:products|categories|settings|setup|presets|images|upload)(?:\/|$)/;

/** Only successful admin mutations rebuild the public snapshot. */
export function shouldRefreshSnapshot(
  method: string,
  path: string,
  status: number,
): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  if (status < 200 || status >= 400) return false;
  return SNAPSHOT_WRITE_PATH.test(path);
}
