import { describe, expect, it } from 'vitest';
import { buildAlternates, escapeXml, truncateMeta } from '../../src/lib/seo';

describe('SEO helpers', () => {
  it('keeps short descriptions unchanged and collapses whitespace', () => {
    expect(truncateMeta('  Soft   cotton\npanjabi  ')).toBe('Soft cotton panjabi');
  });

  it('truncates long descriptions at a word boundary within the limit', () => {
    const text = `${'breathable cotton '.repeat(20)}end`;
    const result = truncateMeta(text);
    expect(result.length).toBeLessThanOrEqual(160);
    expect(result.endsWith('…')).toBe(true);
    expect(result).not.toMatch(/\s…$/);
  });

  it('handles empty input', () => {
    expect(truncateMeta(null)).toBe('');
    expect(truncateMeta(undefined)).toBe('');
  });

  it('never exceeds the limit, even without word breaks', () => {
    expect(truncateMeta('x'.repeat(300)).length).toBe(160);
  });

  it('strips tag-shaped text from meta descriptions', () => {
    expect(truncateMeta('Hello <script>alert(1)</script> world')).toBe(
      'Hello alert(1) world',
    );
  });

  it('builds bn/en/x-default alternates from the canonical URL', () => {
    const links = buildAlternates('https://shop.example/shop?category=saree', ['bn', 'en']);
    expect(links.map((link) => link.hreflang)).toEqual(['bn', 'en', 'x-default']);
    expect(links[0]?.href).toBe('https://shop.example/shop?category=saree&lang=bn');
    expect(links[1]?.href).toBe('https://shop.example/shop?category=saree&lang=en');
    expect(links[2]?.href).toBe('https://shop.example/shop?category=saree');
  });

  it('returns no alternates when only one locale is available', () => {
    expect(buildAlternates('https://shop.example/', ['bn'])).toEqual([]);
  });

  it('escapes XML metacharacters', () => {
    expect(escapeXml('a & b < c > "d" \'e\'')).toBe(
      'a &amp; b &lt; c &gt; &quot;d&quot; &apos;e&apos;',
    );
  });
});