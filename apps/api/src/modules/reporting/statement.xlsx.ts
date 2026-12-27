import type { Locale } from '@on-muhasebe/shared';
import type { Cell, Row } from 'write-excel-file/node' with { 'resolution-mode': 'import' };
import { STATEMENT_TEXT, type StatementDocument } from './statement.text';

/** Hücre türü açıkça metindir; "=" ile başlayan açıklama formül olarak çalışmaz. */
const words = (value: string | null, bold = false): Cell => ({
  type: String,
  value: value ?? '',
  ...(bold ? { fontWeight: 'bold' as const } : {}),
});
/** Excel sayıyı kendisi ikili ondalık tutar; dönüşüm yalnızca dosyaya yazarken yapılır. */
const amount = (value: string, bold = false): Cell => ({
  type: Number,
  value: Number(value),
  format: '#,##0.00',
  ...(bold ? { fontWeight: 'bold' as const } : {}),
});
const day = (date: string): Cell => ({
  type: Date,
  value: new Date(`${date}T00:00:00Z`),
  format: 'dd.mm.yyyy',
});

export async function statementXlsx(
  statement: StatementDocument,
  companyName: string,
  locale: Locale,
): Promise<Buffer> {
  const text = STATEMENT_TEXT[locale];
  const rows: Row[] = [
    [words(text.title, true)],
    [words(companyName)],
    [words(statement.counterpartyName)],
    [words(text.period), day(statement.dateFrom), day(statement.dateTo), words(statement.currency)],
    [],
    [
      text.date,
      text.entryNo,
      text.documentNo,
      text.description,
      text.debit,
      text.credit,
      text.balance,
    ].map((title) => words(title, true)),
    [null, null, null, words(text.opening), null, null, amount(statement.openingBalance)],
    ...statement.data.map((item): Row => [
      day(item.transactionDate),
      words(item.entryNo),
      words(item.documentNo),
      words(item.description),
      amount(item.debit),
      amount(item.credit),
      amount(item.balance),
    ]),
    [
      null,
      null,
      null,
      words(text.total, true),
      amount(statement.totalDebit, true),
      amount(statement.totalCredit, true),
      amount(statement.closingBalance, true),
    ],
    [],
    [words(text.note)],
  ];
  const { default: write } = await import('write-excel-file/node');
  return write(rows, {
    sheet: text.title,
    columns: [12, 12, 18, 48, 16, 16, 16].map((width) => ({ width })),
  }).toBuffer();
}
