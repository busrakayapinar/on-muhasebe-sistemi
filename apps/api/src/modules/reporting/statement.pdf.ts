import type { Locale } from '@on-muhasebe/shared';
import PDFDocument from 'pdfkit';
import { dayText, decimalText, STATEMENT_TEXT, type StatementDocument } from './statement.text';

/** PDF'in standart yazı tipleri Türkçe harfleri ve ₺ simgesini taşımaz. */
export const FONT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
export const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
const MARGIN = 36;
const FONT_SIZE = 7.5;
const PADDING = 4;
const COLUMNS = [
  { key: 'date', width: 56 },
  { key: 'entryNo', width: 52 },
  { key: 'documentNo', width: 82 },
  { key: 'description', width: 160 },
  { key: 'debit', width: 57, right: true },
  { key: 'credit', width: 57, right: true },
  { key: 'balance', width: 59, right: true },
] as const;
type Cells = Partial<Record<(typeof COLUMNS)[number]['key'], string>>;

export function statementPdf(
  statement: StatementDocument,
  companyName: string,
  locale: Locale,
): Promise<Buffer> {
  const text = STATEMENT_TEXT[locale];
  const money = (value: string) => decimalText(value, locale);
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true,
    lang: locale,
    info: { Title: text.title },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const bottom = doc.page.height - MARGIN - 20;

  const row = (cells: Cells, bold = false) => {
    doc.font(bold ? FONT_BOLD : FONT).fontSize(FONT_SIZE);
    const height =
      Math.max(
        ...COLUMNS.map(({ key, width }) =>
          doc.heightOfString(cells[key] || ' ', { width: width - PADDING * 2 }),
        ),
      ) +
      PADDING * 2;
    if (doc.y + height > bottom) {
      doc.addPage();
      header();
      doc.font(bold ? FONT_BOLD : FONT).fontSize(FONT_SIZE);
    }
    const top = doc.y;
    let x = MARGIN;
    for (const column of COLUMNS) {
      doc.text(cells[column.key] ?? '', x + PADDING, top + PADDING, {
        width: column.width - PADDING * 2,
        align: 'right' in column ? 'right' : 'left',
      });
      x += column.width;
    }
    doc
      .moveTo(MARGIN, top + height)
      .lineTo(x, top + height)
      .lineWidth(0.5)
      .strokeColor('#d5d6e3')
      .stroke();
    doc.x = MARGIN;
    doc.y = top + height;
  };
  const header = () =>
    row(Object.fromEntries(COLUMNS.map(({ key }) => [key, text[key]])) as Cells, true);

  doc.font(FONT_BOLD).fontSize(15).text(text.title);
  doc.font(FONT).fontSize(9).moveDown(0.4);
  doc.text(companyName).text(statement.counterpartyName);
  doc.text(
    `${text.period}: ${dayText(statement.dateFrom, locale)} – ${dayText(statement.dateTo, locale)} (${statement.currency})`,
  );
  doc.moveDown(1);
  header();
  row({ description: text.opening, balance: money(statement.openingBalance) });
  for (const item of statement.data) {
    row({
      date: dayText(item.transactionDate, locale),
      entryNo: item.entryNo,
      documentNo: item.documentNo ?? '',
      description: item.description,
      debit: Number(item.debit) === 0 ? '' : money(item.debit),
      credit: Number(item.credit) === 0 ? '' : money(item.credit),
      balance: money(item.balance),
    });
  }
  row(
    {
      description: text.total,
      debit: money(statement.totalDebit),
      credit: money(statement.totalCredit),
      balance: money(statement.closingBalance),
    },
    true,
  );
  doc.font(FONT).fontSize(7).moveDown(1);
  if (doc.y + 24 > bottom) doc.addPage();
  doc.text(text.note, MARGIN, doc.y, { width: doc.page.width - MARGIN * 2 });

  const { count } = doc.bufferedPageRange();
  for (let index = 0; index < count; index += 1) {
    doc.switchToPage(index);
    // Alt boşluğa yazı, yeni sayfa açılmasın diye kenar boşluğu kaldırılarak basılır.
    doc.page.margins.bottom = 0;
    doc.fontSize(7).text(`${text.page} ${index + 1} / ${count}`, MARGIN, doc.page.height - MARGIN, {
      width: doc.page.width - MARGIN * 2,
      align: 'right',
      lineBreak: false,
    });
  }
  doc.end();
  return done;
}
