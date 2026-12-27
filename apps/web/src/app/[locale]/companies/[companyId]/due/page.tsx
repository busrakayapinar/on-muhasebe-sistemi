'use client';

import {
  type Company,
  type Due,
  DUE_BUCKETS,
  type DueBucket,
  type DueItem,
  dueSchema,
  hasPermission,
} from '@on-muhasebe/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { CompanyScreen } from '@/components/company-screen';
import { DueDays } from '@/components/due-days';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { read } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';

export default function DuePage() {
  return <CompanyScreen>{(company) => <DueCenter company={company} />}</CompanyScreen>;
}

function DueCenter({ company }: { company: Company }) {
  const t = useTranslations('Due');
  const due = useQuery({
    queryKey: ['due', company.id],
    queryFn: () => read(`/companies/${company.id}/due`, dueSchema),
  });
  return (
    <section className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      {due.isError ? (
        <LoadError onRetry={() => void due.refetch()} />
      ) : !due.data ? (
        <Loading />
      ) : due.data.items.length === 0 ? (
        <EmptyState text={t('empty')} />
      ) : (
        <>
          {DUE_BUCKETS.map((bucket) => (
            <Bucket key={bucket} bucket={bucket} due={due.data} company={company} />
          ))}
          {due.data.truncated && <p className="text-sm text-muted-foreground">{t('truncated')}</p>}
        </>
      )}
    </section>
  );
}

function Bucket(props: { bucket: DueBucket; due: Due; company: Company }) {
  const { bucket, due, company } = props;
  const t = useTranslations('Due');
  const locale = useLocale();
  const items = due.items.filter((item) => item.bucket === bucket);
  const total = due.totals.find((item) => item.bucket === bucket);
  if (items.length === 0 || !total) return null;
  const canPay = hasPermission(company.role, 'journal.draft') && !bucket.startsWith('CHEQUE');
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="section-title">
          {t(bucket)} ({total.count})
        </h2>
        <p className="font-semibold tabular-nums">
          {formatMoney(total.total, due.currency, locale)}
        </p>
      </div>
      <Table label={t(bucket)}>
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('card')}</th>
            <th className={headCell}>{t('reference')}</th>
            <th className={headCell}>{t('dueDate')}</th>
            <th className={numberHead}>{t('amount')}</th>
            {canPay && (
              <th className={headCell}>
                <span className="sr-only">{t('action')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => (
            <Row key={item.id} item={item} company={company} canPay={canPay} />
          ))}
        </tbody>
      </Table>
    </section>
  );
}

function Row({ item, company, canPay }: { item: DueItem; company: Company; canPay: boolean }) {
  const t = useTranslations('Due');
  const locale = useLocale();
  const base = `/companies/${company.id}`;
  const direction = item.bucket.endsWith('RECEIVABLE') ? 'COLLECTION' : 'PAYMENT';
  return (
    <tr>
      <td className={`${cell} min-w-40`}>
        <Link className="row-link" href={`${base}/counterparties/${item.counterpartyId}`}>
          {item.counterpartyName}
        </Link>
      </td>
      <td className={`${cell} whitespace-nowrap`}>
        {item.reference || t('receipt')}
        {item.chequeType && <p className="text-muted-foreground">{t(item.chequeType)}</p>}
      </td>
      <td className={`${cell} whitespace-nowrap`}>
        {formatDay(item.dueDate, locale)}
        <DueDays daysLate={item.daysLate} />
      </td>
      <td className={numberCell}>{formatMoney(item.openAmount, item.currency, locale)}</td>
      {canPay && (
        <td className={`${cell} text-right whitespace-nowrap`}>
          <Link
            className="row-link"
            href={`${base}/payments?new=${direction}&card=${item.counterpartyId}`}
          >
            {t(direction)}
          </Link>
        </td>
      )}
    </tr>
  );
}
