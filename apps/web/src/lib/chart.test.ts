import { describe, expect, it } from 'vitest';
import { axisTicks, barSpan } from './chart';

const values = (input: string[]) => axisTicks(input).map(({ value }) => value);

describe('grafik ekseni', () => {
  it('sıfırdan başlar ve en büyük değeri yuvarlak aralıkla kapsar', () => {
    expect(values(['930.00', '120.00'])).toEqual(['0.00', '250.00', '500.00', '750.00', '1000.00']);
  });

  it('kayıt yokken de çizilebilir', () => {
    expect(values(['0.00'])).toEqual(['0.00', '1.00']);
    expect(barSpan('0.00', axisTicks(['0.00'])).height).toBe(0);
  });

  it('eksi değer sıfır çizgisinin altına iner', () => {
    const ticks = axisTicks(['100.00', '-100.00']);
    expect(ticks[0]?.value).toBe('-100.00');
    expect(barSpan('100.00', ticks)).toEqual({ bottom: 50, height: 50, negative: false });
    expect(barSpan('-100.00', ticks)).toEqual({ bottom: 0, height: 50, negative: true });
  });
});
