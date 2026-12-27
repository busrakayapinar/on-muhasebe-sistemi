'use client';

import { type Report, type ReportColumn, type ReportRow } from '@on-muhasebe/shared';
import { useLocale, useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { formatDay, formatMoney, formatPercent } from '@/lib/format';
import { cn } from '@/lib/utils';

const isNumber = ({ kind }: ReportColumn) => kind === 'money' || kind === 'percent';

/** Etiketler sunucudan istenen dilde gelir; dosyayla ekran aynı kelimeleri kullanır. */
export function ReportView({ report }: { report: Report }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const cutoff = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="space-y-6">
      {report.notes.map((note, index) => (
        <Alert
          key={note}
          tone={index === 0 && /^(VAT|LEDGER)/.test(report.type) ? 'warning' : 'info'}
        >
          {note}
        </Alert>
      ))}
      <p className="text-sm text-muted-foreground">
        {t('cutoff', { time: cutoff.format(new Date(report.dataCutoffAt)) })}
        {report.draftCount > 0 && ` · ${t('drafts', { count: report.draftCount })}`}
      </p>
      {report.sections.map(({ title, columns, rows }) => (
        <section key={title} className="space-y-3">
          <h2 className="section-title">{title}</h2>
          {rows.some(({ style }) => style === 'item') ? (
            <Table label={title}>
              <thead>
                <tr className="border-b">
                  {columns.map((column) => (
                    <th key={column.key} className={isNumber(column) ? numberHead : headCell}>
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((row, index) => (
                  <Row key={index} row={row} columns={columns} currency={report.currency} />
                ))}
              </tbody>
            </Table>
          ) : (
            <p className="panel p-4 text-sm text-muted-foreground">{t('empty')}</p>
          )}
        </section>
      ))}
      {report.truncated && <p className="text-sm text-muted-foreground">{t('truncated')}</p>}
    </div>
  );
}

function Row(props: { row: ReportRow; columns: ReportColumn[]; currency: string }) {
  const { row, columns, currency } = props;
  const locale = useLocale();
  if (row.style === 'heading') {
    return (
      <tr>
        <th scope="rowgroup" colSpan={columns.length} className={`${cell} text-left font-semibold`}>
          {row.cells[0]}
        </th>
      </tr>
    );
  }
  const show = (value: string | null | undefined, { kind }: ReportColumn) => {
    if (value === null || value === undefined) return '';
    if (kind === 'money') return formatMoney(value, currency, locale);
    if (kind === 'percent') return formatPercent(value, locale);
    return kind === 'date' ? formatDay(value, locale) : value;
  };
  return (
    <tr className={cn(row.style === 'total' && 'bg-muted/60 font-semibold')}>
      {columns.map((column, index) => (
        <td key={column.key} className={isNumber(column) ? numberCell : cell}>
          {show(row.cells[index], column)}
        </td>
      ))}
    </tr>
  );
}
