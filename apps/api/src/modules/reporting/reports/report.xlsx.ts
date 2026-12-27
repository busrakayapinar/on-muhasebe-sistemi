import type { Locale, ReportColumn } from '@on-muhasebe/shared';
import type { Cell, Row } from 'write-excel-file/node' with { 'resolution-mode': 'import' };
import { metaLines } from './report.meta';
import type { ReportDocument, RowSum } from './report.table';

const BOLD = { fontWeight: 'bold' as const };
const HEAD = { ...BOLD, backgroundColor: '#3538CD', textColor: '#FFFFFF' };
const TOTAL = { ...BOLD, backgroundColor: '#ECECF6' };
const FORMATS = { money: '#,##0.00', percent: '0.0"%"' };

const letter = (index: number): string =>
  (index >= 26 ? letter(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26));

/** Ardışık satırlar aralık olur: [2,3,4,7] → "B5:B7,B10" (`first` ilk satırın Excel numarası). */
function ranges(rows: readonly number[], name: string, first: number): string {
  const groups: [number, number][] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last[1] === row - 1) last[1] = row;
    else groups.push([row, row]);
  }
  return groups
    .map(([from, to]) =>
      from === to ? `${name}${from + first}` : `${name}${from + first}:${name}${to + first}`,
    )
    .join(',');
}

export function sumFormula({ plus, minus }: RowSum, column: number, first: number): string {
  const name = letter(column);
  const part = (rows: number[]) => (rows.length > 0 ? `SUM(${ranges(rows, name, first)})` : '0');
  return `=${part(plus)}${minus.length > 0 ? `-${part(minus)}` : ''}`;
}

/** Metin hücresinin türü açıktır; "=" ile başlayan açıklama formül olarak çalışmaz. */
function toCell(value: string | null, { kind }: ReportColumn, style: object): Cell {
  if (value === null) return { type: String, value: '', ...style };
  if (kind === 'date') {
    return {
      type: Date,
      value: new Date(`${value}T00:00:00Z`),
      format: 'dd.mm.yyyy',
      ...style,
    };
  }
  // Excel sayıyı ikili ondalık tutar; dönüşüm yalnızca dosyaya yazarken yapılır.
  return kind === 'text'
    ? { type: String, value, ...style }
    : { type: Number, value: Number(value), format: FORMATS[kind], ...style };
}

export async function reportXlsx(report: ReportDocument, locale: Locale): Promise<Buffer> {
  const line = (value: string, style: object = {}): Row => [{ type: String, value, ...style }];
  const rows: Row[] = [
    line(report.title, { ...BOLD, fontSize: 14 }),
    line(report.companyName, BOLD),
    ...metaLines(report, locale).map((value) => line(value)),
    ...report.notes.map((value) => line(value)),
  ];
  for (const { title, columns, rows: items } of report.sections) {
    rows.push([], line(title, BOLD));
    rows.push(
      columns.map(({ label, kind }) => ({
        type: String,
        value: label,
        align: kind === 'money' || kind === 'percent' ? ('right' as const) : ('left' as const),
        ...HEAD,
      })),
    );
    const first = rows.length + 1;
    for (const { style, cells, sum } of items) {
      const look = style === 'total' ? TOTAL : style === 'heading' ? BOLD : {};
      rows.push(
        columns.map((column, index) =>
          sum && column.kind === 'money'
            ? {
                type: 'Formula' as const,
                value: sumFormula(sum, index, first),
                format: FORMATS.money,
                ...look,
              }
            : toCell(cells[index] ?? null, column, look),
        ),
      );
    }
  }
  const widest = Math.max(...report.sections.map(({ columns }) => columns.length));
  const { default: write } = await import('write-excel-file/node');
  return write(rows, {
    sheet: report.title,
    columns: Array.from({ length: widest }, (_, index) => ({ width: index === 0 ? 36 : 20 })),
  }).toBuffer();
}
