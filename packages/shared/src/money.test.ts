import { describe, expect, it } from 'vitest';
import { money, roundMoney, sumMoney, toMoneyString } from './money';

describe('money', () => {
  it('kayan nokta hatası üretmez', () => {
    expect(toMoneyString(sumMoney(['0.1', '0.2']))).toBe('0.3000');
  });

  it.each([0.1, NaN, null, undefined, {}])('string olmayan %s değerini reddeder', (value) => {
    expect(() => money(value as never)).toThrow(TypeError);
  });

  it.each(['', ' 1', '1,5', '1e5', '0x10', 'NaN', 'Infinity', '.5'])(
    'geçersiz %j metnini reddeder',
    (value) => {
      expect(() => money(value)).toThrow(TypeError);
    },
  );

  it.each([
    ['0.125', '0.1200'],
    ['0.135', '0.1400'],
    ['-0.125', '-0.1200'],
    ['0.1250001', '0.1300'],
    ['2.5', '2.5000'],
  ])('%s değerini Half-Even ile %s yapar', (input, expected) => {
    expect(toMoneyString(roundMoney(input))).toBe(expected);
  });

  it('para biriminin hanesine göre yuvarlar', () => {
    expect(roundMoney('2.5', 0).toString()).toBe('2');
    expect(roundMoney('3.5', 0).toString()).toBe('4');
  });

  it('NUMERIC(19,4) sınırlarını korur', () => {
    expect(toMoneyString('999999999999999.9999')).toBe('999999999999999.9999');
    expect(() => toMoneyString('1000000000000000')).toThrow(RangeError);
    expect(() => toMoneyString('1.00001')).toThrow(RangeError);
  });

  it('büyük toplamda kuruş kaybetmez, boş toplam sıfırdır', () => {
    expect(toMoneyString(sumMoney(['999999999999998.9999', '0.0001', '0.0001']))).toBe(
      '999999999999999.0001',
    );
    expect(toMoneyString(sumMoney([]))).toBe('0.0000');
  });
});
