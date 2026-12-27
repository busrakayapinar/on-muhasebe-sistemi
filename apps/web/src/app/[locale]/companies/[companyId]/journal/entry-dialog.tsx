'use client';

import {
  type Company,
  hasPermission,
  type JournalEntry,
  journalEntrySchema,
  money,
  reverseJournalEntrySchema,
} from '@on-muhasebe/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-controls';
import { ApiRequestError, read, write } from '@/lib/api';
import { formatDay, formatDecimal, formatMoney, today } from '@/lib/format';
import { overrideField, useLedgerRefresh } from '@/lib/ledger';

interface Props {
  company: Company;
  id: string;
  onOpen: (id: string) => void;
  onEdit: (entry: JournalEntry) => void;
  onClose: () => void;
}

export function EntryDialog(props: Props) {
  const { company, id } = props;
  const t = useTranslations('Journal');
  const entry = useQuery({
    queryKey: ['journal', company.id, id],
    queryFn: () => read(`/companies/${company.id}/journal-entries/${id}`, journalEntrySchema),
  });
  const number = entry.data?.entryNo ? `${entry.data.fiscalYear}/${entry.data.entryNo}` : null;
  return (
    <Dialog
      wide
      title={number ? t('entryTitle', { number }) : t('draftTitle')}
      onClose={props.onClose}
    >
      {entry.isError ? (
        <LoadError onRetry={() => void entry.refetch()} />
      ) : !entry.data ? (
        <Loading />
      ) : (
        <>
          <Lines entry={entry.data} currency={company.baseCurrency} />
          {entry.data.status === 'DRAFT' ? (
            <DraftActions {...props} entry={entry.data} />
          ) : (
            <PostedActions {...props} entry={entry.data} />
          )}
        </>
      )}
    </Dialog>
  );
}

function Lines({ entry, currency }: { entry: JournalEntry; currency: string }) {
  const t = useTranslations('Journal');
  const locale = useLocale();
  const cell = 'px-3 py-2 align-top';
  const number = `${cell} text-right whitespace-nowrap tabular-nums`;
  const amount = (value: string) =>
    money(value).isZero() ? '' : formatMoney(value, currency, locale);
  return (
    <div className="space-y-3">
      <p>
        {formatDay(entry.transactionDate, locale)} · {t(entry.status)} · {entry.description}
      </p>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className={`${cell} font-medium`}>{t('account')}</th>
              <th className={`${number} font-medium`}>{t('debit')}</th>
              <th className={`${number} font-medium`}>{t('credit')}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entry.lines.map((line) => (
              <tr key={line.id}>
                <td className={cell}>
                  <span className="tabular-nums">{line.accountCode}</span> {line.accountName}
                  {line.counterpartyName && (
                    <p className="text-muted-foreground">{line.counterpartyName}</p>
                  )}
                  {line.description && <p className="text-muted-foreground">{line.description}</p>}
                  {line.rateSource !== 'BASE' && (
                    <p className="text-muted-foreground tabular-nums">
                      {formatMoney(
                        money(line.debit).isZero() ? line.credit : line.debit,
                        line.currency,
                        locale,
                      )}{' '}
                      × {formatDecimal(line.exchangeRate, locale, 4)} (
                      {formatDay(line.rateDate, locale)})
                    </p>
                  )}
                </td>
                <td className={number}>{amount(line.baseDebit)}</td>
                <td className={number}>{amount(line.baseCredit)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t font-medium">
              <td className={cell}>{t('total')}</td>
              <td className={number}>{amount(entry.total)}</td>
              <td className={number}>{amount(entry.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function DraftActions({ company, entry, onEdit, onClose }: Props & { entry: JournalEntry }) {
  const t = useTranslations('Journal');
  const fields = useTranslations('Fields');
  const refresh = useLedgerRefresh(company.id);
  const [overrideReason, setOverrideReason] = useState('');
  const path = `/companies/${company.id}/journal-entries/${entry.id}`;
  const post = useMutation({
    mutationFn: () =>
      write('POST', `${path}/post`, {
        version: entry.version,
        overrideReason: overrideReason.trim() || null,
      }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => write('DELETE', path),
    onSuccess: async () => {
      onClose();
      await refresh();
    },
  });
  const busy = post.isPending || remove.isPending;
  const needsReason =
    overrideReason !== '' ||
    (post.error instanceof ApiRequestError && post.error.code === 'PERIOD_OVERRIDE_REQUIRED');
  return (
    <div className="space-y-3">
      {needsReason && (
        <label className="block space-y-1.5 text-sm font-medium">
          <span>{fields('overrideReason')}</span>
          <Input
            value={overrideReason}
            maxLength={300}
            onChange={(event) => setOverrideReason(event.target.value)}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {hasPermission(company.role, 'journal.post') && (
          <ConfirmButton
            label={t('post')}
            question={t('postConfirm')}
            disabled={busy}
            onConfirm={() => post.mutate()}
          />
        )}
        {hasPermission(company.role, 'journal.draft') && (
          <>
            {entry.sourceType === 'MANUAL' && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onEdit(entry)}>
                {t('edit')}
              </Button>
            )}
            <ConfirmButton
              label={t('delete')}
              question={t('deleteConfirm')}
              disabled={busy}
              onConfirm={() => remove.mutate()}
            />
          </>
        )}
      </div>
      <ErrorAlert error={post.error ?? remove.error} />
    </div>
  );
}

function PostedActions({ company, entry, onOpen }: Props & { entry: JournalEntry }) {
  const t = useTranslations('Journal');
  const refresh = useLedgerRefresh(company.id);
  const [reversing, setReversing] = useState(false);
  const related = entry.reversedById ?? entry.reversalOfId;
  if (related) {
    return (
      <Button size="sm" variant="outline" onClick={() => onOpen(related)}>
        {entry.reversedById ? t('openReversal') : t('openOriginal')}
      </Button>
    );
  }
  if (!hasPermission(company.role, 'journal.reverse')) return null;
  if (!reversing) {
    return (
      <Button size="sm" variant="outline" onClick={() => setReversing(true)}>
        {t('reverse')}
      </Button>
    );
  }
  return (
    <div className="space-y-4 border-t pt-4">
      <p className="text-sm text-muted-foreground">{t('reverseNote')}</p>
      <SchemaForm
        schema={reverseJournalEntrySchema}
        defaultValues={{
          transactionDate: today() > entry.transactionDate ? today() : entry.transactionDate,
          description: t('reverseDescription', { description: entry.description }).slice(0, 300),
          overrideReason: null,
        }}
        fields={[
          { name: 'transactionDate', type: 'date' },
          { name: 'description' },
          ...(overrideField(company) as never[]),
        ]}
        submitLabel={t('reverse')}
        onSubmit={async (values) => {
          const reversal = await write(
            'POST',
            `/companies/${company.id}/journal-entries/${entry.id}/reverse`,
            values,
            journalEntrySchema,
          );
          await refresh();
          onOpen(reversal.id);
        }}
      />
    </div>
  );
}
