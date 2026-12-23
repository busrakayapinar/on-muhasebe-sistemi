import { describe, expect, it } from 'vitest';
import {
  apiErrorSchema,
  exchangeRateStringSchema,
  isoDateSchema,
  moneyStringSchema,
} from './schemas';

describe('schemas', () => {
  it('parayı yalnızca metin olarak kabul eder', () => {
    expect(moneyStringSchema.safeParse('1250.5000').success).toBe(true);
    for (const bad of [1250.5, '1.00001', '1,5', '1e3', '1234567890123456']) {
      expect(moneyStringSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('kur sıfır veya negatif olamaz', () => {
    expect(exchangeRateStringSchema.safeParse('34.12345678').success).toBe(true);
    for (const bad of ['0', '0.00', '-1', '1.123456789']) {
      expect(exchangeRateStringSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('takvimde olmayan tarihi reddeder', () => {
    expect(isoDateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(isoDateSchema.safeParse('2026-02-29').success).toBe(false);
  });

  it('hata yanıtında fazladan alanı reddeder', () => {
    const error = { code: 'NOT_FOUND', message: 'x', details: [], traceId: 't' };
    expect(apiErrorSchema.safeParse(error).success).toBe(true);
    expect(apiErrorSchema.safeParse({ ...error, stack: 's' }).success).toBe(false);
  });
});
