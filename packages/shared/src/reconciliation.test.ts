import { describe, expect, it } from 'vitest';
import {
  createBankRuleSchema,
  matchBankLineSchema,
  parseStatementAmount,
  parseStatementDate,
  statementAmount,
} from './reconciliation';

const ID = '5f0c1f0e-6a1a-4c1e-9d55-1d6b1f0f7a11';

describe('ekstre değerleri', () => {
  it('saatli tarihi okur, takvimde olmayanı reddeder', () => {
    expect(
      ['10.03.2026', '10/03/2026 14:32', '2026-03-10', '31.02.2026', 'Toplam', '10.03.20261'].map(
        parseStatementDate,
      ),
    ).toEqual(['2026-03-10', '2026-03-10', '2026-03-10', null, null, null]);
  });
  it('bankaların eksi yazımlarını tanır', () => {
    expect(
      ['-1.250,50', '1.250,50-', '(1.250,50)', '+1.250,50 TL', '1250.5', 'x', ''].map(
        parseStatementAmount,
      ),
    ).toEqual(['-1250.50', '-1250.50', '-1250.50', '1250.50', '1250.50', null, null]);
  });
  it('borç ve alacak sütunlarından yönü bulur, belirsizi reddeder', () => {
    expect(statementAmount({ debit: '100,00', credit: '' })).toBe('-100.00');
    expect(statementAmount({ debit: '-100,00', credit: '0,00' })).toBe('-100.00');
    expect(statementAmount({ debit: '', credit: '75,5' })).toBe('75.50');
    expect(statementAmount({ debit: '1', credit: '1' })).toBeNull();
    expect(statementAmount({})).toBeNull();
  });
});

describe('giriş kuralları', () => {
  it('KDV kodu ile istisna gerekçesinden tam olarak biri gerekir', () => {
    const receipt = { kind: 'RECEIPT', accountId: ID, description: 'Masraf' };
    const valid = (extra: object) =>
      matchBankLineSchema.safeParse({ ...receipt, ...extra }).success;
    expect(valid({ taxCode: 'VAT20' })).toBe(true);
    expect(valid({ taxCode: null, vatExemptionReason: 'BSMV' })).toBe(true);
    expect(valid({ taxCode: null })).toBe(false);
    expect(valid({ taxCode: 'VAT20', vatExemptionReason: 'BSMV' })).toBe(false);
  });
  it('çok kısa anahtar kelime bütün hareketleri kapsayacağı için reddedilir', () => {
    const rule = { name: 'Telefon', direction: 'INCOMING', accountId: ID, taxCode: 'VAT20' };
    expect(createBankRuleSchema.safeParse({ ...rule, keyword: 'TURKCELL' }).success).toBe(true);
    expect(createBankRuleSchema.safeParse({ ...rule, keyword: ' a ' }).success).toBe(false);
  });
});
