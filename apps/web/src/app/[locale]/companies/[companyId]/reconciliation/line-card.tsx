'use client';

import {
  type BankLine,
  type Company,
  hasPermission,
  type MatchBankLineInput,
  money,
  type Suggestion,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form-controls';
import { ApiRequestError, write } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';
import { useCounterpartyOptions, useLedgerRefresh } from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { type Category, CategoryFields, EMPTY_CATEGORY, isComplete } from './tax-choice';

type Action =
  | { path: 'match'; body: MatchBankLineInput }
  | { path: 'unmatch'; body: { overrideReason: string | null } }
  | { path: 'ignore'; body: { ignored: boolean } };

/** Bir banka hareketi, önerileri ve yapılabilecek işlemler. */
export function LineCard(props: {
  company: Company;
  line: BankLine;
  onOpenEntry: (id: string) => void;
}) {
  const { company, line } = props;
  const t = useTranslations('Reconciliation');
  const locale = useLocale();
  const id = useId();
  const refresh = useLedgerRefresh(company.id);
  const [dialog, setDialog] = useState<'receipt' | 'payment'>();
  const [reason, setReason] = useState('');
  const act = useMutation({
    mutationFn: ({ path, body }: Action) =>
      write('POST', `/companies/${company.id}/bank-lines/${line.id}/${path}`, body),
    onSuccess: async () => {
      setDialog(undefined);
      await refresh();
    },
  });
  const canManage = hasPermission(company.role, 'reconciliation.manage');
  const incoming = money(line.amount).isPositive();
  const needsReason =
    act.error instanceof ApiRequestError && act.error.code === 'PERIOD_OVERRIDE_REQUIRED';
  const match = (body: MatchBankLineInput) => act.mutate({ path: 'match', body });
  const retry = () => {
    const last = act.variables;
    if (!last || last.path === 'ignore') return;
    act.mutate({ ...last, body: { ...last.body, overrideReason: reason.trim() } } as Action);
  };
  const problem = (
    <>
      <ErrorAlert error={act.error} />
      {needsReason && (
        <div className="flex flex-wrap items-end gap-2">
          <Field id={`${id}-reason`} label={t('reason')} className="w-full sm:w-80">
            <Input
              id={`${id}-reason`}
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button disabled={reason.trim().length < 5 || act.isPending} onClick={retry}>
            {t('retryWithReason')}
          </Button>
        </div>
      )}
    </>
  );
  // Onaylı fişi geri almak ters kayıt yetkisi ister; var olan fişle bağ ise yalnızca çözülür.
  const canUnmatch =
    line.match?.kind === 'ENTRY' ||
    line.match?.entryStatus === 'DRAFT' ||
    hasPermission(company.role, 'journal.reverse');
  return (
    <li className="panel space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <p className="font-medium break-words">{line.description}</p>
          <p className="text-sm text-muted-foreground">
            {formatDay(line.transactionDate, locale)}
            {line.reference && <span className="break-all"> · {line.reference}</span>}
          </p>
        </div>
        <p
          className={cn(
            'text-lg font-semibold tabular-nums',
            incoming ? 'text-income' : 'text-expense',
          )}
        >
          <span className="sr-only">{t(incoming ? 'incoming' : 'outgoing')} </span>
          {formatMoney(line.amount, line.currency, locale)}
        </p>
      </div>
      {line.match && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button size="sm" variant="outline" onClick={() => props.onOpenEntry(entryOf(line))}>
            {t('openEntry')}
          </Button>
          <span className="min-w-0 break-words">{line.match.entryDescription}</span>
          <StatusBadge status={line.match.entryStatus} />
        </div>
      )}
      {line.suggestions.length > 0 && (
        <ul className="divide-y rounded-md border">
          {line.suggestions.map((item) => (
            <li
              key={keyOf(item)}
              className="flex flex-wrap items-center justify-between gap-3 px-3 py-3"
            >
              <SuggestionText line={line} item={item} />
              {canManage && (
                <Button
                  size="sm"
                  disabled={act.isPending}
                  onClick={() => match(bodyOf(line, item))}
                >
                  {t('accept')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {line.status === 'OPEN' && line.suggestions.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('noSuggestion')}</p>
      )}
      {!dialog && problem}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          {line.status === 'OPEN' && (
            <>
              <Button size="sm" variant="outline" onClick={() => setDialog('receipt')}>
                {t(incoming ? 'newIncome' : 'newExpense')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDialog('payment')}>
                {t('toCard')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={act.isPending}
                onClick={() => act.mutate({ path: 'ignore', body: { ignored: true } })}
              >
                {t('ignore')}
              </Button>
            </>
          )}
          {line.status === 'IGNORED' && (
            <Button
              size="sm"
              variant="outline"
              disabled={act.isPending}
              onClick={() => act.mutate({ path: 'ignore', body: { ignored: false } })}
            >
              {t('reopen')}
            </Button>
          )}
          {line.match && canUnmatch && (
            <ConfirmButton
              label={t('unmatch')}
              question={t(
                line.match.kind === 'ENTRY'
                  ? 'unmatchLink'
                  : line.match.entryStatus === 'DRAFT'
                    ? 'unmatchDraft'
                    : 'unmatchPosted',
              )}
              disabled={act.isPending}
              onConfirm={() => act.mutate({ path: 'unmatch', body: { overrideReason: null } })}
            />
          )}
        </div>
      )}
      {dialog === 'receipt' && (
        <Dialog
          title={t(incoming ? 'newIncome' : 'newExpense')}
          onClose={() => setDialog(undefined)}
        >
          <ReceiptForm company={company} line={line} busy={act.isPending} onSave={match} />
          {problem}
        </Dialog>
      )}
      {dialog === 'payment' && (
        <Dialog title={t('toCard')} onClose={() => setDialog(undefined)}>
          <CardForm company={company} busy={act.isPending} onSave={match} />
          {problem}
        </Dialog>
      )}
    </li>
  );
}

const entryOf = (line: BankLine) => line.match?.journalEntryId ?? '';

function keyOf(item: Suggestion): string {
  if (item.kind === 'ENTRY') return item.journalEntryId;
  return item.kind === 'PAYMENT' ? item.documentId : item.ruleId;
}

function bodyOf(line: BankLine, item: Suggestion): MatchBankLineInput {
  if (item.kind === 'ENTRY') return { kind: 'ENTRY', journalEntryId: item.journalEntryId };
  if (item.kind === 'PAYMENT') {
    const { counterpartyId, documentId, amount } = item;
    return {
      kind: 'PAYMENT',
      counterpartyId,
      allocations: [{ documentId, amount }],
      overrideReason: null,
    };
  }
  const { accountId, taxCode, vatExemptionReason } = item;
  return {
    kind: 'RECEIPT',
    accountId,
    taxCode,
    vatExemptionReason,
    description: line.description.slice(0, 300),
    overrideReason: null,
  };
}

function SuggestionText({ line, item }: { line: BankLine; item: Suggestion }) {
  const t = useTranslations('Reconciliation');
  const locale = useLocale();
  const amount = (value: string) => formatMoney(value, line.currency, locale);
  const partial = item.kind === 'PAYMENT' && !money(item.amount).eq(item.openAmount);
  const over = item.kind === 'PAYMENT' && money(line.amount).abs().gt(item.amount);
  return (
    <div className="min-w-0 flex-1 basis-60 space-y-1 text-sm">
      <p className="break-words">
        {item.kind === 'ENTRY'
          ? t('suggestEntry', {
              description: item.description,
              date: formatDay(item.transactionDate, locale),
            })
          : item.kind === 'PAYMENT'
            ? t('suggestPayment', {
                document: item.documentNo ?? t('unnumbered'),
                card: item.counterpartyName,
                amount: amount(item.openAmount),
                date: formatDay(item.dueDate, locale),
              })
            : t('suggestRule', {
                rule: item.ruleName,
                account: `${item.accountCode} ${item.accountName}`,
              })}
      </p>
      {partial && <p>{t('partial', { amount: amount(item.amount) })}</p>}
      {over && <p>{t('over')}</p>}
      <p className="flex flex-wrap gap-1.5">
        <Badge tone={item.score >= 80 ? 'income' : 'neutral'}>
          {t('score', { score: item.score })}
        </Badge>
        {item.reasons.map((reason) => (
          <Badge key={reason}>{t(`reasons.${reason}`)}</Badge>
        ))}
      </p>
    </div>
  );
}

function ReceiptForm(props: {
  company: Company;
  line: BankLine;
  busy: boolean;
  onSave: (body: MatchBankLineInput) => void;
}) {
  const { company, line } = props;
  const t = useTranslations('Reconciliation');
  const id = useId();
  const [category, setCategory] = useState<Category>(EMPTY_CATEGORY);
  const [description, setDescription] = useState(line.description.slice(0, 300));
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave({ kind: 'RECEIPT', ...category, description, overrideReason: null });
      }}
    >
      <Field id={`${id}-description`} label={t('description')}>
        <Input
          id={`${id}-description`}
          value={description}
          maxLength={300}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <CategoryFields
        company={company}
        direction={money(line.amount).isPositive() ? 'OUTGOING' : 'INCOMING'}
        date={line.transactionDate}
        value={category}
        onChange={setCategory}
      />
      <Button
        type="submit"
        disabled={props.busy || !isComplete(category) || description.trim().length < 2}
      >
        {t('saveReceipt')}
      </Button>
    </form>
  );
}

/** Faturası olmayan tahsilat veya ödeme; tutarın tamamı carinin hesabına geçer. */
function CardForm(props: {
  company: Company;
  busy: boolean;
  onSave: (body: MatchBankLineInput) => void;
}) {
  const t = useTranslations('Reconciliation');
  const documents = useTranslations('Documents');
  const id = useId();
  const cards = useCounterpartyOptions(props.company.id);
  const [counterpartyId, setCounterpartyId] = useState('');
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave({ kind: 'PAYMENT', counterpartyId, allocations: [], overrideReason: null });
      }}
    >
      <Field id={`${id}-card`} label={documents('card')} hint={t('toCardHint')}>
        <Select
          id={`${id}-card`}
          aria-describedby={`${id}-card-note`}
          value={counterpartyId}
          onChange={(event) => setCounterpartyId(event.target.value)}
        >
          <option value="">{documents('chooseCard')}</option>
          {cards.data?.map((card) => (
            <option key={card.id} value={card.id}>
              {card.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button type="submit" disabled={props.busy || !counterpartyId}>
        {t('savePayment')}
      </Button>
    </form>
  );
}
