'use client';

import {
  type Company,
  documentFileListSchema,
  type DocumentFileQuery,
  type DocumentFileSummary,
  hasPermission,
  moneyStringSchema,
} from '@on-muhasebe/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { read } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';
import { FileStatusBadge } from './file-status';
import { UploadPanel } from './upload-panel';

type State = DocumentFileQuery['state'];
const STATES: State[] = ['PENDING', 'APPROVED', 'DISCARDED'];

export default function DocumentFilesPage() {
  return <CompanyScreen>{(company) => <DocumentFiles company={company} />}</CompanyScreen>;
}

function DocumentFiles({ company }: { company: Company }) {
  const t = useTranslations('DocumentFiles');
  const [state, setState] = useState<State>('PENDING');
  const list = useInfiniteQuery({
    queryKey: ['document-files', company.id, 'list', state],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      read(
        `/companies/${company.id}/document-files?${new URLSearchParams({
          state,
          ...(pageParam ? { cursor: pageParam } : {}),
        }).toString()}`,
        documentFileListSchema,
      ),
    getNextPageParam: ({ page }) => page.nextCursor,
    // Okunan belge varken liste kendini yeniler.
    refetchInterval: ({ state: query }) =>
      query.data?.pages.some(({ data }) => data.some(({ status }) => status === 'QUEUED'))
        ? 3000
        : false,
  });
  const rows = list.data?.pages.flatMap(({ data }) => data) ?? [];
  return (
    <section className="space-y-5">
      <PageHeader title={t('title')} description={t('intro')} />
      {hasPermission(company.role, 'document.upload') && <UploadPanel company={company} />}
      <Select
        aria-label={t('state')}
        className="w-56"
        value={state}
        onChange={(event) => setState(event.target.value as State)}
      >
        {STATES.map((value) => (
          <option key={value} value={value}>
            {t(`states.${value}`)}
          </option>
        ))}
      </Select>
      {list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <EmptyState text={t(state === 'PENDING' ? 'empty' : 'noResults')} />
      ) : (
        <>
          <FileTable company={company} rows={rows} />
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
    </section>
  );
}

function FileTable({ company, rows }: { company: Company; rows: DocumentFileSummary[] }) {
  const t = useTranslations('DocumentFiles');
  const locale = useLocale();
  return (
    <Table label={t('title')}>
      <thead>
        <tr className="border-b">
          <th className={headCell}>{t('file')}</th>
          <th className={headCell}>{t('supplier')}</th>
          <th className={headCell}>{t('documentDate')}</th>
          <th className={headCell}>{t('state')}</th>
          <th className={numberHead}>{t('total')}</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {rows.map((row) => (
          <tr key={row.id}>
            <td className={`${cell} min-w-40`}>
              <Link className="row-link" href={`/companies/${company.id}/document-files/${row.id}`}>
                {row.documentNo || row.fileName}
              </Link>
              {row.documentNo && <p className="break-all text-muted-foreground">{row.fileName}</p>}
            </td>
            <td className={`${cell} min-w-36 break-words`}>{row.supplierName || '–'}</td>
            <td className={`${cell} whitespace-nowrap`}>
              {row.documentDate ? formatDay(row.documentDate, locale) : '–'}
            </td>
            <td className={cell}>
              <FileStatusBadge status={row.status} />
            </td>
            <td className={numberCell}>
              {/* İnceleme yarım kaldıysa tutar henüz sayı olmayabilir. */}
              {moneyStringSchema.safeParse(row.payableTotal).success
                ? formatMoney(row.payableTotal, row.currency, locale)
                : row.payableTotal || '–'}
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
