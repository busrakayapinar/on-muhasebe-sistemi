import { describe, expect, it } from 'vitest';
import {
  calculateDocument,
  createDocumentSchema,
  createPaymentSchema,
  importRequestSchema,
  canHaveSubAccounts,
  isDocumentAccount,
  parseImportAmount,
  parseImportDate,
  parseImportWord,
  percentChange,
  shiftMonth,
  toMoneyString,
} from './index';

const id = '6f2b1f0e-6a5e-4a52-9a53-0d7a3f8f2a10';
const line = {
  description: 'Hizmet',
  accountId: id,
  quantity: '1',
  unitPrice: '100',
  taxCode: 'KDV_GENEL',
};
const document = {
  direction: 'OUTGOING',
  documentType: 'INVOICE',
  documentNo: 'A1',
  documentDate: '2026-03-10',
  counterpartyId: id,
  currency: 'TRY',
  pricesIncludeVat: false,
  lines: [line],
  overrideReason: null,
};

describe('belge hesabı', () => {
  const text = (result: ReturnType<typeof calculateDocument>) =>
    [result.net, result.vat, result.total].map(toMoneyString);

  it('KDV satır satır yuvarlanır, toplam yuvarlanmış satırların toplamıdır', () => {
    const row = { quantity: '1', unitPrice: '0.33', rate: '20' };
    // Satır başına 0,066 → 0,07; toplamdan hesaplansaydı 0,198 → 0,20 olurdu.
    expect(text(calculateDocument([row, row, row], false))).toEqual(['0.9900', '0.2100', '1.2000']);
  });
  it('KDV dahil fiyatta toplam, yazılan tutarın aynısıdır', () => {
    expect(
      text(calculateDocument([{ quantity: '3', unitPrice: '33.33', rate: '20' }], true)),
    ).toEqual(['83.3200', '16.6700', '99.9900']);
  });
  it('istisnalı satırda KDV yoktur', () => {
    expect(
      text(calculateDocument([{ quantity: '2.5', unitPrice: '10', rate: null }], true)),
    ).toEqual(['25.0000', '0.0000', '25.0000']);
  });
});

describe('belge şeması', () => {
  const valid = (change: object) =>
    createDocumentSchema.safeParse({ ...document, ...change }).success;
  it('faturada cari ve numara, carisiz fişte kasa zorunludur', () => {
    expect(valid({})).toBe(true);
    expect(valid({ documentNo: null })).toBe(false);
    expect(valid({ counterpartyId: null })).toBe(false);
    const receipt = { documentType: 'RECEIPT', documentNo: null, counterpartyId: null };
    expect(valid(receipt)).toBe(false);
    expect(valid({ ...receipt, treasuryAccountId: id })).toBe(true);
  });
  it('KDV yoksa gerekçe ister, KDV varken gerekçe kabul etmez', () => {
    expect(valid({ lines: [{ ...line, taxCode: null }] })).toBe(false);
    expect(valid({ lines: [{ ...line, taxCode: null, vatExemptionReason: 'İhracat' }] })).toBe(
      true,
    );
    expect(valid({ lines: [{ ...line, vatExemptionReason: 'İhracat' }] })).toBe(false);
  });
  it('eksi veya sıfır tutarı ve belgeden önceki vadeyi reddeder', () => {
    expect(valid({ lines: [{ ...line, unitPrice: '-1' }] })).toBe(false);
    expect(valid({ lines: [{ ...line, unitPrice: '0' }] })).toBe(false);
    expect(valid({ dueDate: '2026-03-09' })).toBe(false);
  });
  it('gelir ve giderde farklı hesaplar seçilir', () => {
    expect(isDocumentAccount('OUTGOING', { code: '600', type: 'REVENUE' })).toBe(true);
    expect(isDocumentAccount('OUTGOING', { code: '610', type: 'REVENUE' })).toBe(false);
    expect(isDocumentAccount('OUTGOING', { code: '770', type: 'EXPENSE' })).toBe(false);
    expect(isDocumentAccount('INCOMING', { code: '770', type: 'EXPENSE' })).toBe(true);
    expect(isDocumentAccount('INCOMING', { code: '771', type: 'EXPENSE' })).toBe(false);
    expect(isDocumentAccount('INCOMING', { code: '255', type: 'ASSET' })).toBe(true);
    expect(isDocumentAccount('INCOMING', { code: '120', type: 'ASSET' })).toBe(false);
  });

  it('yalnızca belge kategorisi olan ana hesap alt hesaba bölünür', () => {
    const allowed = (code: string, type: 'ASSET' | 'EXPENSE' | 'LIABILITY' | 'REVENUE') =>
      canHaveSubAccounts({ code, type });
    expect([allowed('770', 'EXPENSE'), allowed('600', 'REVENUE'), allowed('153', 'ASSET')]).toEqual(
      [true, true, true],
    );
    // Sistem bu hesapların kendisine yazar.
    for (const code of ['100', '102', '120', '191']) expect(allowed(code, 'ASSET')).toBe(false);
    for (const code of ['320', '391']) expect(allowed(code, 'LIABILITY')).toBe(false);
    expect([allowed('646', 'REVENUE'), allowed('656', 'EXPENSE')]).toEqual([false, false]);
    // Grup ve alt hesabın altına inilmez.
    expect([allowed('77', 'EXPENSE'), allowed('770.01', 'EXPENSE')]).toEqual([false, false]);
  });
});

