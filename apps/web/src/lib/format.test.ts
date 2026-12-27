import { moneyStringSchema } from '@on-muhasebe/shared';
import { describe, expect, it } from 'vitest';
import { decimalInput, formatDay, formatMoney, formatPercent, parseDecimal } from './format';

describe('sayı girişi', () => {
  it.each([
    ['tr', '1250,50', '1250.50'],
    ['tr', '1.250,50', '1250.50'],
    ['tr', '1.250', '1250'],
    ['tr', '1.250.000', '1250000'],
    ['tr', '34.5', '34.5'],
    ['tr', ' 0,5 ', '0.5'],
    ['en', '1,250.50', '1250.50'],
    ['en', '1,250', '1250'],
    ['en', '1250.5', '1250.5'],
  ])('%s: "%s" → %s', (locale, input, expected) => {
    expect(parseDecimal(input, locale)).toBe(expected);
  });

  it.each([
    ['tr', '1.25,5'],
    ['tr', '1,2,3'],
    ['tr', '12.34.5'],
    ['en', '12,5'],
    ['tr', 'abc'],
  ])('%s: "%s" tahmin edilmez, şema reddeder', (locale, input) => {
    expect(moneyStringSchema.safeParse(parseDecimal(input, locale)).success).toBe(false);
  });

  it('kurda üç ondalık binlik sanılmaz', () => {
    expect(parseDecimal('34.123', 'tr', { grouping: false })).toBe('34.123');
    expect(parseDecimal('34,123', 'tr', { grouping: false })).toBe('34.123');
  });

  it('düzenleme kutusuna konan değer aynen geri okunur', () => {
    for (const value of ['1250.5000', '1250.0000', '0.0000', '100', '1234.5678', '1.2340']) {
      for (const locale of ['tr', 'en']) {
        const back = parseDecimal(decimalInput(value, locale), locale);
        expect(Number(back)).toBe(Number(value));
      }
    }
  });
});

it('büyük tutar hassasiyet kaybetmez', () => {
  expect(formatMoney('999999999999999.9999', 'TRY', 'tr')).toContain('999.999.999.999.999,9999');
});

it('takvim günü saat diliminden etkilenmez', () => {
  expect(formatDay('2026-01-01', 'tr')).toBe('1 Oca 2026');
});

it('yüzde işareti dile göre yerleşir', () => {
  expect(formatPercent('20.0000', 'tr')).toBe('%20');
  expect(formatPercent('24.5000', 'en')).toBe('24.5%');
});
