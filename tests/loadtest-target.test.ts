import { describe, expect, it } from 'vitest';
import { assertThrowawayUrl } from '../loadtest/lib/target.js';

describe('load-test target allowlist', () => {
  it('accepts a throwaway workers.dev origin', () => {
    expect(
      assertThrowawayUrl('https://bdcommerce-ci-load.example.workers.dev'),
    ).toBe('https://bdcommerce-ci-load.example.workers.dev');
  });

  it('accepts a trailing slash on the origin', () => {
    expect(assertThrowawayUrl('https://bdcommerce-ci-load.example.workers.dev/')).toBe(
      'https://bdcommerce-ci-load.example.workers.dev',
    );
  });

  it('rejects the production test Worker and any other host', () => {
    expect(() => assertThrowawayUrl('https://bdcommerce-test.example.workers.dev')).toThrow(
      /only bdcommerce-ci-/,
    );
    expect(() => assertThrowawayUrl('https://shop.example.com')).toThrow(
      /only bdcommerce-ci-/,
    );
  });

  it('rejects http, ports, paths, queries, fragments, and credentials', () => {
    expect(() => assertThrowawayUrl('http://bdcommerce-ci-load.example.workers.dev')).toThrow(
      /https/,
    );
    expect(() =>
      assertThrowawayUrl('https://bdcommerce-ci-load.example.workers.dev:8443'),
    ).toThrow(/port/i);
    expect(() =>
      assertThrowawayUrl('https://bdcommerce-ci-load.example.workers.dev/shop'),
    ).toThrow(/origin only/i);
    expect(() =>
      assertThrowawayUrl('https://bdcommerce-ci-load.example.workers.dev/?lang=bn'),
    ).toThrow(/origin only/i);
    expect(() =>
      assertThrowawayUrl('https://bdcommerce-ci-load.example.workers.dev/#fragment'),
    ).toThrow(/origin only/i);
    expect(() =>
      assertThrowawayUrl('https://user:pass@bdcommerce-ci-load.example.workers.dev'),
    ).toThrow(/credentials/i);
  });

  it('rejects a missing or whitespace-padded value', () => {
    expect(() => assertThrowawayUrl('')).toThrow(/required/i);
    expect(() =>
      assertThrowawayUrl(' https://bdcommerce-ci-load.example.workers.dev'),
    ).toThrow(/whitespace/i);
  });
});
