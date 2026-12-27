import type { Locale, ReportColumn } from '@on-muhasebe/shared';
import PDFDocument from 'pdfkit';
import { FONT, FONT_BOLD } from '../statement.pdf';
import { dayText, decimalText } from '../statement.text';
import { metaLines } from './report.meta';
import type { ReportDocument, TableRow } from './report.table';
import { REPORT_TEXT } from './report.text';

const MARGIN = 36;
const PADDING = 4;
const FONT_SIZE = 7.5;
const MIN_FONT_SIZE = 5;
const MIN_TEXT_WIDTH = 90;

const show = (value: string | null, { kind }: ReportColumn, locale: Locale): string => {
  if (value === null) return '';
  if (kind === 'money') return decimalText(value, locale);
  if (kind === 'date') return dayText(value, locale);
  if (kind === 'percent') {
    const [number, sign] = [Number(value).toFixed(1), locale === 'tr'];
    return sign ? `%${number.replace('.', ',')}` : `${number}%`;
  }
  return value;
};

/** Ürün logosu; `apps/web/src/components/logo.tsx` ile aynı çizim. */
function logo(doc: PDFKit.PDFDocument, x: number, y: number, size: number): void {
  doc
    .save()
    .translate(x, y)
    .scale(size / 32);
  doc.roundedRect(0, 0, 32, 32, 8).fill('#3538CD');
  doc
    .path('M9 23v-4M16 23v-8.5M23 23V10')
    .lineWidth(3.8)
    .lineCap('round')
    .strokeColor('#ffffff')
    .stroke();
  doc.restore();
}

export function reportPdf(report: ReportDocument, locale: Locale): Promise<Buffer> {
  const text = REPORT_TEXT[locale];
  const widest = Math.max(...report.sections.map(({ columns }) => columns.length));
  const doc = new PDFDocument({
    size: widest > 9 ? 'A3' : 'A4',
    layout: widest > 5 ? 'landscape' : 'portrait',
    margin: MARGIN,
    bufferPages: true,
    lang: locale,
    info: { Title: report.title },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const width = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - MARGIN - 20;

  const table = (title: string, columns: ReportColumn[], rows: TableRow[]) => {
    const number = columns.map(({ kind }) => kind === 'money' || kind === 'percent');
    // Tutar sütunu en geniş değerine göre açılır; tutar asla iki satıra bölünmez.
    const layout = (size: number) => {
      const needed = columns.map((column, index) => {
        if (!number[index]) return 0;
        doc.font(FONT_BOLD).fontSize(size);
        // Başlık kelime arasından bölünebilir, kelimenin içinden bölünmez.
        const longest = [
          ...column.label.split(' '),
          ...rows.map(({ cells }) => show(cells[index] ?? null, column, locale)),
        ];
        return Math.max(42, ...longest.map((value) => doc.widthOfString(value) + PADDING * 2 + 1));
      });
      const texts = number.filter((isNumber) => !isNumber).length;
      const share = (width - needed.reduce((sum, value) => sum + value, 0)) / texts;
      return {
        fits: share >= MIN_TEXT_WIDTH / Math.min(texts, 2),
        widths: needed.map((value, i) => (number[i] ? value : share)),
      };
    };
    let size = FONT_SIZE;
    while (!layout(size).fits && size > MIN_FONT_SIZE) size -= 0.5;
    const { widths } = layout(size);

    const draw = (cells: string[], bold: boolean, heading = false) => {
      const style = () =>
        doc
          .font(bold ? FONT_BOLD : FONT)
          .fontSize(size)
          .fillColor('#1b1c2b');
      const cellWidth = (index: number) => (heading ? width : (widths[index] ?? 0)) - PADDING * 2;
      style();
      const height =
        Math.max(
          ...cells.map((value, index) =>
            doc.heightOfString(value || ' ', { width: cellWidth(index) }),
          ),
        ) +
        PADDING * 2;
      if (doc.y + height > bottom) {
        doc.addPage();
        head();
        style();
      }
      const top = doc.y;
      let x = MARGIN;
      cells.forEach((value, index) => {
        doc.text(value, x + PADDING, top + PADDING, {
          width: cellWidth(index),
          align: number[index] ? 'right' : 'left',
        });
        x += widths[index] ?? 0;
      });
      doc
        .moveTo(MARGIN, top + height)
        .lineTo(MARGIN + width, top + height)
        .lineWidth(0.5)
        .strokeColor('#d5d6e3')
        .stroke();
      doc.x = MARGIN;
      doc.y = top + height;
    };
    const head = () =>
      draw(
        columns.map(({ label }) => label),
        true,
      );
    if (doc.y + 70 > bottom) doc.addPage();
    doc.font(FONT_BOLD).fontSize(10).fillColor('#1b1c2b').text(title, MARGIN, doc.y);
    doc.moveDown(0.3);
    head();
    for (const { style, cells } of rows) {
      if (style === 'heading') draw([cells[0] ?? ''], true, true);
      else
        draw(
          columns.map((column, index) => show(cells[index] ?? null, column, locale)),
          style === 'total',
        );
    }
    doc.moveDown(1.2);
  };

  logo(doc, MARGIN, MARGIN, 34);
  doc.font(FONT_BOLD).fontSize(15).fillColor('#1b1c2b');
  doc.text(report.title, MARGIN + 44, MARGIN - 1, { width: width - 44 });
  doc
    .font(FONT)
    .fontSize(10)
    .text(report.companyName, { width: width - 44 });
  doc.fontSize(8);
  doc.x = MARGIN;
  doc.y = Math.max(doc.y, MARGIN + 34) + 10;
  for (const line of metaLines(report, locale)) doc.text(line, { width });
  doc.moveDown(0.6);
  for (const note of report.notes) doc.font(FONT_BOLD).fontSize(7.5).text(note, { width });
  doc.moveDown(1);
  for (const { title, columns, rows } of report.sections) table(title, columns, rows);

  const { count } = doc.bufferedPageRange();
  for (let index = 0; index < count; index += 1) {
    doc.switchToPage(index);
    doc.page.margins.bottom = 0;
    doc
      .font(FONT)
      .fontSize(7)
      .text(`${text.page} ${index + 1} / ${count}`, MARGIN, doc.page.height - MARGIN, {
        width,
        align: 'right',
        lineBreak: false,
      });
  }
  doc.end();
  return done;
}
