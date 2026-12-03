import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_ORDER_PHONE_COOKIE,
  ADMIN_ORDER_PHONE_MAX_AGE,
  adminOrderPhoneCookieOptions,
  resolveAdminOrderPhone,
} from '../../src/lib/admin-orders';

describe('admin order phone filter cookie', () => {
  it('uses an HttpOnly, path-scoped, 10-minute Strict cookie', () => {
    expect(ADMIN_ORDER_PHONE_COOKIE).toBe('admin_order_phone');
    expect(adminOrderPhoneCookieOptions(true)).toEqual({
      httpOnly: true,
      sameSite: 'strict',
      secure: true,
      path: '/admin',
      maxAge: 600,
    });
    expect(ADMIN_ORDER_PHONE_MAX_AGE).toBe(600);
    expect(adminOrderPhoneCookieOptions(false).secure).toBe(false);
  });

  it('normalizes a posted phone and remembers it', () => {
    expect(resolveAdminOrderPhone({ posted: ' 01712-345678 ', cookie: null })).toEqual({
      phone: '01712345678',
      remember: '01712345678',
      clear: false,
      invalid: false,
    });
  });

  it('uses the cookie on a GET and clears on a blank POST', () => {
    expect(resolveAdminOrderPhone({ posted: null, cookie: '01712345678' })).toEqual({
      phone: '01712345678',
      remember: null,
      clear: false,
      invalid: false,
    });
    expect(resolveAdminOrderPhone({ posted: '   ', cookie: '01712345678' })).toEqual({
      phone: null,
      remember: null,
      clear: true,
      invalid: false,
    });
  });

  it('clears an invalid phone and reports the error', () => {
    expect(resolveAdminOrderPhone({ posted: '123', cookie: null })).toEqual({
      phone: null,
      remember: null,
      clear: true,
      invalid: true,
    });
  });

  it('explicit clear wins over the cookie', () => {
    expect(
      resolveAdminOrderPhone({ posted: '01712345678', cookie: '01712345678', clear: true }),
    ).toEqual({ phone: null, remember: null, clear: true, invalid: false });
  });

  it('keeps the phone out of the GET form and pagination URLs', () => {
    const source = readFileSync('src/pages/admin/orders/index.astro', 'utf8');
    expect(source).toContain('ADMIN_ORDER_PHONE_COOKIE');
    expect(source).toContain('method="post"');
    expect(source).toContain('adminOrderPhoneCookieOptions');
    expect(source).toContain("phone_error");
    expect(source).not.toContain("baseParams.set('phone'");
    expect(source).not.toContain("searchParams.get('phone')");
  });
});
