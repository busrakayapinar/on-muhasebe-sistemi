import { describe, expect, it } from 'vitest';
import { isMt940, Mt940Error, parseMt940 } from './mt940';

const file = (body: string[], closing: string) =>
  [
    '{1:F01BANKTRISAXXX}{4:',
    ':20:EKSTRE1',
    ':25:TR330006100519786457841326',
    ':28C:00001/001',
    ':60F:C260301TRY1000,00',
    ...body,
    `:62F:${closing}`,
    '-}',
  ].join('\r\n');
const issue = (text: string) => {
  try {
    parseMt940(text);
    return null;
  } catch (error) {
    return error instanceof Mt940Error ? error.issue : error;
  }
};

describe('MT940', () => {
  it('hareketleri, yönünü ve açıklamasını okur', () => {
    const text = file(
      [
        ':61:2603100310C1200,50NTRFREF1//BANKA1',
        ':86:HAVALE ISIK LTD',
        'FATURA ABC2026000000042',
        ':61:260311D200,5NCHGNONREF',
        ':86:020?00MASRAF?20EFT?21UCRETI?31TR330006100519786457841326?32BANKA?33 AS',
        ':61:260312RD100,NTRFREF3',
      ],
      'C260312TRY2100,00',
    );
    expect(isMt940(text)).toBe(true);
    expect(parseMt940(text)).toEqual({
      accountIban: 'TR330006100519786457841326',
      currency: 'TRY',
      lines: [
        {
          row: 6,
          date: '2026-03-10',
          amount: '1200.50',
          description: 'HAVALE ISIK LTD FATURA ABC2026000000042',
          reference: 'REF1',
          iban: '',
        },
        {
          row: 9,
          date: '2026-03-11',
          amount: '-200.50',
          description: 'EFT UCRETI BANKA AS',
          reference: '',
          iban: 'TR330006100519786457841326',
        },
        {
          row: 11,
          date: '2026-03-12',
          amount: '100.00',
          description: '',
          reference: 'REF3',
          iban: '',
        },
      ],
    });
  });
  it('bakiyesi tutmayan, yarım veya bozuk dosyayı reddeder', () => {
    const line = ':61:260310C100,00NTRFREF1';
    expect(issue(file([line], 'C260312TRY1100,01'))).toBe('BALANCE_MISMATCH');
    expect(issue(file([line], 'C260312TRY1100,00').split(':62F:')[0] ?? '')).toBe('UNREADABLE');
    expect(issue(file([':61:263110C100,00NTRFREF1'], 'C260312TRY1100,00'))).toBe('UNREADABLE');
    expect(issue(file([], 'C260312XXX1000,00'))).toBe('MULTIPLE_ACCOUNTS');
  });
  it('birden çok hesabı reddeder, CSV’yi MT940 sanmaz', () => {
    const first = file([], 'C260312TRY1000,00');
    expect(issue(`${first}\n${first.replace(':25:TR33', ':25:TR34')}`)).toBe('MULTIPLE_ACCOUNTS');
    expect(isMt940('Tarih;Tutar\n10.03.2026;5')).toBe(false);
  });
});
