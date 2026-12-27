import { describe, expect, it } from 'vitest';
import { money, sumMoney } from './money';
import { splitWithholding, toBaseAmount, vatFromGross, vatFromNet } from './tax';

const text = (parts: Record<string, { toFixed: (digits: number) => string }>) =>
  Object.fromEntries(Object.entries(parts).map(([key, value]) => [key, value.toFixed(2)]));

describe('KDV', () => {
  it.each([
    ['20000', '20', '4000.00'],
    ['100', '1', '1.00'],
    ['0.01', '20', '0.00'],
    ['99999999999999.99', '20', '20000000000000.00'],
    // Tam yarım: 0,625 → 0,62 ve 0,375 → 0,38 (Half-Even)
    ['6.25', '10', '0.62'],
    ['3.75', '10', '0.38'],
    ['100', '0', '0.00'],
  ])('%s × %%%s = %s', (net, rate, vat) => {
    expect(vatFromNet(net, rate).vat.toFixed(2)).toBe(vat);
  });

  it('belgedeki fiş örneğini verir', () => {
    expect(text(vatFromGross('120', '20'))).toEqual({
      net: '100.00',
      vat: '20.00',
      gross: '120.00',
    });
  });

  it('dahil tutar ayrıştırılınca kuruş kaybolmaz', () => {
    for (const rate of ['1', '8', '10', '18', '20']) {
      for (let cents = 1; cents <= 2000; cents++) {
        const gross = money(String(cents)).div(100);
        const parts = vatFromGross(gross, rate);
        expect(parts.net.plus(parts.vat).eq(gross)).toBe(true);
        expect(parts.vat.isNegative()).toBe(false);
      }
    }
  });

  it('satır toplamı, yuvarlanmış satırların toplamıdır', () => {
    const lines = Array.from({ length: 3 }, () => vatFromNet('0.33', '10').vat);
    expect(sumMoney(lines).toFixed(2)).toBe('0.09');
  });

  it('geçersiz oranı reddeder', () => {
    expect(() => vatFromNet('1', '-1')).toThrow(RangeError);
    expect(() => vatFromNet('1', '100.01')).toThrow(RangeError);
  });
});

describe('tevkifat', () => {
  it('belgedeki 9/10 örneğini verir', () => {
    expect(text(splitWithholding('4000', 9, 10))).toEqual({
      withheld: '3600.00',
      sellerVat: '400.00',
    });
  });

  it('iki parça her zaman toplamı verir', () => {
    for (let cents = 0; cents <= 1000; cents++) {
      const vat = money(String(cents)).div(100);
      const { withheld, sellerVat } = splitWithholding(vat, 7, 10);
      expect(withheld.plus(sellerVat).eq(vat)).toBe(true);
    }
  });

  it('geçersiz payı reddeder', () => {
    expect(() => splitWithholding('1', 11, 10)).toThrow(RangeError);
    expect(() => splitWithholding('1', 1, 0)).toThrow(RangeError);
  });
});

describe('kur çevrimi', () => {
  it('sekiz ondalıklı kurla tam sonuç verir', () => {
    expect(toBaseAmount('1000.10', '51.37440000').toFixed(2)).toBe('51379.54');
    expect(toBaseAmount('0.1', '0.3').toFixed(2)).toBe('0.03');
    expect(toBaseAmount('999999999.99', '34.12345678').toFixed(2)).toBe('34123456779.66');
  });

  it('sıfır, negatif ve number kuru reddeder', () => {
    expect(() => toBaseAmount('1', '0')).toThrow(RangeError);
    expect(() => toBaseAmount('1', '-1')).toThrow(RangeError);
    expect(() => toBaseAmount('1', 1.5 as never)).toThrow(TypeError);
  });
});
