'use client';

import { answerSourcesSchema, type Company, type ReportIntent } from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ErrorAlert } from '@/components/error-alert';
import { LoadError, Loading } from '@/components/states';
import { Dialog } from '@/components/ui/dialog';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, write } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';

/** Yanıttaki sayıyı oluşturan kayıtlar. Fiş satırı fişi, vade satırı cari kartı açar. */
export function SourcesDialog(props: {
  company: Company;
  intent: ReportIntent;
  onOpenEntry: (id: string) => void;
  onClose: () => void;
}) {
  const { company, intent } = props;
  const t = useTranslations('Assistant');
  const locale = useLocale();
  const sources = useQuery({
    queryKey: ['assistant-sources', company.id, intent],
    queryFn: () =>
      write(
        'POST',
        `/companies/${company.id}/assistant/sources`,
        { intent, locale },
        answerSourcesSchema,
      ),
  });
  const { data } = sources;
  return (
    <Dialog wide title={t('sourcesTitle')} onClose={props.onClose}>
      {sources.error instanceof ApiRequestError && sources.error.answered ? (
        <ErrorAlert error={sources.error} />
      ) : sources.isError ? (
        <LoadError onRetry={() => void sources.refetch()} />
      ) : !data ? (
        <Loading />
      ) : data.count === 0 ? (
        <p>{t('noSources')}</p>
      ) : (
        <div className="space-y-3">
          <p className="font-medium tabular-nums">
            {t('sourcesTotal', {
              count: data.count,
              total: formatMoney(data.total, data.currency, locale),
            })}
          </p>
          <Table label={t('sourcesTitle')}>
            <thead>
              <tr className="border-b">
                <th className={headCell}>{t('date')}</th>
                <th className={headCell}>{t('reference')}</th>
                <th className={headCell}>{t('descriptionColumn')}</th>
                <th className={numberHead}>{t('amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.rows.map((row) => {
                const { journalEntryId } = row;
                return (
                  <tr key={row.id}>
                    <td className={`${cell} whitespace-nowrap`}>{formatDay(row.date, locale)}</td>
                    <td className={`${cell} whitespace-nowrap`}>{row.reference || '–'}</td>
                    <td className={`${cell} min-w-40`}>
                      {journalEntryId ? (
                        <button
                          type="button"
                          className="row-link"
                          onClick={() => props.onOpenEntry(journalEntryId)}
                        >
                          {row.description}
                        </button>
                      ) : (
                        <Link
                          className="row-link"
                          href={`/companies/${company.id}/counterparties/${row.counterpartyId}`}
                        >
                          {row.description}
                        </Link>
                      )}
                    </td>
                    <td className={numberCell}>{formatMoney(row.amount, row.currency, locale)}</td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {data.rows.length < data.count && (
            <p className="text-sm text-muted-foreground">
              {t('sourcesLimited', { shown: data.rows.length })}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
