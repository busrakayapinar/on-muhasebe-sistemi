'use client';

import {
  type Company,
  ENTRY_STATUSES,
  hasPermission,
  type JournalEntry,
  journalEntryListSchema,
  type JournalEntrySummary,
} from '@on-muhasebe/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { read } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';
import { EntryDialog } from './entry-dialog';
import { EntryForm } from './entry-form';

export default function JournalPage() {
  return <CompanyScreen>{(company) => <Journal company={company} />}</CompanyScreen>;
}

function Journal({ company }: { company: Company }) {
  const t = useTranslations('Journal');
  const [filters, setFilters] = useState({ status: '', dateFrom: '', dateTo: '' });
  const [openId, setOpenId] = useState<string>();
  const [form, setForm] = useState<JournalEntry | 'new'>();
  const active = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
  const list = useInfiniteQuery({
    queryKey: ['journal', company.id, 'list', active],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      read(
        `/companies/${company.id}/journal-entries?${new URLSearchParams({
          ...active,
          ...(pageParam ? { cursor: pageParam } : {}),
        }).toString()}`,
        journalEntryListSchema,
      ),
    getNextPageParam: ({ page }) => page.nextCursor,
  });
  const rows = list.data?.pages.flatMap(({ data }) => data) ?? [];
  const setFilter = (name: keyof typeof filters) => (event: { target: { value: string } }) =>
    setFilters((current) => ({ ...current, [name]: event.target.value }));

  if (form) {
    return (
      <EntryForm
        company={company}
        entry={form === 'new' ? undefined : form}
        onCancel={() => setForm(undefined)}
        onSaved={(id) => {
          setForm(undefined);
          setOpenId(id);
        }}
      />
    );
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        {hasPermission(company.role, 'journal.draft') && (
          <Button onClick={() => setForm('new')}>
            <Plus aria-hidden />
            {t('add')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Select
          aria-label={t('filterStatus')}
          className="w-40"
          value={filters.status}
          onChange={setFilter('status')}
        >
          <option value="">{t('all')}</option>
          {ENTRY_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(value)}
            </option>
          ))}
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
        <p role="status">{Object.keys(active).length > 0 ? t('noResults') : t('empty')}</p>
      ) : (
        <>
          <EntryTable rows={rows} currency={company.baseCurrency} onOpen={setOpenId} />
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
          onEdit={(entry) => {
            setOpenId(undefined);
            setForm(entry);
          }}
          onClose={() => setOpenId(undefined)}
        />
      )}
    </section>
  );
}

function EntryTable(props: {
  rows: JournalEntrySummary[];
  currency: string;
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('Journal');
  const locale = useLocale();
  const cell = 'px-4 py-3 align-top';
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className={`${cell} font-medium`}>{t('date')}</th>
            <th className={`${cell} font-medium`}>{t('no')}</th>
            <th className={`${cell} font-medium`}>{t('description')}</th>
            <th className={`${cell} font-medium`}>{t('source')}</th>
            <th className={`${cell} font-medium`}>{t('status')}</th>
            <th className={`${cell} text-right font-medium`}>{t('total')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {props.rows.map((row) => (
            <tr key={row.id}>
              <td className={`${cell} whitespace-nowrap`}>
                {formatDay(row.transactionDate, locale)}
              </td>
              <td className={`${cell} whitespace-nowrap tabular-nums`}>
                {row.entryNo === null ? '–' : `${row.fiscalYear}/${row.entryNo}`}
              </td>
              <td className={`${cell} min-w-48`}>
                <button
                  type="button"
                  className="rounded-sm text-left font-medium break-words underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => props.onOpen(row.id)}
                >
                  {row.description}
                </button>
              </td>
              <td className={`${cell} whitespace-nowrap`}>{t(row.sourceType)}</td>
              <td className={cell}>{t(row.status)}</td>
              <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>
                {formatMoney(row.total, props.currency, locale)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
