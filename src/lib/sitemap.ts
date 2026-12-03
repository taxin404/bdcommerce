import type { SiteConfig } from './config';
import { absoluteUrl, buildAlternates, escapeXml, type AlternateLink } from './seo';
import { hasStaticPageContent, STATIC_PAGE_SLUGS } from './static-pages';

export const SITEMAP_MAX_PRODUCTS = 5_000;
export const SITEMAP_PRODUCT_PAGE_SIZE = 1_000;
export const SITEMAP_MAX_CATEGORIES = 2_000;
export const SITEMAP_CACHE_SECONDS = 60 * 60;

export interface SitemapEntry {
  loc: string;
  lastmod: string | null;
  alternates: AlternateLink[];
}

interface ProductRow {
  id: number;
  slug: string;
  updated_at: string | null;
}

/**
 * Keyset-paginated and hard-capped so a shop with a huge catalog can never
 * turn the sitemap into an unbounded table scan. Uses idx_products_status_id.
 */
export async function loadActiveProductsForSitemap(
  db: D1Database,
): Promise<Array<{ slug: string; updated_at: string | null }>> {
  const products: Array<{ slug: string; updated_at: string | null }> = [];
  let cursor = 0;

  while (products.length < SITEMAP_MAX_PRODUCTS) {
    const { results } = await db
      .prepare(
        `SELECT id, slug, updated_at
           FROM products
          WHERE status = 'active' AND id > ?
          ORDER BY id
          LIMIT ?`,
      )
      .bind(cursor, SITEMAP_PRODUCT_PAGE_SIZE)
      .all<ProductRow>();

    if (!results.length) break;
    for (const row of results) {
      products.push({ slug: row.slug, updated_at: row.updated_at ?? null });
      if (products.length >= SITEMAP_MAX_PRODUCTS) break;
    }

    cursor = results[results.length - 1]!.id;
    if (results.length < SITEMAP_PRODUCT_PAGE_SIZE) break;
  }

  return products;
}

/**
 * Active categories that actually have an active product, either directly or
 * through an active child (the shop page includes child categories). Empty
 * category pages are not advertised to search engines. Bounded so a huge
 * category table cannot make the sitemap unbounded.
 */
export async function loadActiveCategorySlugs(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT c.slug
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
        LIMIT ?`,
    )
    .bind(SITEMAP_MAX_CATEGORIES)
    .all<{ slug: string }>();

  return results.map((row) => row.slug);
}

export async function buildSitemapEntries(
  db: D1Database,
  config: SiteConfig,
  origin: string,
): Promise<SitemapEntry[]> {
  const entries: SitemapEntry[] = [];

  const push = (path: string, lastmod: string | null = null): void => {
    const loc = absoluteUrl(path, origin);
    entries.push({ loc, lastmod, alternates: buildAlternates(loc, config.locale.available) });
  };

  push('/');
  push('/shop');

  for (const slug of STATIC_PAGE_SLUGS) {
    if (hasStaticPageContent(config.pages[slug])) push(`/page/${slug}`);
  }

  for (const slug of await loadActiveCategorySlugs(db)) {
    push(`/shop?category=${encodeURIComponent(slug)}`);
  }

  for (const product of await loadActiveProductsForSitemap(db)) {
    push(`/p/${encodeURIComponent(product.slug)}`, product.updated_at);
  }

  return entries;
}

export function buildSitemapXml(entries: readonly SitemapEntry[]): string {
  const urls = entries.map((entry) => {
    const alternates = entry.alternates
      .map(
        (alternate) =>
          `    <xhtml:link rel="alternate" hreflang="${escapeXml(alternate.hreflang)}" href="${escapeXml(alternate.href)}" />`,
      )
      .join('\n');
    const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';

    return `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${lastmod}\n${alternates}\n  </url>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

export const ROBOTS_DISALLOW = [
  '/admin',
  '/api',
  '/cart',
  '/checkout',
  '/order',
  '/orders',
  '/account',
  '/track',
] as const;

export function buildRobotsTxt(origin: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    ...ROBOTS_DISALLOW.map((path) => `Disallow: ${path}`),
    '',
    `Sitemap: ${absoluteUrl('/sitemap.xml', origin)}`,
    '',
  ].join('\n');
}