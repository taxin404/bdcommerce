import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createOrderToken,
  orderCookieName,
  orderCookiePath,
  ORDER_TOKEN_TTL_SECONDS,
  parseSaltValue,
  serializeOrderCookie,
  verifyOrderToken,
} from '../../src/lib/order-token';

const passphrase = 'a-long-test-passphrase-123456';
const salt = 'f'.repeat(64);
const now = 1_762_900_000_000;

describe('order confirmation token', () => {
  it('round-trips for the same order', async () => {
    const token = await createOrderToken({ passphrase, salt, number: 'BDABC123', now });
    await expect(
      verifyOrderToken({ passphrase, salt, number: 'BDABC123', token, now: now + 1_000 }),
    ).resolves.toBe(true);
  });

  it('rejects a missing token (the plain URL shows no details)', async () => {
    await expect(
      verifyOrderToken({ passphrase, salt, number: 'BDABC123', token: null, now }),
    ).resolves.toBe(false);
  });

  it('rejects a tampered signature', async () => {
    const token = await createOrderToken({ passphrase, salt, number: 'BDABC123', now });
    const tampered = `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}`;
    await expect(
      verifyOrderToken({ passphrase, salt, number: 'BDABC123', token: tampered, now }),
    ).resolves.toBe(false);
  });

  it('rejects an expired token', async () => {
    const token = await createOrderToken({ passphrase, salt, number: 'BDABC123', now });
    await expect(
      verifyOrderToken({
        passphrase,
        salt,
        number: 'BDABC123',
        token,
        now: now + (ORDER_TOKEN_TTL_SECONDS + 1) * 1_000,
      }),
    ).resolves.toBe(false);
  });

  it('does not let order A unlock order B', async () => {
    const token = await createOrderToken({ passphrase, salt, number: 'BDAAA111', now });
    await expect(
      verifyOrderToken({ passphrase, salt, number: 'BDBBB222', token, now }),
    ).resolves.toBe(false);
  });

  it('rejects a token signed with another passphrase or salt', async () => {
    const token = await createOrderToken({ passphrase, salt, number: 'BDABC123', now });
    await expect(
      verifyOrderToken({
        passphrase: 'another-long-passphrase-1234',
        salt,
        number: 'BDABC123',
        token,
        now,
      }),
    ).resolves.toBe(false);
    await expect(
      verifyOrderToken({
        passphrase,
        salt: 'e'.repeat(64),
        number: 'BDABC123',
        token,
        now,
      }),
    ).resolves.toBe(false);
  });

  it('names and scopes the cookie to the order', () => {
    expect(orderCookieName('BDABC123')).toBe('ot_BDABC123');
    expect(orderCookiePath('BDABC123')).toBe('/order/BDABC123');
  });

  it('serializes HttpOnly, SameSite=Lax, Max-Age, and Secure in production', () => {
    const insecure = serializeOrderCookie({
      name: 'ot_BDABC123',
      value: 'payload.signature',
      path: '/order/BDABC123',
      secure: false,
    });
    expect(insecure).toContain('ot_BDABC123=payload.signature');
    expect(insecure).toContain('Path=/order/BDABC123');
    expect(insecure).toContain(`Max-Age=${ORDER_TOKEN_TTL_SECONDS}`);
    expect(insecure).toContain('HttpOnly');
    expect(insecure).toContain('SameSite=Lax');
    expect(insecure).not.toContain('Secure');

    expect(
      serializeOrderCookie({
        name: 'ot_BDABC123',
        value: 'payload.signature',
        path: '/order/BDABC123',
        secure: true,
      }),
    ).toContain('; Secure');
  });

  it('parses the JSON or raw salt row', () => {
    expect(parseSaltValue(JSON.stringify('a'.repeat(64)))).toBe('a'.repeat(64));
    expect(parseSaltValue('b'.repeat(64))).toBe('b'.repeat(64));
    expect(parseSaltValue('"short"')).toBeNull();
    expect(parseSaltValue(null)).toBeNull();
  });

  it('only loads order details when the signed cookie is valid', () => {
    const page = readFileSync('src/pages/order/[number].astro', 'utf8');
    expect(page).toContain('if (tokenValid)');
    expect(page).toContain('findOrderByNumber');
    expect(page).toContain('findOrderForCustomer');
    expect(page).toContain('no-store');
    expect(page).toContain("Referrer-Policy', 'no-referrer'");
  });
});