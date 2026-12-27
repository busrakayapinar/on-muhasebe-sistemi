import type { Locale } from '@on-muhasebe/shared';
import { dayText } from '../statement.text';
import type { ReportDocument } from './report.table';
import { REPORT_TEXT } from './report.text';

/** Her dosyanın başında bulunan zorunlu bilgiler. */
export function metaLines(report: ReportDocument, locale: Locale): string[] {
  const text = REPORT_TEXT[locale];
  const end = dayText(report.dateTo, locale);
  const cutoff = new Intl.DateTimeFormat(locale === 'tr' ? 'tr-TR' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(report.dataCutoffAt));
  return [
    (report.type === 'AGING'
      ? `${text.asOf}: ${end}`
      : `${text.period}: ${dayText(report.dateFrom, locale)} – ${end}`) + ` (${report.currency})`,
    `${text.cutoff}: ${cutoff} UTC`,
    `${text.drafts}: ${report.draftCount}`,
  ];
}
