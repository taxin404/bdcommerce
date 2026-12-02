import { describe, expect, it } from 'vitest';
import {
  decodeCursor,
  encodeCursor,
  isShopIndexable,
  parseShopQuery,
  parseShopSort,
  shopCanonicalPath,
} from '../../src/lib/shop';

describe('parseShopSort', () => {
  it('accepts the supported sorts', () => {
    expect(parseShopSort('new')).toBe('new');
    expect(parseShopSort('price-asc')).toBe('price-asc');
    expect(parseShopSort('price-desc')).toBe('price-desc');
  });

  it('defaults to newest', () => {
    expect(parseShopSort(null)).toBe('new');
    expect(parseShopSort('cheapest')).toBe('new');
  });
});

describe('cursor encoding', () => {
  it('round-trips a newest cursor', () => {
    expect(decodeCursor(encodeCursor({ id: 42 }))).toEqual({ id: 42 });
  });

  it('round-trips a price cursor', () => {
    expect(decodeCursor(encodeCursor({ id: 42, price: 1250 }))).toEqual({
      id: 42,
      price: 1250,
    });
  });

  it('rejects malformed and unsafe cursors', () => {
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor('not-base64!')).toBeNull();
    expect(decodeCursor(encodeCursor({ id: 0 }))).toBeNull();
    expect(decodeCursor(encodeCursor({ id: 1, price: -5 }))).toBeNull();
  });
});

describe('parseShopQuery', () => {
  it('reads q, category, sort, and cursor', () => {
    const params = new URLSearchParams({
      q: '  cotton  ',
      category: 'panjabi',
      sort: 'price-asc',
      cursor: encodeCursor({ id: 9, price: 1250 }),
    });

    expect(parseShopQuery(params)).toEqual({
      q: 'cotton',
      category: 'panjabi',
      featured: false,
      sort: 'price-asc',
      cursor: { id: 9, price: 1250 },
    });
  });

  it('reads the featured facet', () => {
    expect(parseShopQuery(new URLSearchParams({ featured: '1' })).featured).toBe(true);
    expect(parseShopQuery(new URLSearchParams({ featured: '0' })).featured).toBe(false);
  });

  it('keeps category-only listings indexable but not filtered ones', () => {
    const categoryOnly = parseShopQuery(new URLSearchParams({ category: 'panjabi' }));
    expect(isShopIndexable(categoryOnly)).toBe(true);
    expect(shopCanonicalPath(categoryOnly)).toBe('/shop?category=panjabi');

    for (const params of [
      new URLSearchParams({ category: 'panjabi', sort: 'price-asc' }),
      new URLSearchParams({ category: 'panjabi', q: 'cotton' }),
      new URLSearchParams({ category: 'panjabi', featured: '1' }),
      new URLSearchParams({ category: 'panjabi', cursor: encodeCursor({ id: 3 }) }),
    ]) {
      const query = parseShopQuery(params);
      expect(isShopIndexable(query)).toBe(false);
      expect(shopCanonicalPath(query)).toBe('/shop');
    }
  });

  it('drops unsafe category values and long queries', () => {
    const params = new URLSearchParams({
      q: 'x'.repeat(150),
      category: '../etc/passwd',
    });

    const parsed = parseShopQuery(params);
    expect(parsed.q).toHaveLength(100);
    expect(parsed.category).toBeNull();
  });

  it('defaults to a first page with no filters', () => {
    expect(parseShopQuery(new URLSearchParams())).toEqual({
      q: '',
      category: null,
      featured: false,
      sort: 'new',
      cursor: null,
    });
  });
});
