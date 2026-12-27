'use client';

import {
  type Company,
  type ExportFormat,
  hasPermission,
  money,
  type StatementRow,
  statementSchema,
} from '@on-muhasebe/shared';
import { keepPreviousData, useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { ArrowLeft, Download } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Input } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, download, read } from '@/lib/api';
import { formatDay, formatMoney, today } from '@/lib/format';
import { EntryDialog } from '../../journal/entry-dialog';

export default function StatementPage() {
  return <CompanyScreen>{(company) => <StatementView company={company} />}</CompanyScreen>;
}

function StatementView({ company }: { company: Company }) {
  const { cardId } = useParams<{ cardId: string }>();
  const t = useTranslations('Statement');
  const locale = useLocale();
  const [range, setRange] = useState(() => ({
    dateFrom: `${today().slice(0, 4)}-01-01`,
    dateTo: today(),
  }));
  const [openId, setOpenId] = useState<string>();
  const valid = range.dateFrom !== '' && range.dateTo !== '' && range.dateFrom <= range.dateTo;
  const path = `/companies/${company.id}/counterparties/${cardId}/statement`;
  const list = useInfiniteQuery({
    queryKey: ['statement', company.id, cardId, range],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      read(
        `${path}?${new URLSearchParams({
          ...range,
          ...(pageParam ? { cursor: pageParam } : {}),
        }).toString()}`,
        statementSchema,
      ),
    getNextPageParam: ({ page }) => page.nextCursor,
    enabled: valid,
    placeholderData: keepPreviousData,
  });
  const save = useMutation({
    mutationFn: (format: ExportFormat) =>
      download(
        `${path}/export?${new URLSearchParams({ ...range, format, locale }).toString()}`,
        // Cari adı dosya adına yazılmaz: indirilenler klasörü başkasına görünebilir.
        `${t('fileName')}-${range.dateFrom}-${range.dateTo}.${format}`,
      ),
  });
  const head = list.data?.pages[0];
  const rows = list.data?.pages.flatMap(({ data }) => data) ?? [];
  const show = (value: string) => formatMoney(value, company.baseCurrency, locale);
  if (list.error instanceof ApiRequestError && list.error.code === 'NOT_FOUND') {
    return <ErrorAlert error={list.error} />;
  }
  return (
    <section className="space-y-5">
      <Link
        href={`/companies/${company.id}/counterparties`}
        className="row-link inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t('back')}
      </Link>
      <PageHeader
        title={head?.counterpartyName ?? t('title')}
        description={t('title')}
        actions={
          hasPermission(company.role, 'report.export') &&
          (['pdf', 'xlsx'] as const).map((format) => (
            <Button
              key={format}
              variant="outline"
              disabled={!valid || save.isPending}
              onClick={() => save.mutate(format)}
            >
              <Download aria-hidden />
              {t(format)}
            </Button>
          ))
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        {(['dateFrom', 'dateTo'] as const).map((name) => (
          <label key={name} className="space-y-1 text-sm">
            <span className="block text-muted-foreground">{t(name)}</span>
            <Input
              type="date"
              className="w-44"
              value={range[name]}
              onChange={(event) => setRange({ ...range, [name]: event.target.value })}
            />
          </label>
        ))}
      </div>
      <ErrorAlert error={save.error} />
      {!valid ? (
        <Alert tone="warning">{t('rangeError')}</Alert>
      ) : list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !head ? (
        <Loading />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(['openingBalance', 'totalDebit', 'totalCredit', 'closingBalance'] as const).map(
              (key) => (
                <div key={key} className="panel min-w-0 p-4">
                  <dt className="text-sm text-muted-foreground">{t(key)}</dt>
                  <dd className="font-semibold break-words tabular-nums">{show(head[key])}</dd>
                </div>
              ),
            )}
          </dl>
          <p className="text-sm text-muted-foreground">
            {t(
              money(head.closingBalance).isZero()
                ? 'settled'
                : money(head.closingBalance).gt(0)
                  ? 'owesUs'
                  : 'weOwe',
            )}
          </p>
          <Rows
            rows={rows}
            opening={head.openingBalance}
            currency={company.baseCurrency}
            onOpen={setOpenId}
          />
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

function Rows(props: {
  rows: StatementRow[];
  opening: string;
  currency: string;
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('Statement');
  const sources = useTranslations('Journal');
  const locale = useLocale();
  const show = (value: string) => formatMoney(value, props.currency, locale);
  const side = (value: string) => (money(value).isZero() ? '' : show(value));
  return (
    <Table label={t('title')}>
      <thead>
        <tr className="border-b">
          <th className={headCell}>{t('date')}</th>
          <th className={headCell}>{t('description')}</th>
          <th className={numberHead}>{t('debit')}</th>
          <th className={numberHead}>{t('credit')}</th>
          <th className={numberHead}>{t('balance')}</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        <tr>
          <td className={cell} />
          <td className={`${cell} text-muted-foreground`} colSpan={3}>
            {t('openingBalance')}
          </td>
          <td className={numberCell}>{show(props.opening)}</td>
        </tr>
        {props.rows.map((row) => (
          <tr key={row.lineId}>
            <td className={`${cell} whitespace-nowrap`}>
              {formatDay(row.transactionDate, locale)}
            </td>
            <td className={`${cell} min-w-48`}>
              <button
                type="button"
                className="row-link"
                onClick={() => props.onOpen(row.journalEntryId)}
              >
                {row.description}
              </button>
              <p className="text-muted-foreground">
                {[sources(row.sourceType), row.documentNo].filter(Boolean).join(' · ')}
                {row.currency !== props.currency &&
                  ` · ${formatMoney(row.amount, row.currency, locale)}`}
              </p>
            </td>
            <td className={numberCell}>{side(row.debit)}</td>
            <td className={numberCell}>{side(row.credit)}</td>
            <td className={`${numberCell} font-medium`}>{show(row.balance)}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
