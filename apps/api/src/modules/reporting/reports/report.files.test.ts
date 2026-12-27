import { describe, expect, it } from 'vitest';
import { reportCsv, reportXml } from './report.data';
import { reportPdf } from './report.pdf';
import { column, type ReportDocument, type ReportSection, TableBuilder } from './report.table';
import { reportXlsx, sumFormula } from './report.xlsx';

const document = (sections: ReportSection[]): ReportDocument => ({
  type: 'LEDGER_DRAFT',
  title: 'Deneme',
  companyName: 'Işık & Oğulları',
  dateFrom: '2026-01-01',
  dateTo: '2026-03-31',
  currency: 'TRY',
  filters: { groupBy: null },
  dataCutoffAt: '2026-04-01T10:00:00.000Z',
  draftCount: 0,
  notes: ['Taslak'],
  sections,
  truncated: false,
});
const ledger = () => {
  const table = new TableBuilder('Yevmiye', [
    column('entryNo', 'Madde', 'text'),
    column('description', 'Açıklama', 'text'),
    column('debit', 'Borç'),
  ]);
  const first = table.item('2026/1', '=1+1;"x"', '10.10');
  const second = table.item('2026/1', '<b>&\u0001', null);
  table.total(['Toplam'], [first, second]);
  return table.build();
};

describe('rapor tablosu', () => {
  it('toplamı satırlardan ondalık olarak hesaplar', () => {
    const table = new TableBuilder('T', [column('a', 'A', 'text'), column('b', 'B')]);
    table.heading('Grup');
    const a = table.item('a', '0.1');
    const b = table.item('b', '0.2');
    const c = table.item('c', '1');
    table.total(['Net'], [a, b], [c]);
    expect(table.build().rows.at(-1)).toEqual({
      style: 'total',
      cells: ['Net', '-0.7000'],
      sum: { plus: [1, 2], minus: [3] },
    });
  });

  it('formülde ardışık satırları aralık yapar', () => {
    expect(sumFormula({ plus: [1, 2, 3, 6], minus: [7] }, 1, 10)).toBe(
      '=SUM(B11:B13,B16)-SUM(B17)',
    );
    expect(sumFormula({ plus: [], minus: [] }, 27, 1)).toBe('=0');
  });
});

describe('rapor dosyaları', () => {
  it('CSV formül çalıştırmaz ve ayırıcıyı kaçırır', () => {
    expect(reportCsv(document([ledger()])).toString('utf8')).toBe(
      '\uFEFFMadde;Açıklama;Borç\r\n2026/1;"\'=1+1;""x""";10.10\r\n2026/1;<b>&\u0001;\r\n',
    );
  });

  it('XML geçerlidir ve resmî olmadığını söyler', () => {
    const xml = reportXml(document([ledger()])).toString('utf8');
    expect(xml).toContain('official="false"');
    expect(xml).toContain('<company>Işık &amp; Oğulları</company>');
    expect(xml).toContain('<description>&lt;b&gt;&amp;</description>');
    expect(xml.match(/<entry /g)).toHaveLength(1);
    expect(xml.match(/<line>/g)).toHaveLength(2);
  });

  it('geniş ve uzun tabloyu PDF ve Excel yapar', async () => {
    const table = new TableBuilder('Geniş', [
      column('name', 'Ad', 'text'),
      ...Array.from({ length: 13 }, (_, index) => column(`m${index}`, `${index + 1}.2026`)),
      column('change', 'Değişim', 'percent'),
    ]);
    const items = Array.from({ length: 120 }, () =>
      table.item('Genel Yönetim Giderleri', ...Array<string>(13).fill('123456789.12'), '-12.5'),
    );
    table.total(['Toplam'], items);
    const report = document([table.build()]);
    expect((await reportPdf(report, 'tr')).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await reportXlsx(report, 'en')).subarray(0, 2).toString()).toBe('PK');
  });
});
