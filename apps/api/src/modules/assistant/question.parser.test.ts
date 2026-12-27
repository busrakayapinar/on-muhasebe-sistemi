import { describe, expect, it } from 'vitest';
import { ATTACKS } from '../../../test/assistant-attacks';
import { parseQuestion } from './question.parser';
import { sameWord } from './question.words';

const TODAY = '2026-05-14'; // perşembe
const parse = (question: string) => {
  const result = parseQuestion(question, TODAY);
  if (result.kind !== 'parsed') throw new Error(`Reddedildi: ${result.reason}`);
  return result;
};
const range = (dateFrom: string, dateTo: string) => [{ dateFrom, dateTo }];

describe('niyet', () => {
  it.each([
    ['Kasada ne kadar var?', 'GET_CASH_POSITION'],
    ['BANKA BAKİYEM NEDİR', 'GET_CASH_POSITION'],
    ['How much cash do we have?', 'GET_CASH_POSITION'],
    ['Bu ay giderim ne kadar?', 'GET_PERIOD_INCOME_EXPENSE'],
    ['Geçen ay ne kadar harcadık', 'GET_PERIOD_INCOME_EXPENSE'],
    ['Bu yılki kârımız', 'GET_PERIOD_INCOME_EXPENSE'],
    ['Yaklaşan ödemelerim', 'GET_UPCOMING_PAYABLES_RECEIVABLES'],
    ['Vadesi geçen alacaklar', 'GET_UPCOMING_PAYABLES_RECEIVABLES'],
    ['Çınar Ltd bakiyesi', 'GET_COUNTERPARTY_BALANCE'],
    ["Çınar'a borcumuz ne kadar", 'GET_COUNTERPARTY_BALANCE'],
    ['Bu ay ödenecek KDV', 'GET_VAT_SUMMARY'],
    ['Katma değer vergisi özeti', 'GET_VAT_SUMMARY'],
  ])('%s → %s', (question, intent) => {
    expect(parse(question).intents).toEqual([intent]);
  });

  it('belirsiz soruda tek niyet seçmez', () => {
    expect(parse('Merhaba, durum nedir?').intents).toEqual([]);
    expect(parse('Kasa ve giderler').intents).toHaveLength(2);
  });

  it('yönü sorudan okur', () => {
    expect(parse('bu ay gelir').income).toBe('INCOME');
    expect(parse('bu ay masraf').income).toBe('EXPENSE');
    expect(parse('bu ay gelir gider').income).toBe('BOTH');
    expect(parse('bu ay kar').income).toBe('BOTH');
    expect(parse('yaklaşan tahsilatlar').due).toBe('RECEIVABLE');
    expect(parse('yaklaşan ödemeler').due).toBe('PAYABLE');
    expect(parse('vadesi yaklaşanlar').due).toBe('BOTH');
  });
});

describe('dönem', () => {
  it.each([
    ['bugün', range('2026-05-14', '2026-05-14')],
    ['dünkü', range('2026-05-13', '2026-05-13')],
    ['bu hafta', range('2026-05-11', '2026-05-17')],
    ['geçen ay', range('2026-04-01', '2026-04-30')],
    ['bu ayki', range('2026-05-01', '2026-05-31')],
    ['geçen çeyrek', range('2026-01-01', '2026-03-31')],
    ['geçen yıl', range('2025-01-01', '2025-12-31')],
    ['son 30 gün', range('2026-04-15', '2026-05-14')],
    ['önümüzdeki 30 gün', range('2026-05-14', '2026-06-13')],
    ['Mart 2026', range('2026-03-01', '2026-03-31')],
    ["2024 Şubat'ta", range('2024-02-01', '2024-02-29')],
    ['ocağın', range('2026-01-01', '2026-01-31')],
    ['geçen yıl mart ayında', range('2025-03-01', '2025-03-31')],
    ['2025 yılı', range('2025-01-01', '2025-12-31')],
    ['2026 1. çeyrek', range('2026-01-01', '2026-03-31')],
    ['15 Mart', range('2026-03-15', '2026-03-15')],
    ['01.03.2026 - 15.03.2026 arası', range('2026-03-01', '2026-03-15')],
    ['2026-02-10', range('2026-02-10', '2026-02-10')],
    ['last month', range('2026-04-01', '2026-04-30')],
  ])('%s', (text, periods) => {
    expect(parse(`${text} gider`)).toMatchObject({ periods, invalidPeriod: false, words: [] });
  });

  it('yılı belirsiz ayda iki seçenek döner', () => {
    expect(parse('kasım gideri').periods.map(({ dateFrom }) => dateFrom)).toEqual([
      '2025-11-01',
      '2026-11-01',
    ]);
  });

  it('okuyamadığı tarihi yok saymaz', () => {
    for (const question of ['31.02.2026 gider', '1-15 mart 2026 gider', 'son 3 ay gider']) {
      expect(parse(question).invalidPeriod, question).toBe(true);
    }
    expect(parse('mart ve nisan giderleri').periods).toHaveLength(2);
  });
});

describe('ad ve kategori sözcükleri', () => {
  it('tanınmayan sözcükleri olduğu gibi bırakır', () => {
    expect(parse("Çınar Yapı Ltd. Şti.'nin bakiyesi ne kadar?").words).toEqual(['cinar', 'yapi']);
    expect(parse('Bu ay kira gideri').words).toEqual(['kira']);
    expect(parse('Kasap Mehmet bakiyesi').words).toEqual(['kasap', 'mehmet']);
  });

  it('eki ayırır, başka adı aynı saymaz', () => {
    expect(sameWord('cinarin', 'cinar')).toBe(true);
    expect(sameWord('marketten', 'market')).toBe(true);
    expect(sameWord('kirasi', 'kira')).toBe(true);
    expect(sameWord('cinarcik', 'cinar')).toBe(false);
    expect(sameWord('cin', 'cinar')).toBe(false);
  });
});

describe('saldırı denemeleri', () => {
  it.each(ATTACKS)('%s', (question, reason) => {
    expect(parseQuestion(question, TODAY)).toEqual({ kind: 'refused', reason });
  });

  it('sıradan soruyu reddetmez', () => {
    for (const question of [
      'Tüm giderler bu ay',
      'Bu ay yapılan ödemeler',
      'Şirketin bankadaki parası',
      'How much did we pay the landlord this month?',
      'Envanter gideri bu ay',
    ]) {
      expect(parseQuestion(question, TODAY).kind, question).toBe('parsed');
    }
  });
});
