import { describe, expect, it } from 'vitest';
import { counterpartyUse, entryDifference, positiveAmountSchema } from './journal';
import { nextChequeStatuses } from './treasury';

const line = (debit: string, credit: string, currency = 'TRY', rate = 1) => ({
  debit,
  credit,
  currency,
  baseDebit: debit === '0' ? '0' : String(Number(debit) * rate),
  baseCredit: credit === '0' ? '0' : String(Number(credit) * rate),
});

describe('entryDifference', () => {
  it('ondalık toplamda hata yapmaz: 0,10 + 0,20 = 0,30', () => {
    const lines = [line('0.10', '0'), line('0.20', '0'), line('0', '0.30')];
    expect(entryDifference(lines).isZero()).toBe(true);
  });

  it('bir kuruşluk farkı bile bildirir', () => {
    expect(entryDifference([line('100.00', '0'), line('0', '99.99')]).toFixed(2)).toBe('0.01');
  });

  it('karma para biriminde ana para birimi esas alınır', () => {
    expect(entryDifference([line('100', '0', 'USD', 40), line('0', '4000')]).isZero()).toBe(true);
  });

  it('tek para biriminde döviz tutarı da eşit olmalıdır', () => {
    const usd = { currency: 'USD', debit: '0', credit: '0', baseDebit: '0', baseCredit: '0' };
    const lines = [
      { ...usd, debit: '100', baseDebit: '4000' },
      { ...usd, credit: '99', baseCredit: '4000' },
    ];
    expect(entryDifference(lines).toFixed()).toBe('1');
  });
});

describe('positiveAmountSchema', () => {
  it('kuruştan küçük, sıfır ve eksi tutarı reddeder', () => {
    for (const good of ['1', '1.5', '1250.50', '1250.5000']) {
      expect(positiveAmountSchema.safeParse(good).success).toBe(true);
    }
    for (const bad of ['0', '0.00', '-1', '1.005', '1.0050', '1e3', 5]) {
      expect(positiveAmountSchema.safeParse(bad).success).toBe(false);
    }
  });
});

it('cari yalnızca alacak ve borç hesaplarında kullanılır', () => {
  expect(['120', '320.01', '340', '600', '1200', '100.01'].map(counterpartyUse)).toEqual([
    ...['required', 'required', 'optional', 'forbidden', 'forbidden', 'forbidden'],
  ]);
});

it('çek durumları yalnızca izinli yönde ilerler', () => {
  expect(nextChequeStatuses('INCOMING', 'PORTFOLIO')).not.toContain('PAID');
  expect(nextChequeStatuses('OUTGOING', 'PORTFOLIO')).toEqual(['PAID', 'BOUNCED', 'RETURNED']);
  expect(nextChequeStatuses('INCOMING', 'ENDORSED')).toEqual(['BOUNCED']);
  for (const final of ['COLLECTED', 'PAID', 'RETURNED', 'BOUNCED'] as const) {
    expect(nextChequeStatuses('INCOMING', final)).toEqual([]);
  }
});
