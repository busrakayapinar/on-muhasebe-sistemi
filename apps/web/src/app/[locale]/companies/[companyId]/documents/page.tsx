'use client';

import {
  type Company,
  DOCUMENT_DIRECTIONS,
  type DocumentDirection,
  documentListSchema,
  type DocumentSummary,
  hasPermission,
  money,
} from '@on-muhasebe/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { usePathname, useRouter } from '@/i18n/navigation';
import { read } from '@/lib/api';
import { formatDay, formatMoney, today } from '@/lib/format';
import { DocumentDialog } from './document-dialog';
import { DocumentForm } from './document-form';

export default function DocumentsPage() {
  return <CompanyScreen>{(company) => <Documents company={company} />}</CompanyScreen>;
}

function Documents({ company }: { company: Company }) {
  const t = useTranslations('Documents');
  const router = useRouter();
  const pathname = usePathname();
  const canCreate = hasPermission(company.role, 'journal.draft');
  // Özet ekranındaki kısayol formu doğrudan açar.
  const requested = useSearchParams().get('new');
  const adding = canCreate ? DOCUMENT_DIRECTIONS.find((value) => value === requested) : undefined;
  const [filters, setFilters] = useState({ direction: '', state: '', dateFrom: '', dateTo: '' });
  const [openId, setOpenId] = useState<string>();
  const active = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const list = useInfiniteQuery({
    queryKey: ['documents', company.id, 'list', active],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      read(
        `/companies/${company.id}/documents?${new URLSearchParams({
          ...active,
          ...(pageParam ? { cursor: pageParam } : {}),
        }).toString()}`,
        documentListSchema,
      ),
    getNextPageParam: ({ page }) => page.nextCursor,
  });
  const rows = list.data?.pages.flatMap(({ data }) => data) ?? [];
  const open = (direction: DocumentDirection) => router.push(`${pathname}?new=${direction}`);
  const setFilter = (name: keyof typeof filters) => (event: { target: { value: string } }) =>
    setFilters((current) => ({ ...current, [name]: event.target.value }));

  if (adding) {
    return (
      <DocumentForm
        key={adding}
        company={company}
        direction={adding}
        onCancel={() => router.replace(pathname)}
        onSaved={(id) => {
          router.replace(pathname);
          setOpenId(id);
        }}
      />
    );
  }
  const actions = canCreate && (
    <>
      <Button onClick={() => open('OUTGOING')}>
        <Plus aria-hidden />
        {t('addIncome')}
      </Button>
      <Button variant="outline" onClick={() => open('INCOMING')}>
        <Minus aria-hidden />
        {t('addExpense')}
      </Button>
    </>
  );
  return (
    <section className="space-y-5">
      <PageHeader title={t('title')} actions={actions} />
      <div className="flex flex-wrap items-end gap-3">
        <Select
          aria-label={t('direction')}
          className="w-52"
          value={filters.direction}
          onChange={setFilter('direction')}
        >
          <option value="">{t('all')}</option>
          {DOCUMENT_DIRECTIONS.map((value) => (
            <option key={value} value={value}>
              {t(value)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t('state')}
          className="w-48"
          value={filters.state}
          onChange={setFilter('state')}
        >
          <option value="">{t('allStates')}</option>
          <option value="OPEN">{t('OPEN')}</option>
          <option value="DRAFT">{t('pendingApproval')}</option>
        </Select>
        {(['dateFrom', 'dateTo'] as const).map((name) => (
          <label key={name} className="space-y-1 text-sm">
            <span className="block text-muted-foreground">{t(name)}</span>
            <Input type="date" className="w-44" value={filters[name]} onChange={setFilter(name)} />
          </label>
        ))}
      </div>
      {list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        Object.keys(active).length > 0 ? (
          <EmptyState text={t('noResults')} />
        ) : (
          <EmptyState text={t('empty')} />
        )
      ) : (
        <>
          <DocumentTable rows={rows} onOpen={setOpenId} />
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
        <DocumentDialog
          key={openId}
          company={company}
          id={openId}
          onClose={() => setOpenId(undefined)}
        />
      )}
    </section>
  );
}

function DocumentTable(props: { rows: DocumentSummary[]; onOpen: (id: string) => void }) {
  const t = useTranslations('Documents');
  const locale = useLocale();
  return (
    <Table label={t('title')}>
      <thead>
        <tr className="border-b">
          <th className={headCell}>{t('date')}</th>
          <th className={headCell}>{t('document')}</th>
          <th className={headCell}>{t('card')}</th>
          <th className={headCell}>{t('dueDate')}</th>
          <th className={headCell}>{t('state')}</th>
          <th className={numberHead}>{t('total')}</th>
          <th className={numberHead}>{t('open')}</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {props.rows.map((row) => {
          const isOpen = row.status === 'POSTED' && money(row.openAmount).gt(0);
          return (
            <tr key={row.id}>
              <td className={`${cell} whitespace-nowrap`}>{formatDay(row.documentDate, locale)}</td>
              <td className={`${cell} min-w-36`}>
                <button type="button" className="row-link" onClick={() => props.onOpen(row.id)}>
                  {row.documentNo ?? t(row.documentType)}
                </button>
                <p className="text-muted-foreground">{t(row.direction)}</p>
              </td>
              <td className={`${cell} min-w-36 break-words`}>{row.counterpartyName ?? '–'}</td>
              <td className={`${cell} whitespace-nowrap`}>
                {formatDay(row.dueDate, locale)}
                {isOpen && row.dueDate < today() && (
                  <p className="text-destructive">{t('overdue')}</p>
                )}
              </td>
              <td className={cell}>
                <StatusBadge status={row.status} />
              </td>
              <td className={numberCell}>{formatMoney(row.payableTotal, row.currency, locale)}</td>
              <td className={numberCell}>{formatMoney(row.openAmount, row.currency, locale)}</td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
