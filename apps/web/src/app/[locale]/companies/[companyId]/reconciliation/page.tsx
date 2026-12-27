'use client';

import {
  BANK_LINE_STATUSES,
  type BankLine,
  bankLineListSchema,
  type BankStatement,
  bankStatementListSchema,
  type Company,
  hasPermission,
} from '@on-muhasebe/shared';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { read, write } from '@/lib/api';
import { formatDay } from '@/lib/format';
import { useLedgerRefresh, useTreasuryAccounts } from '@/lib/ledger';
import { EntryDialog } from '../journal/entry-dialog';
import { LineCard } from './line-card';

export default function ReconciliationPage() {
  return <CompanyScreen>{(company) => <Reconciliation company={company} />}</CompanyScreen>;
}

type Status = BankLine['status'];

function Reconciliation({ company }: { company: Company }) {
  const t = useTranslations('Reconciliation');
  const [status, setStatus] = useState<Status>('OPEN');
  const [account, setAccount] = useState('');
  const [entryId, setEntryId] = useState<string>();
  const canManage = hasPermission(company.role, 'reconciliation.manage');
  const banks = useTreasuryAccounts(company.id).data?.filter(({ type }) => type === 'BANK') ?? [];
  const statements = useQuery({
    queryKey: ['bank-statements', company.id],
    queryFn: async () =>
      (await read(`/companies/${company.id}/bank-statements`, bankStatementListSchema)).data,
  });
  const list = useInfiniteQuery({
    queryKey: ['bank-lines', company.id, status, account],
    initialPageParam: '',
    queryFn: ({ pageParam }) =>
      read(
        `/companies/${company.id}/bank-lines?${new URLSearchParams({
          status,
          ...(account ? { treasuryAccountId: account } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        }).toString()}`,
        bankLineListSchema,
      ),
    getNextPageParam: ({ page }) => page.nextCursor,
  });
  const rows = list.data?.pages.flatMap(({ data }) => data) ?? [];
  const upload = canManage && (
    <Button asChild>
      <Link href={`/companies/${company.id}/reconciliation/import`}>
        <FileUp aria-hidden />
        {t('upload')}
      </Link>
    </Button>
  );
  const none = statements.data?.length === 0;
  return (
    <section className="space-y-5">
      <PageHeader title={t('title')} description={t('intro')} actions={!none && upload} />
      {list.isError || statements.isError ? (
        <LoadError
          onRetry={() => {
            void list.refetch();
            void statements.refetch();
          }}
        />
      ) : !statements.data ? (
        <Loading />
      ) : none ? (
        <EmptyState text={t('empty')} action={upload} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label={t('status')}
              className="w-52"
              value={status}
              onChange={(event) => setStatus(event.target.value as Status)}
            >
              {BANK_LINE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`statuses.${value}`)}
                </option>
              ))}
            </Select>
            {banks.length > 1 && (
              <Select
                aria-label={t('account')}
                className="w-56"
                value={account}
                onChange={(event) => setAccount(event.target.value)}
              >
                <option value="">{t('allAccounts')}</option>
                {banks.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </div>
          {!list.data ? (
            <Loading />
          ) : rows.length === 0 ? (
            <EmptyState text={t(status === 'OPEN' ? 'allDone' : 'noResults')} />
          ) : (
            <ul className="space-y-3">
              {rows.map((line) => (
                <LineCard key={line.id} company={company} line={line} onOpenEntry={setEntryId} />
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <Button
              variant="outline"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {t('more')}
            </Button>
          )}
          <Statements company={company} rows={statements.data} canManage={canManage} />
        </>
      )}
      {entryId && (
        <EntryDialog
          key={entryId}
          company={company}
          id={entryId}
          onOpen={setEntryId}
          onEdit={() => setEntryId(undefined)}
          onClose={() => setEntryId(undefined)}
        />
      )}
    </section>
  );
}

function Statements(props: { company: Company; rows: BankStatement[]; canManage: boolean }) {
  const { company, rows, canManage } = props;
  const t = useTranslations('Reconciliation');
  const locale = useLocale();
  const refresh = useLedgerRefresh(company.id);
  const remove = useMutation({
    mutationFn: (id: string) => write('DELETE', `/companies/${company.id}/bank-statements/${id}`),
    onSuccess: refresh,
  });
  return (
    <section className="space-y-3 pt-4">
      <h2 className="section-title">{t('statements')}</h2>
      <ErrorAlert error={remove.error} />
      <Table label={t('statements')}>
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('file')}</th>
            <th className={headCell}>{t('account')}</th>
            <th className={headCell}>{t('period')}</th>
            <th className={numberHead}>{t('lineCount')}</th>
            <th className={numberHead}>{t('openCount')}</th>
            {canManage && <th className={headCell}>{t('action')}</th>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row) => (
            <tr key={row.id}>
              <td className={`${cell} min-w-40 break-all`}>{row.fileName}</td>
              <td className={cell}>{row.treasuryName}</td>
              <td className={`${cell} whitespace-nowrap`}>
                {formatDay(row.dateFrom, locale)} – {formatDay(row.dateTo, locale)}
              </td>
              <td className={numberCell}>{row.lineCount}</td>
              <td className={numberCell}>{row.openCount}</td>
              {canManage && (
                <td className={cell}>
                  <ConfirmButton
                    label={t('deleteStatement')}
                    question={t('deleteConfirm')}
                    disabled={remove.isPending}
                    onConfirm={() => remove.mutate(row.id)}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