describe('tahsilat şeması', () => {
  const payment = {
    direction: 'COLLECTION',
    counterpartyId: id,
    treasuryAccountId: id,
    amount: '100',
    transactionDate: '2026-03-10',
    overrideReason: null,
  };
  it('eşleşen toplam, tahsilat tutarını aşamaz ve bir fatura iki kez yazılamaz', () => {
    const allocations = (...amounts: string[]) =>
      createPaymentSchema.safeParse({
        ...payment,
        allocations: amounts.map((amount) => ({ documentId: id, amount })),
      }).success;
    expect(allocations('100')).toBe(true);
    expect(allocations('100.01')).toBe(false);
    expect(allocations('10', '10')).toBe(false);
    expect(allocations('abc')).toBe(false);
  });
});

describe('dosyadan okuma', () => {
  it.each([
    ['1.250,50', '1250.50'],
    ['1,250.50', '1250.50'],
    ['1250.5', '1250.50'],
    ['1.250', '1250.00'],
    ['1.250.000', '1250000.00'],
    ['₺ 99,90', '99.90'],
    ['-5', '-5.00'],
    ['1.25,50', null],
    ['1.250.50', null],
    ['1,250,50', null],
    ['12,345678', null],
    ['125.1250', null],
    ['on lira', null],
    ['', null],
  ])('tutar %s → %s', (text, expected) => expect(parseImportAmount(text)).toBe(expected));

  it.each([
    ['31.12.2026', '2026-12-31'],
    ['1/2/2026', '2026-02-01'],
    ['2026-02-28', '2026-02-28'],
    ['31.02.2026', null],
    ['12.31.2026', null],
    ['dün', null],
  ])('tarih %s → %s', (text, expected) => expect(parseImportDate(text)).toBe(expected));

  it('Türkçe harf ve büyük/küçük harf farkı önemsizdir', () => {
    expect(parseImportWord('type', 'MÜŞTERİ')).toBe('CUSTOMER');
    expect(parseImportWord('type', 'Tedarikçi')).toBe('VENDOR');
    expect(parseImportWord('direction', 'Satış')).toBe('OUTGOING');
    expect(parseImportWord('direction', 'incoming')).toBe('INCOMING');
    expect(parseImportWord('direction', 'belki')).toBeNull();
  });
  it('tanınmayan alanı ve yinelenen satır numarasını reddeder', () => {
    const ok = (rows: object[]) =>
      importRequestSchema.safeParse({ kind: 'COUNTERPARTIES', rows }).success;
    expect(ok([{ row: 2, values: { name: 'A' } }])).toBe(true);
    expect(ok([{ row: 2, values: { direction: 'gelir' } }])).toBe(false);
    expect(
      ok([
        { row: 2, values: {} },
        { row: 2, values: {} },
      ]),
    ).toBe(false);
  });
});

describe('özet hesapları', () => {
  it('önceki ay sıfır veya eksiyse yüzde üretmez', () => {
    expect(percentChange('150', '100')).toBe('50.0');
    expect(percentChange('66.67', '100')).toBe('-33.3');
    expect(percentChange('10', '0')).toBeNull();
    expect(percentChange('10', '-5')).toBeNull();
  });
  it('ay kaydırma yıl sınırını geçer', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-03', -5)).toBe('2025-10');
  });
});
