import {
  money,
  type MoneyInput,
  type Report,
  type ReportColumn,
  type ReportRow,
  toMoneyString,
} from '@on-muhasebe/shared';

/** Toplam satırının hangi satırlardan çıktığı; Excel formülü de buradan yazılır. */
export interface RowSum {
  plus: number[];
  minus: number[];
}
export interface TableRow extends ReportRow {
  sum?: RowSum;
}
export interface ReportSection {
  title: string;
  columns: ReportColumn[];
  rows: TableRow[];
}
export interface ReportDocument extends Omit<Report, 'sections'> {
  sections: ReportSection[];
}

export const sumOf = (values: readonly (MoneyInput | null | undefined)[]): string =>
  toMoneyString(
    values.reduce((total: ReturnType<typeof money>, value) => total.plus(value ?? '0'), money('0')),
  );

export const column = (
  key: string,
  label: string,
  kind: ReportColumn['kind'] = 'money',
): ReportColumn => ({ key, label, kind });

/** Rapor bölümü. Toplamlar elle verilmez; işaret edilen satırlardan hesaplanır. */
export class TableBuilder {
  private readonly rows: TableRow[] = [];

  constructor(
    private readonly title: string,
    private readonly columns: ReportColumn[],
  ) {}

  /** Eklenen satırın sırası döner; toplam satırı onu bununla gösterir. */
  item(...cells: (string | null)[]): number {
    return this.push({ style: 'item', cells });
  }

  heading(label: string): void {
    this.push({ style: 'heading', cells: this.columns.map((_, index) => (index ? null : label)) });
  }

  /** `cells` tutar olmayan sütunlar içindir. */
  total(cells: (string | null)[], plus: number[], minus: number[] = []): number {
    const pick = (rows: number[], index: number) =>
      sumOf(rows.map((row) => this.rows[row]?.cells[index]));
    return this.push({
      style: 'total',
      cells: this.columns.map(({ kind }, index) =>
        kind === 'money'
          ? toMoneyString(money(pick(plus, index)).minus(pick(minus, index)))
          : (cells[index] ?? null),
      ),
      sum: { plus, minus },
    });
  }

  build(): ReportSection {
    return { title: this.title, columns: this.columns, rows: this.rows };
  }

  private push(row: TableRow): number {
    return this.rows.push(row) - 1;
  }
}
