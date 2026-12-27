import { describe, expect, it } from 'vitest';
import { canReadReport, reportExportInputSchema, reportPeriods, reportQuerySchema } from './report';

const range = { dateFrom: '2026-01-01', dateTo: '2026-12-31' };

describe('rapor dönemleri', () => {
  it('yıl sınırını ve kısmi dönemleri kapsar', () => {
    expect(reportPeriods('2025-12-31', '2026-02-01', 'MONTH')).toEqual([
      '2025-12-01',
      '2026-01-01',
      '2026-02-01',
    ]);
    expect(reportPeriods('2026-02-10', '2026-04-01', 'QUARTER')).toEqual([
      '2026-01-01',
      '2026-04-01',
    ]);
    expect(reportPeriods('2025-06-01', '2026-01-01', 'YEAR')).toEqual(['2025-01-01', '2026-01-01']);
  });

  it('on ikiden fazla sütunu ve ters aralığı reddeder', () => {
    const ok = (extra: object) =>
      reportQuerySchema.safeParse({ type: 'INCOME_EXPENSE', ...range, ...extra }).success;
    expect(ok({})).toBe(true);
    expect(ok({ dateFrom: '2025-12-31' })).toBe(false);
    expect(ok({ dateFrom: '2025-12-31', groupBy: 'QUARTER' })).toBe(true);
    expect(ok({ dateFrom: '2020-01-01', type: 'CASH_FLOW' })).toBe(true);
    expect(ok({ dateFrom: '2027-01-01' })).toBe(false);
  });
});

describe('rapor yetkisi ve biçimi', () => {
  it('finans personeli yalnızca nakit akışı ve yaşlandırmayı görür', () => {
    expect(canReadReport('FINANCE_STAFF', 'AGING')).toBe(true);
    expect(canReadReport('FINANCE_STAFF', 'CASH_FLOW')).toBe(true);
    for (const type of ['INCOME_EXPENSE', 'SPENDING', 'VAT_PRECHECK', 'LEDGER_DRAFT'] as const) {
      expect(canReadReport('FINANCE_STAFF', type)).toBe(false);
      expect(canReadReport('READ_ONLY_AUDITOR', type)).toBe(true);
    }
  });

  it('türe uymayan dosya biçimini reddeder', () => {
    const ok = (type: string, format: string) =>
      reportExportInputSchema.safeParse({ type, format, ...range }).success;
    expect(ok('VAT_PRECHECK', 'pdf')).toBe(true);
    expect(ok('VAT_PRECHECK', 'xml')).toBe(false);
    expect(ok('LEDGER_DRAFT', 'xml')).toBe(true);
    expect(ok('LEDGER_DRAFT', 'pdf')).toBe(false);
  });
});
