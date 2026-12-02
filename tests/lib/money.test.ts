import { describe, expect, it } from 'vitest';
import { formatBdt, formatPlainNumber, toBanglaDigits } from '../../src/lib/money';

describe('toBanglaDigits', () => {
  it('maps every ASCII digit to its Bangla counterpart', () => {
    expect(toBanglaDigits('0123456789')).toBe('০১২৩৪৫৬৭৮৯');
  });

  it('accepts a number as well as a string', () => {
    expect(toBanglaDigits(2026)).toBe('২০২৬');
  });
});

describe('formatBdt', () => {
  it('formats zero', () => {
    expect(formatBdt(0)).toBe('৳০');
  });

  it('uses Indian digit grouping', () => {
    expect(formatBdt(999)).toBe('৳৯৯৯');
    expect(formatBdt(1000)).toBe('৳১,০০০');
    expect(formatBdt(123456)).toBe('৳১,২৩,৪৫৬');
    expect(formatBdt(12345678)).toBe('৳১,২৩,৪৫,৬৭৮');
  });

  it('formats English digits when asked', () => {
    expect(formatBdt(123456, { locale: 'en' })).toBe('৳1,23,456');
  });

  it('uses a configured currency symbol', () => {
    expect(formatBdt(1234, { symbol: 'Tk ' })).toBe('Tk ১,২৩৪');
  });

  it('uses English digits when the currency config disables Bangla digits', () => {
    expect(formatBdt(1234, { bnDigits: false })).toBe('৳1,234');
  });

  it('uses Bangla digits when the currency config enables them', () => {
    expect(formatBdt(1234, { locale: 'en', bnDigits: true })).toBe('৳১,২৩৪');
  });

  it('can omit the currency symbol', () => {
    expect(formatBdt(1234, { withSymbol: false })).toBe('১,২৩৪');
  });

  it('rounds to whole taka', () => {
    expect(formatBdt(1234.5)).toBe('৳১,২৩৫');
  });

  it('puts a negative sign before the symbol', () => {
    expect(formatBdt(-1234)).toBe('-৳১,২৩৪');
  });

  it('rejects non-finite amounts', () => {
    expect(() => formatBdt(Number.NaN)).toThrow(RangeError);
    expect(() => formatBdt(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('rejects amounts beyond the safe integer range', () => {
    expect(() => formatBdt(1e21)).toThrow(RangeError);
  });
});

describe('formatPlainNumber', () => {
  it('uses Bangla digits only when the locale and setting ask for them', () => {
    expect(formatPlainNumber(12, 'bn', true)).toBe('১২');
    expect(formatPlainNumber(12, 'bn', false)).toBe('12');
    expect(formatPlainNumber(12, 'en', true)).toBe('12');
  });
});
