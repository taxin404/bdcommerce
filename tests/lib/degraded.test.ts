import { describe, expect, it } from 'vitest';
import { loadConfigFromRows } from '../../src/lib/config';
import {
  renderAdminUnavailableResponse,
  renderDegradedPage,
  renderUnavailableResponse,
  resolveDegradedLocale,
} from '../../src/lib/degraded';
import { pickPublicConfig, type StorefrontSnapshot } from '../../src/lib/snapshot';

function makeSnapshot(): StorefrontSnapshot {
  const config = pickPublicConfig(
    loadConfigFromRows([
      {
        key: 'name',
        value: JSON.stringify({ en: 'Test Shop', bn: 'টেস্ট শপ' }),
      },
      {
        key: 'tagline',
        value: JSON.stringify({ en: 'Quality goods', bn: 'ভালো পণ্য' }),
      },
      {
        key: 'social',
        value: JSON.stringify({
          facebook: '',
          messenger: 'https://m.me/testshop',
          whatsapp: '',
          instagram: '',
        }),
      },
      {
        key: 'contact',
        value: JSON.stringify({
          phone: '01712345678',
          email: 'shop@example.com',
          address: { en: 'Dhaka', bn: 'ঢাকা' },
        }),
      },
      {
        key: 'pages',
        value: JSON.stringify({
          about: { en: 'About our shop', bn: 'আমাদের দোকান' },
          delivery: { en: '', bn: '' },
          returns: { en: 'Return policy', bn: 'ফেরত নীতি' },
        }),
      },
    ]),
  );

  return {
    version: 1,
    generatedAt: '2026-01-01T00:00:00.000Z',
    config,
    sections: [
      { type: 'announcement', text: { en: 'Winter sale', bn: 'শীতের সেল' } },
      { type: 'hero', title: { en: 'Welcome', bn: 'স্বাগতম' } },
      { type: 'categories' },
      { type: 'featured', title: { en: 'Featured', bn: 'ফিচার্ড' } },
      { type: 'new' },
      { type: 'trust' },
      { type: 'faq', items: [{ title: { en: 'Question', bn: 'প্রশ্ন' }, text: { en: 'Answer', bn: 'উত্তর' } }] },
    ],
    categories: [
      {
        id: 1,
        slug: 'panjabi',
        name: 'Panjabi',
        name_bn: 'পাঞ্জাবি',
        parent_id: null,
        image_key: null,
        sort: 1,
      },
    ],
    products: [
      {
        id: 1,
        slug: 'cotton-panjabi',
        title: 'Cotton Panjabi',
        title_bn: 'কটন পাঞ্জাবি',
        description: 'Soft <script>alert(1)</script> cotton',
        description_bn: 'নরম কটন',
        category_id: 1,
        price: 1200,
        compare_at_price: 1500,
        track_stock: 1,
        attributes: JSON.stringify({ color: 'white' }),
        featured: 1,
        created_at: '2026-01-01T00:00:00.000Z',
        variants: [
          {
            id: 1,
            sku: 'SKU-1',
            title: 'Medium',
            options: null,
            price: 1200,
            stock: 3,
          },
        ],
        images: [
          { id: 1, r2_key: 'products/1/a-thumb.webp', alt: 'Cotton', sort: 0 },
        ],
      },
      {
        id: 2,
        slug: 'cotton-shirt',
        title: 'Cotton Shirt',
        title_bn: 'কটন শার্ট',
        description: null,
        description_bn: null,
        category_id: 1,
        price: 900,
        compare_at_price: null,
        track_stock: 0,
        attributes: null,
        featured: 0,
        created_at: '2026-01-02T00:00:00.000Z',
        variants: [],
        images: [],
      },
    ],
    truncated: false,
  };
}

function render(path: string, locale: 'en' | 'bn' = 'en') {
  return renderDegradedPage({
    snapshot: makeSnapshot(),
    url: new URL(`https://shop.example${path}`),
    locale,
    publicUrl: 'https://images.example',
  });
}

describe('degraded renderer', () => {
  it('renders the home page from the snapshot', async () => {
    const response = render('/');
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(html).toContain('Test Shop');
    expect(html).toContain('Browsing a saved copy');
    expect(html).toContain('/p/cotton-panjabi');
    expect(html).toContain('https://images.example/products/1/a-thumb.webp');
    expect(html).toContain('Winter sale');
  });

  it('escapes user content instead of rendering HTML', async () => {
    const html = await render('/p/cotton-panjabi').text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('searches titles in memory on the shop page', async () => {
    const panjabi = await render('/shop?q=panjabi').text();
    expect(panjabi).toContain('Cotton Panjabi');
    expect(panjabi).not.toContain('Cotton Shirt');

    const missing = await render('/shop?q=jacket').text();
    expect(missing).toContain('No products found');
  });

  it('isolates the language used on the snapshot page', async () => {
    const bangla = await render('/shop', 'bn').text();
    expect(bangla).toContain('কটন পাঞ্জাবি');
    expect(bangla).toContain('সংরক্ষিত কপি দেখা হচ্ছে');
  });

  it('renders product details and the manual fallback', async () => {
    const response = render('/p/cotton-panjabi');
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('Cotton Panjabi');
    expect(html).toContain('Only 3 left');
    expect(html).toContain('white');
    expect(html).toContain('https://m.me/testshop');
    expect(html).toContain('https://wa.me/8801712345678');
    expect(html).toContain('tel:+8801712345678');
    expect(html).not.toContain('Add to cart');
  });

  it('returns 404 for a product missing from the snapshot', async () => {
    const response = render('/p/missing-product');
    expect(response.status).toBe(404);
  });

  it('renders published static pages only', async () => {
    expect((await render('/page/about').text())).toContain('About our shop');
    expect(render('/page/delivery').status).toBe(404);
  });

  it('pauses ordering with contact links', async () => {
    const response = render('/checkout');
    const html = await response.text();

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(html).toContain('Ordering is paused');
    expect(html).toContain('https://m.me/testshop');
  });

  it('shows a clear admin notice', async () => {
    const response = renderAdminUnavailableResponse('en');
    const html = await response.text();
    expect(response.status).toBe(503);
    expect(html).toContain('Database unavailable');
    expect(html).toContain('cannot load or save');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('shows a friendly page when no snapshot exists', async () => {
    const response = renderUnavailableResponse('bn');
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('দোকানটি সাময়িকভাবে বন্ধ');
  });

  it('resolves the request language before the cookie', () => {
    const snapshot = makeSnapshot();
    expect(
      resolveDegradedLocale(snapshot, new URL('https://shop.example/shop?lang=bn'), 'en'),
    ).toBe('bn');
    expect(resolveDegradedLocale(snapshot, new URL('https://shop.example/shop'), 'bn')).toBe(
      'bn',
    );
    expect(resolveDegradedLocale(snapshot, new URL('https://shop.example/shop'), null)).toBe(
      'bn',
    );
  });
});
