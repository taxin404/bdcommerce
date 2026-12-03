#!/usr/bin/env node
// Deterministic throwaway catalog for the Phase 10A load tests.
// The generated file is executed only against `bdcommerce-ci-load-db` with
// `wrangler d1 execute --file`; this script never talks to Cloudflare.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = join(ROOT, 'loadtest', '.tmp');
const SQL_FILE = join(OUT_DIR, 'seed.sql');
const META_FILE = join(OUT_DIR, 'seed-meta.json');
const CREATED_AT = '2026-11-01T00:00:00.000Z';

function q(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

function j(value) {
  return q(JSON.stringify(value));
}

const categories = [
  [1, 'clothing', 'Clothing', 'পোশাক', null, 1],
  [2, 'food', 'Food & Pantry', 'খাদ্য ও মুদি', null, 2],
  [3, 'electronics', 'Electronics', 'ইলেকট্রনিক্স', null, 3],
  [4, 'home', 'Home & Living', 'ঘর ও জীবনযাত্রা', null, 4],
  [5, 'beauty', 'Beauty', 'সৌন্দর্য', null, 5],
  [6, 'panjabi', 'Panjabi', 'পাঞ্জাবি', 1, 1],
  [7, 'ghee-honey', 'Ghee & Honey', 'ঘি ও মধু', 2, 1],
  [8, 'audio', 'Audio', 'অডিও', 3, 1],
  [9, 'kitchen', 'Kitchen', 'রান্নাঘর', 4, 1],
  [10, 'skincare', 'Skincare', 'স্কিনকেয়ার', 5, 1],
];

const statements = [
  'DELETE FROM product_images;',
  'DELETE FROM variants;',
  'DELETE FROM product_fts;',
  'DELETE FROM products;',
  'DELETE FROM categories WHERE parent_id IS NOT NULL;',
  'DELETE FROM categories;',
];

for (const [id, slug, name, nameBn, parentId, sort] of categories) {
  statements.push(
    `INSERT INTO categories (id, slug, name, name_bn, parent_id, sort, active) VALUES (${id}, ${q(slug)}, ${q(name)}, ${q(nameBn)}, ${q(parentId)}, ${sort}, 1);`,
  );
}

let products = 0;
let variants = 0;
let images = 0;
let fts = 0;

function addProduct(input) {
  statements.push(
    `INSERT INTO products (id, slug, title, title_bn, description, description_bn, category_id, price, compare_at_price, status, track_stock, attributes, featured, created_at, updated_at) VALUES (${input.id}, ${q(input.slug)}, ${q(input.title)}, ${q(input.titleBn)}, ${q(input.description)}, ${q(input.descriptionBn)}, ${input.categoryId}, ${input.price}, ${q(input.compareAtPrice)}, 'active', 1, ${j(input.attributes)}, ${input.featured}, ${q(CREATED_AT)}, ${q(CREATED_AT)});`,
  );
  statements.push(
    `INSERT INTO product_images (id, product_id, r2_key, alt, sort) VALUES (${input.id}, ${input.id}, ${q(`products/${input.id}/ci-${input.id}-thumb.webp`)}, ${q(input.title)}, 0);`,
  );
  statements.push(
    `INSERT INTO product_fts (rowid, title, title_bn, description, description_bn, skus, slug) VALUES (${input.id}, ${q(input.title)}, ${q(input.titleBn)}, ${q(input.description)}, ${q(input.descriptionBn)}, ${q(input.skus)}, ${q(input.slug)});`,
  );
  products += 1;
  images += 1;
  fts += 1;
}

function addVariant(input) {
  statements.push(
    `INSERT INTO variants (id, product_id, sku, title, options, price, stock, active) VALUES (${input.id}, ${input.productId}, ${q(input.sku)}, ${q(input.title)}, ${j(input.options)}, ${q(input.price)}, ${input.stock}, 1);`,
  );
  variants += 1;
}

for (let i = 1; i <= 300; i += 1) {
  const padded = String(i).padStart(4, '0');
  const price = 500 + (i % 20) * 50;
  const categoryId = 6 + (i % 5);
  const skus = [`P${padded}-M`, `P${padded}-L`].join(' ');

  addProduct({
    id: i,
    slug: `product-${padded}`,
    title: `CI Product ${padded}`,
    titleBn: `সিআই পণ্য ${i}`,
    description: `Load-test catalog item ${padded} with two variants.`,
    descriptionBn: `দুইটি ভ্যারিয়েন্টসহ লোড-টেস্ট ক্যাটালগ পণ্য ${padded}।`,
    categoryId,
    price,
    compareAtPrice: i % 2 === 0 ? price + 200 : null,
    attributes: { fabric: 'cotton', fit: i % 2 === 0 ? 'regular' : 'slim' },
    featured: i > 288 ? 1 : 0,
    skus,
  });

  addVariant({
    id: i * 10 + 1,
    productId: i,
    sku: `P${padded}-M`,
    title: 'M / Default',
    options: { size: 'M' },
    price: null,
    stock: 20 + (i % 40),
  });
  addVariant({
    id: i * 10 + 2,
    productId: i,
    sku: `P${padded}-L`,
    title: 'L / Default',
    options: { size: 'L' },
    price: price + 100,
    stock: 10 + (i % 25),
  });
}

const specials = [
  {
    id: 301,
    slug: 'ci-race-stock-5',
    title: 'CI Race Stock 5',
    variantId: 3011,
    sku: 'RACE-5',
    stock: 5,
  },
  {
    id: 302,
    slug: 'ci-idem-stock-100',
    title: 'CI Idempotency Stock 100',
    variantId: 3021,
    sku: 'IDEM-100',
    stock: 100,
  },
  {
    id: 303,
    slug: 'ci-safe-a-stock-5',
    title: 'CI Safe A Stock 5',
    variantId: 3031,
    sku: 'SAFE-A-5',
    stock: 5,
  },
  {
    id: 304,
    slug: 'ci-safe-b-stock-5',
    title: 'CI Safe B Stock 5',
    variantId: 3041,
    sku: 'SAFE-B-5',
    stock: 5,
  },
];

for (const special of specials) {
  addProduct({
    id: special.id,
    slug: special.slug,
    title: special.title,
    titleBn: special.title,
    description: 'Dedicated product for the Phase 10A checkout race.',
    descriptionBn: 'ফেজ ১০এ চেকআউট রেসের জন্য নির্ধারিত পণ্য।',
    categoryId: 6,
    price: 1000,
    compareAtPrice: null,
    attributes: { test: 'checkout-race' },
    featured: 0,
    skus: special.sku,
  });
  addVariant({
    id: special.variantId,
    productId: special.id,
    sku: special.sku,
    title: 'Only',
    options: { size: 'Only' },
    price: null,
    stock: special.stock,
  });
}

statements.push(
  `INSERT OR REPLACE INTO settings (key, value) VALUES ('name', ${j({ en: 'CI Load Shop', bn: 'সিআই লোড শপ' })});`,
);
statements.push(
  `INSERT OR REPLACE INTO settings (key, value) VALUES ('tagline', ${j({ en: 'Throwaway load-test catalog', bn: 'থ্রোঅ্যাওয়ে লোড টেস্ট ক্যাটালগ' })});`,
);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(SQL_FILE, `${statements.join('\n')}\n`, 'utf8');

const meta = {
  products,
  variants,
  images,
  fts,
  categories: categories.length,
  specials: Object.fromEntries(specials.map((item) => [item.slug, item])),
  sqlFile: 'loadtest/.tmp/seed.sql',
};
writeFileSync(META_FILE, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

console.log(
  `Wrote ${SQL_FILE}: ${products} products, ${variants} variants, ${images} image rows, ${fts} FTS rows, ${categories.length} categories.`,
);
