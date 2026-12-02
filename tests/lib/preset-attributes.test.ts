import { describe, expect, it } from 'vitest';
import {
  attributeFieldsForCategory,
  buildAttributeFieldsByCategory,
} from '../../src/lib/preset-attributes';

function keys(slug: string): string[] {
  return attributeFieldsForCategory(slug).map((field) => field.key);
}

describe('preset attribute fields per category', () => {
  it('shows clothing fields for panjabi, including Size', () => {
    expect(keys('panjabi')).toEqual(['fabric', 'fit', 'care', 'size', 'color']);
  });

  it('does not show Size for a saree', () => {
    const saree = keys('saree');
    expect(saree).toContain('fabric');
    expect(saree).toContain('color');
    expect(saree).not.toContain('size');
  });

  it('shows Weight for food categories and not clothing fields', () => {
    expect(keys('ghee-honey')).toContain('weight');
    expect(keys('ghee-honey')).not.toContain('size');
    expect(keys('spices')).toContain('unit');
  });

  it('shows electronics fields only for electronics categories', () => {
    expect(keys('audio')).toContain('bluetooth');
    expect(keys('audio')).toContain('warranty');
    expect(keys('panjabi')).not.toContain('bluetooth');
  });

  it('returns localized labels and options', () => {
    const size = attributeFieldsForCategory('panjabi').find((field) => field.key === 'size');
    expect(size?.label.bn).toBe('সাইজ');
    expect(size?.options).toEqual(['S', 'M', 'L', 'XL']);
  });

  it('returns an empty list for an unknown or missing category', () => {
    expect(attributeFieldsForCategory('not-a-preset-category')).toEqual([]);
    expect(attributeFieldsForCategory(null)).toEqual([]);
  });

  it('maps only categories that have fields', () => {
    const map = buildAttributeFieldsByCategory([
      { slug: 'panjabi' },
      { slug: 'saree' },
      { slug: 'own-category' },
    ]);
    expect(Object.keys(map)).toEqual(['panjabi', 'saree']);
  });
});