import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * GET handlers and pages may read D1, but must never write. This guards the
 * AGENTS rule: zero D1 writes on GET. Admin mutations live in POST/PATCH/DELETE
 * API handlers, not in the pages that render them.
 */
const readOnlyFiles = [
  'src/pages/index.astro',
  'src/pages/shop.astro',
  'src/pages/p/[slug].astro',
  'src/pages/cart.astro',
  'src/pages/checkout.astro',
  'src/pages/order/[number].astro',
  'src/pages/track.astro',
  'src/pages/404.astro',
  'src/pages/admin/index.astro',
  'src/pages/admin/login.astro',
  'src/pages/admin/categories.astro',
  'src/pages/admin/products/index.astro',
  'src/pages/admin/products/new.astro',
  'src/pages/admin/products/[id].astro',
  'src/pages/admin/orders/index.astro',
  'src/pages/admin/orders/[id].astro',
  'src/pages/admin/orders/[id]/invoice.astro',
  'src/pages/admin/orders/[id]/packing-slip.astro',
  'src/pages/admin/settings.astro',
  'src/pages/admin/setup.astro',
  'src/pages/admin/coupons.astro',
  'src/pages/admin/blocklist.astro',
  'src/pages/img/[...key].ts',
  'src/pages/sitemap.xml.ts',
  'src/pages/robots.txt.ts',
  'src/pages/page/[slug].astro',
  'src/pages/orders.astro',
  'src/pages/account/index.astro',
  'src/pages/account/login.astro',
  'src/pages/account/verify.astro',
  'src/pages/api/[...route].ts',
  'src/components/admin/CourierPanel.astro',
  'src/components/AdminProductForm.astro',
  'src/components/ProductCard.astro',
  'src/components/home/HomeSections.astro',
  'src/layouts/StorefrontLayout.astro',
  'src/layouts/AdminLayout.astro',
  'src/layouts/PrintLayout.astro',
  'src/middleware.ts',
  'src/lib/db-setup-guard.ts',
  'src/api/routes/health.ts',
  'src/api/routes/images.ts',
];

const writePatterns = [
  /\.run\s*\(/,
  /\.batch\s*\(/,
  /INSERT\s+INTO/i,
  /DELETE\s+FROM/i,
  /UPDATE\s+[A-Za-z_]+\s+SET/i,
  /syncProductFts|deleteProductFts|reindexProductFts/,
];

const writeHelpers = [
  /saveSettings\s*\(/,
  /completeSetup\s*\(/,
  /applyPreset\s*\(/,
  /createSessionCookie\s*\(/,
  /recordLoginFailure\s*\(/,
  /clearLoginFailures\s*\(/,
];

describe('no D1 writes on GET pages and public GET routes', () => {
  it.each(readOnlyFiles)('%s', (file) => {
    const source = readFileSync(file, 'utf8');

    for (const pattern of writePatterns) {
      expect(source, `${file} matched ${pattern}`).not.toMatch(pattern);
    }
  });

  it('keeps every registered GET handler read-only', () => {
    const directory = 'src/api/routes';
    const files = readdirSync(directory)
      .filter((file) => file.endsWith('.ts'))
      .sort();

    for (const file of files) {
      const source = readFileSync(join(directory, file), 'utf8');
      const starts = [...source.matchAll(/\n\s*\w+Routes\.get\(/g)].map(
        (match) => match.index ?? 0,
      );

      starts.forEach((start, index) => {
        const end = starts[index + 1] ?? source.length;
        const segment = source.slice(start, end);
        const mutation = segment.search(
          /\n\s*\w+Routes\.(?:post|patch|put|delete)\(/,
        );
        const handler = mutation === -1 ? segment : segment.slice(0, mutation);

        for (const pattern of [...writePatterns, ...writeHelpers]) {
          expect(handler, `${file} GET handler matched ${pattern}`).not.toMatch(pattern);
        }
      });
    }
  });
});
