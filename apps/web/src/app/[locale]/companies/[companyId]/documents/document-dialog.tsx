'use client';

import {
  type Company,
  documentSchema,
  type FinancialDocument,
  hasPermission,
  type Matchable,
  money,
} from '@on-muhasebe/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { LoadError, Loading } from '@/components/states';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { read, write } from '@/lib/api';
import {
  decimalInput,
  formatDay,
  formatDecimal,
  formatMoney,
  formatPercent,
  parseDecimal,
} from '@/lib/format';
import { useLedgerRefresh } from '@/lib/ledger';
import { EntryDialog } from '../journal/entry-dialog';

export function DocumentDialog(props: { company: Company; id: string; onClose: () => void }) {
  const { company, id, onClose } = props;
  const t = useTranslations('Documents');
  const [entryId, setEntryId] = useState<string>();
  const document = useQuery({
    queryKey: ['documents', company.id, id],
    queryFn: () => read(`/companies/${company.id}/documents/${id}`, documentSchema),
  });
  if (entryId) {
    // Onay, taslak silme ve ters kayıt fiş penceresinde yapılır.
    return (
      <EntryDialog
        key={entryId}
        company={company}
        id={entryId}
        onOpen={setEntryId}
        onEdit={onClose}
        onClose={onClose}
      />
    );
  }
  const data = document.data;
  const title = data ? [t(data.documentType), data.documentNo].filter(Boolean).join(' ') : '…';
  return (
    <Dialog wide title={title} onClose={onClose}>
      {document.isError ? (
        <LoadError onRetry={() => void document.refetch()} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <Details document={data} />
          <Allocations company={company} document={data} />
          <Button variant="outline" onClick={() => setEntryId(data.journalEntryId)}>
            {t(data.status === 'DRAFT' ? 'reviewEntry' : 'openEntry')}
          </Button>
        </>
      )}
    </Dialog>
  );
}

function Details({ document }: { document: FinancialDocument }) {
  const t = useTranslations('Documents');
  const locale = useLocale();
  const amount = (value: string) => formatMoney(value, document.currency, locale);
  const facts = [
    [t('card'), document.counterpartyName ?? t('noCard')],
    [t('documentDate'), formatDay(document.documentDate, locale)],
    [t('dueDate'), formatDay(document.dueDate, locale)],
    [t('total'), amount(document.payableTotal)],
    [t('open'), amount(document.openAmount)],
  ] as const;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={document.status} />
        <span>{t(document.direction)}</span>
      </div>
      <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium break-words tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Table label={t('lines')}>
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('description')}</th>
            <th className={numberHead}>{t('quantity')}</th>
            <th className={numberHead}>{t('unitPrice')}</th>
            <th className={numberHead}>{t('vat')}</th>
            <th className={numberHead}>{t('totals.net')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {document.lines.map((line) => (
            <tr key={line.lineNo}>
              <td className={`${cell} min-w-44`}>
                {line.description}
                <p className="text-muted-foreground">
                  {line.accountCode} {line.accountName}
                </p>
                {line.vatExemptionReason && (
                  <p className="text-muted-foreground">
                    {t('noVat')}: {line.vatExemptionReason}
                  </p>
                )}
              </td>
              <td className={numberCell}>{formatDecimal(line.quantity, locale)}</td>
              <td className={numberCell}>{amount(line.unitPrice)}</td>
              <td className={numberCell}>
                {line.vatRate === null ? '–' : formatPercent(line.vatRate, locale)}
              </td>
              <td className={numberCell}>{amount(line.netAmount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t">
          {(['vatTotal', 'payableTotal'] as const).map((key) => (
            <tr key={key} className={key === 'payableTotal' ? 'font-semibold' : ''}>
              <td className={cell} colSpan={4}>
                {t(key === 'vatTotal' ? 'totals.vat' : 'totals.total')}
              </td>
              <td className={numberCell}>{amount(document[key])}</td>
            </tr>
          ))}
        </tfoot>
      </Table>
    </div>
  );
}

function Allocations({ company, document }: { company: Company; document: FinancialDocument }) {
  const t = useTranslations('Documents');
  const locale = useLocale();
  const refresh = useLedgerRefresh(company.id);
  const canMatch = hasPermission(company.role, 'journal.draft');
  const path = `/companies/${company.id}/documents/${document.id}/allocations`;
  const remove = useMutation({
    mutationFn: (id: string) => write('DELETE', `${path}/${id}`),
    onSuccess: refresh,
  });
  const matchable = canMatch ? document.matchable : [];
  if (document.allocations.length === 0 && matchable.length === 0) return null;
  return (
    <section className="space-y-3">
      <h3 className="section-title">{t('matches')}</h3>
      {document.allocations.length > 0 && (
        <ul className="panel divide-y text-sm">
          {document.allocations.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-40 flex-1">
                <p className="font-medium break-words">{item.description}</p>
                <p className="text-muted-foreground">
                  {formatDay(item.transactionDate, locale)}
                  {!item.active && ` · ${t('inactiveMatch')}`}
                </p>
              </div>
              <span className={`tabular-nums ${item.active ? '' : 'line-through'}`}>
                {formatMoney(item.amount, document.currency, locale)}
              </span>
              {canMatch && (
                <ConfirmButton
                  label={t('unmatch')}
                  question={t('unmatchConfirm')}
                  disabled={remove.isPending}
                  onConfirm={() => remove.mutate(item.id)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <ErrorAlert error={remove.error} />
      {matchable.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">{t('matchHint')}</p>
          <ul className="panel divide-y text-sm">
            {matchable.map((item) => (
              <li key={item.journalEntryId} className="px-4 py-3">
                <MatchForm document={document} item={item} path={path} onSaved={refresh} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function MatchForm(props: {
  document: FinancialDocument;
  item: Matchable;
  path: string;
  onSaved: () => Promise<unknown>;
}) {
  const { document, item } = props;
  const t = useTranslations('Documents');
  const locale = useLocale();
  const id = useId();
  const smaller = money(item.available).lt(money(document.openAmount));
  const [amount, setAmount] = useState(
    decimalInput(smaller ? item.available : document.openAmount, locale),
  );
  const match = useMutation({
    mutationFn: () =>
      write('POST', props.path, {
        journalEntryId: item.journalEntryId,
        amount: parseDecimal(amount, locale),
      }),
    onSuccess: props.onSaved,
  });
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        match.mutate();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-40 flex-1">
          <p className="font-medium break-words">{item.description}</p>
          <p className="text-muted-foreground tabular-nums">
            {formatDay(item.transactionDate, locale)} ·{' '}
            {t('available', { amount: formatMoney(item.available, document.currency, locale) })}
          </p>
        </div>
        <label htmlFor={id} className="sr-only">
          {t('matchAmount')}
        </label>
        <Input
          id={id}
          className="h-9 w-32 text-right text-sm tabular-nums"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={match.isPending}>
          {t('match')}
        </Button>
      </div>
      <ErrorAlert error={match.error} />
    </form>
  );
}
