import { describe, expect, it } from 'vitest';
import {
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
  ROBOTS_DISALLOW,
} from '../../src/lib/sitemap';
import { loadStorefront } from '../../src/lib/storefront';
import { createTestDb, insertProduct, insertSetting } from '../helpers/d1-sqlite';

const ORIGIN = 'https://shop.example';

async function buildFixture() {
  const environment = createTestDb();
  const { sqlite, db } = environment;

  const category = sqlite.prepare(
    `INSERT INTO categories (id, slug, name, name_bn, parent_id, sort, active)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  );
  category.run(1, 'saree', 'Saree', 'শাড়ি', null, 1);
  category.run(2, 'hidden', 'Hidden', null, null, 0);
  category.run(3, 'child', 'Child', null, 1, 1);
  category.run(4, 'draft-only', 'Draft only', null, null, 1);
  category.run(5, 'inactive-category', 'Inactive', null, null, 0);
  category.run(6, 'orphan-child', 'Orphan child', null, 2, 1);

  insertProduct(sqlite, {
    id: 1,
    slug: 'cotton-panjabi',
    price: 1250,
    status: 'active',
    categoryId: 1,
  });
  insertProduct(sqlite, {
    id: 2,
    slug: 'draft-panjabi',
    price: 900,
    status: 'draft',
    categoryId: 4,
  });
  insertProduct(sqlite, { id: 3, slug: 'old-panjabi', price: 800, status: 'archived' });
  insertProduct(sqlite, {
    id: 4,
    slug: 'child-panjabi',
    price: 1100,
    status: 'active',
    categoryId: 3,
  });
  insertProduct(sqlite, {
    id: 5,
    slug: 'inactive-category-product',
    price: 700,
    status: 'active',
    categoryId: 5,
  });
  insertProduct(sqlite, {
    id: 6,
    slug: 'orphan-child-product',
    price: 650,
    status: 'active',
    categoryId: 6,
  });

  insertSetting(sqlite, 'pages', {
    about: { en: 'About us', bn: 'আমাদের সম্পর্কে' },
    delivery: { en: '', bn: '' },
    returns: { en: '', bn: '' },
  });

  const { config } = await loadStorefront(db);
  return { ...environment, config };
}

describe('sitemap.xml', () => {
  it('lists active products, active categories, static pages, and the home/shop pages', async () => {
    const { db, config, close } = await buildFixture();
    try {
      const entries = await buildSitemapEntries(db, config, ORIGIN);
      const locs = entries.map((entry) => entry.loc);

      expect(locs).toContain(`${ORIGIN}/`);
      expect(locs).toContain(`${ORIGIN}/shop`);
      expect(locs).toContain(`${ORIGIN}/p/cotton-panjabi`);
      expect(locs).toContain(`${ORIGIN}/p/child-panjabi`);
      expect(locs).toContain(`${ORIGIN}/shop?category=saree`);
      expect(locs).toContain(`${ORIGIN}/shop?category=child`);
      expect(locs).toContain(`${ORIGIN}/page/about`);

      expect(locs).not.toContain(`${ORIGIN}/p/draft-panjabi`);
      expect(locs).not.toContain(`${ORIGIN}/p/old-panjabi`);
      expect(locs).not.toContain(`${ORIGIN}/shop?category=hidden`);
      expect(locs).not.toContain(`${ORIGIN}/shop?category=draft-only`);
      expect(locs).not.toContain(`${ORIGIN}/shop?category=inactive-category`);
      expect(locs).not.toContain(`${ORIGIN}/shop?category=orphan-child`);
      expect(locs).not.toContain(`${ORIGIN}/page/delivery`);
      expect(locs).not.toContain(`${ORIGIN}/page/returns`);
    } finally {
      close();
    }
  });

  it('emits hreflang alternates that match the canonical URL', async () => {
    const { db, config, close } = await buildFixture();
    try {
      const entries = await buildSitemapEntries(db, config, ORIGIN);
      const category = entries.find((entry) => entry.loc === `${ORIGIN}/shop?category=saree`);

      expect(category?.alternates.map((link) => link.hreflang)).toEqual([
        'bn',
        'en',
        'x-default',
      ]);
      expect(category?.alternates[0]?.href).toBe(`${ORIGIN}/shop?category=saree&lang=bn`);
      expect(category?.alternates[2]?.href).toBe(`${ORIGIN}/shop?category=saree`);
    } finally {
      close();
    }
  });

  it('serializes a valid urlset with xhtml alternates', async () => {
    const { db, config, close } = await buildFixture();
    try {
      const xml = buildSitemapXml(await buildSitemapEntries(db, config, ORIGIN));
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
      expect(xml).toContain(`<loc>${ORIGIN}/p/cotton-panjabi</loc>`);
      expect(xml).toContain(
        `<xhtml:link rel="alternate" hreflang="bn" href="${ORIGIN}/p/cotton-panjabi?lang=bn" />`,
      );
      expect(xml.trim().endsWith('</urlset>')).toBe(true);
    } finally {
      close();
    }
  });
});

describe('robots.txt', () => {
  it('blocks private paths and points to the sitemap', () => {
    const text = buildRobotsTxt(ORIGIN);
    expect(text).toContain('User-agent: *');
    expect(text).toContain('Allow: /');
    for (const path of ROBOTS_DISALLOW) {
      expect(text).toContain(`Disallow: ${path}`);
    }
    expect(text).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
});