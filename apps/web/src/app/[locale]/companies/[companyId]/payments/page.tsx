'use client';

import {
  type Company,
  hasPermission,
  journalEntryListSchema,
  PAYMENT_DIRECTIONS,
  type PaymentDirection,
} from '@on-muhasebe/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { usePathname, useRouter } from '@/i18n/navigation';
import { read } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';
import { EntryDialog } from '../journal/entry-dialog';
import { PaymentForm } from './payment-form';

export default function PaymentsPage() {
  return <CompanyScreen>{(company) => <Payments company={company} />}</CompanyScreen>;
}

function Payments({ company }: { company: Company }) {
  const t = useTranslations('Payments');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const canCreate = hasPermission(company.role, 'journal.draft');
  // Vade ve özet ekranındaki bağlantılar formu cari seçili açar.
  const search = useSearchParams();
  const adding = canCreate
    ? PAYMENT_DIRECTIONS.find((value) => value === search.get('new'))
    : undefined;
  const [openId, setOpenId] = useState<string>();
  const list = useInfiniteQuery({
    queryKey: ['journal', company.id, 'payments'],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      read(
        `/companies/${company.id}/journal-entries?${new URLSearchParams({
          sourceType: 'PAYMENT',
          ...(pageParam ? { cursor: pageParam } : {}),
        }).toString()}`,
        journalEntryListSchema,
      ),
    getNextPageParam: ({ page }) => page.nextCursor,
  });
  const rows = list.data?.pages.flatMap(({ data }) => data) ?? [];
  const open = (direction: PaymentDirection) => router.push(`${pathname}?new=${direction}`);

  if (adding) {
    return (
      <PaymentForm
        key={adding}
        company={company}
        direction={adding}
        cardId={search.get('card') ?? ''}
        onCancel={() => router.replace(pathname)}
        onSaved={(id) => {
          router.replace(pathname);
          setOpenId(id);
        }}
      />
    );
  }
  return (
    <section className="space-y-5">
      <PageHeader
        title={t('title')}
        actions={
          canCreate && (
            <>
              <Button onClick={() => open('COLLECTION')}>
                <ArrowDownLeft aria-hidden />
                {t('COLLECTION')}
              </Button>
              <Button variant="outline" onClick={() => open('PAYMENT')}>
                <ArrowUpRight aria-hidden />
                {t('PAYMENT')}
              </Button>
            </>
          )
        }
      />
      {list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState text={t('empty')} />
      ) : (
        <>
          <Table label={t('title')}>
            <thead>
              <tr className="border-b">
                <th className={headCell}>{t('date')}</th>
                <th className={headCell}>{t('description')}</th>
                <th className={headCell}>{t('status')}</th>
                <th className={numberHead}>{t('amount')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className={`${cell} whitespace-nowrap`}>
                    {formatDay(row.transactionDate, locale)}
                  </td>
                  <td className={`${cell} min-w-48`}>
                    <button type="button" className="row-link" onClick={() => setOpenId(row.id)}>
                      {row.description}
                    </button>
                  </td>
                  <td className={cell}>
                    <StatusBadge status={row.status} />
                  </td>
                  <td className={numberCell}>
                    {formatMoney(row.total, company.baseCurrency, locale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="text-sm text-muted-foreground">{t('undoNote')}</p>
          {list.hasNextPage && (
            <Button
              variant="outline"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t('more')}
            </Button>
          )}
        </>
      )}
      {openId && (
        <EntryDialog
          key={openId}
          company={company}
          id={openId}
          onOpen={setOpenId}
          onEdit={() => setOpenId(undefined)}
          onClose={() => setOpenId(undefined)}
        />
      )}
    </section>
  );
}
