import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../../src/lib/config';
import { isValidPixelId, pixelIdFromConfig } from '../../src/lib/pixel';

describe('Meta Pixel configuration', () => {
  it('treats a blank or malformed Pixel ID as unconfigured', () => {
    expect(pixelIdFromConfig(defaultConfig)).toBe('');
    expect(isValidPixelId('')).toBe(false);
    expect(isValidPixelId('abc')).toBe(false);
    expect(
      pixelIdFromConfig({
        tracking: { fbPixelId: '  ', capi: false },
      }),
    ).toBe('');
  });

  it('returns a valid Pixel ID trimmed', () => {
    expect(
      pixelIdFromConfig({
        tracking: { fbPixelId: ' 1234567890 ', capi: true },
      }),
    ).toBe('1234567890');
  });

  it('renders the Pixel script only behind the pixelId gate', () => {
    const layout = readFileSync('src/layouts/StorefrontLayout.astro', 'utf8');
    expect(layout).toContain('const pixelId = pixelIdFromConfig(config);');
    expect(layout).toMatch(/trackPixel && \(/);
    expect(layout).toContain("fbq('init', pixelId)");
  });

  it('fires ViewContent only when a Pixel is configured', () => {
    const page = readFileSync('src/pages/p/[slug].astro', 'utf8');
    expect(page).toContain('const pixelId = pixelIdFromConfig(config);');
    expect(page).toContain("fbq('track', 'ViewContent'");
  });
});