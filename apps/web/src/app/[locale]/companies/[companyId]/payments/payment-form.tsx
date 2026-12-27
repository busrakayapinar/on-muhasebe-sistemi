'use client';

import {
  type Company,
  createPaymentSchema,
  documentListSchema,
  type DocumentSummary,
  hasPermission,
  journalEntrySchema,
  money,
  type PaymentDirection,
  positiveAmountSchema,
  sumMoney,
  toMoneyString,
} from '@on-muhasebe/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useId, useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Field, Input, Select } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { ApiRequestError, read, write } from '@/lib/api';
import { decimalInput, formatDay, formatMoney, parseDecimal, today } from '@/lib/format';
import { useCounterpartyOptions, useLedgerRefresh, useTreasuryAccounts } from '@/lib/ledger';

export function PaymentForm(props: {
  company: Company;
  direction: PaymentDirection;
  cardId: string;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const { company, direction } = props;
  const t = useTranslations('Payments');
  const common = useTranslations('Common');
  const fields = useTranslations('Fields');
  const locale = useLocale();
  const id = useId();
  const refresh = useLedgerRefresh(company.id);
  const cards = useCounterpartyOptions(company.id);
  const treasury = useTreasuryAccounts(company.id);
  const [form, setForm] = useState({
    counterpartyId: props.cardId,
    treasuryAccountId: '',
    amount: '',
    transactionDate: today(),
    description: '',
    overrideReason: '',
  });
  /** Belge kimliğine göre yazılan mahsup tutarı. */
  const [matched, setMatched] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const accounts = treasury.data?.filter(({ isActive }) => isActive) ?? [];
  const account = accounts.find((item) => item.id === form.treasuryAccountId);
  const open = useQuery({
    queryKey: ['documents', company.id, 'open', form.counterpartyId, direction],
    queryFn: async () =>
      (
        await read(
          `/companies/${company.id}/documents?${new URLSearchParams({
            state: 'OPEN',
            direction: direction === 'COLLECTION' ? 'OUTGOING' : 'INCOMING',
            counterpartyId: form.counterpartyId,
            // Şema en fazla 100 eşleştirme kabul eder.
            limit: '100',
          }).toString()}`,
          documentListSchema,
        )
      ).data,
    enabled: form.counterpartyId !== '',
  });
  const currency = account?.currency ?? company.baseCurrency;
  const documents = (open.data ?? [])
    .filter((item) => item.currency === currency)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const save = useMutation({
    mutationFn: (body: object) =>
      write('POST', `/companies/${company.id}/payments`, body, journalEntrySchema),
    onSuccess: async (entry) => {
      await refresh();
      props.onSaved(entry.id);
    },
    onError: (error) => {
      if (error instanceof ApiRequestError) setInvalid(new Set(error.fields));
    },
  });

  if (cards.isError || treasury.isError) {
    return <LoadError onRetry={() => void Promise.all([cards.refetch(), treasury.refetch()])} />;
  }
  if (!cards.data || !treasury.data) return <Loading />;

  const typed = parseDecimal(form.amount, locale);
  const amount = positiveAmountSchema.safeParse(typed).success ? money(typed) : null;
  const allocations = documents.flatMap((item) => {
    const text = matched[item.id]?.trim();
    return text ? [{ documentId: item.id, amount: parseDecimal(text, locale) }] : [];
  });
  const valid = allocations.every((item) => positiveAmountSchema.safeParse(item.amount).success);
  const total = valid ? sumMoney(allocations.map((item) => item.amount)) : null;
  const rest = amount && total ? amount.minus(total) : null;
  const show = (value: string) => formatMoney(value, currency, locale);

  /** Tutarı vadesi en eski faturadan başlayarak dağıtır. */
  const distribute = () => {
    let left = amount ?? money('0');
    const next: Record<string, string> = {};
    for (const item of documents) {
      const part = left.lt(item.openAmount) ? left : money(item.openAmount);
      if (part.gt(0)) next[item.id] = decimalInput(toMoneyString(part), locale);
      left = left.minus(part);
    }
    setMatched(next);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = createPaymentSchema.safeParse({
      ...form,
      direction,
      amount: typed,
      description: form.description.trim() || null,
      overrideReason: form.overrideReason.trim() || null,
      allocations,
    });
    if (!parsed.success) {
      setInvalid(new Set(parsed.error.issues.map(({ path }) => String(path[0]))));
      return;
    }
    setInvalid(new Set());
    save.mutate(parsed.data);
  };
  const bind = (name: keyof typeof form) => ({
    id: `${id}-${name}`,
    value: form[name],
    'aria-invalid': invalid.has(name),
    'aria-describedby': invalid.has(name) ? `${id}-${name}-note` : undefined,
    onChange: (event: { target: { value: string } }) => {
      setForm((current) => ({ ...current, [name]: event.target.value }));
      setInvalid((current) => new Set([...current].filter((item) => item !== name)));
      if (name === 'counterpartyId' || name === 'treasuryAccountId') setMatched({});
    },
  });
  const error = (name: string, message: Parameters<typeof t>[0]) =>
    invalid.has(name) ? t(message) : undefined;

  return (
    <section className="space-y-6">
      <PageHeader title={t(direction)} />
      {accounts.length === 0 && <Alert tone="warning">{t('noTreasury')}</Alert>}
      <form noValidate className="space-y-6" onSubmit={submit}>
        <div className="panel grid gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
          <Field
            id={`${id}-counterpartyId`}
            label={t('card')}
            className="sm:col-span-2"
            error={error('counterpartyId', 'cardError')}
          >
            <Select {...bind('counterpartyId')}>
              <option value="">{t('chooseCard')}</option>
              {cards.data.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id={`${id}-treasuryAccountId`}
            label={t(direction === 'COLLECTION' ? 'to' : 'from')}
            error={error('treasuryAccountId', 'treasuryError')}
          >
            <Select {...bind('treasuryAccountId')}>
              <option value="">{t('chooseTreasury')}</option>
              {accounts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.currency})
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id={`${id}-amount`}
            label={`${t('amount')} (${currency})`}
            error={error('amount', 'amountError')}
          >
            <Input
              {...bind('amount')}
              className="text-right tabular-nums"
              inputMode="decimal"
              autoComplete="off"
            />
          </Field>
          <Field
            id={`${id}-transactionDate`}
            label={t('date')}
            error={error('transactionDate', 'dateError')}
          >
            <Input {...bind('transactionDate')} type="date" />
          </Field>
          <Field
            id={`${id}-description`}
            label={t('descriptionOptional')}
            className="sm:col-span-2 lg:col-span-3"
          >
            <Input {...bind('description')} maxLength={300} autoComplete="off" />
          </Field>
        </div>

        {form.counterpartyId && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-title">{t('openDocuments')}</h2>
              {documents.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!amount}
                  onClick={distribute}
                >
                  {t('distribute')}
                </Button>
              )}
            </div>
            {open.isError ? (
              <LoadError onRetry={() => void open.refetch()} />
            ) : !open.data ? (
              <Loading />
            ) : documents.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('noOpen', { currency })}</p>
            ) : (
              <OpenTable
                documents={documents}
                matched={matched}
                onChange={(documentId, value) => setMatched({ ...matched, [documentId]: value })}
              />
            )}
            {rest && (
              <p
                role="status"
                className={`text-sm tabular-nums ${rest.isNegative() ? 'text-destructive' : ''}`}
              >
                {rest.isNegative()
                  ? t('tooMuch', { amount: show(toMoneyString(rest.abs())) })
                  : t(rest.isZero() ? 'allMatched' : 'unmatched', {
                      amount: show(toMoneyString(rest)),
                    })}
              </p>
            )}
          </section>
        )}
        {hasPermission(company.role, 'period.override') && (
          <Field
            id={`${id}-overrideReason`}
            label={fields('overrideReason')}
            hint={fields('overrideReasonHint')}
            className="max-w-xl"
          >
            <Input {...bind('overrideReason')} maxLength={300} autoComplete="off" />
          </Field>
        )}
        {!hasPermission(company.role, 'journal.post') && (
          <Alert tone="info">{t('draftNote')}</Alert>
        )}
        {invalid.size > 0 && !save.error && <Alert tone="error">{t('formError')}</Alert>}
        <ErrorAlert error={save.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            {common('save')}
          </Button>
          <Button type="button" variant="ghost" onClick={props.onCancel}>
            {common('cancel')}
          </Button>
        </div>
      </form>
    </section>
  );
}

function OpenTable(props: {
  documents: DocumentSummary[];
  matched: Record<string, string>;
  onChange: (id: string, value: string) => void;
}) {
  const t = useTranslations('Payments');
  const documents = useTranslations('Documents');
  const locale = useLocale();
  return (
    <Table label={t('openDocuments')}>
      <thead>
        <tr className="border-b">
          <th className={headCell}>{t('document')}</th>
          <th className={headCell}>{t('dueDate')}</th>
          <th className={numberHead}>{t('open')}</th>
          <th className={numberHead}>{t('match')}</th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {props.documents.map((item) => {
          const name = item.documentNo ?? documents(item.documentType);
          return (
            <tr key={item.id}>
              <td className={`${cell} font-medium`}>{name}</td>
              <td className={`${cell} whitespace-nowrap`}>
                {formatDay(item.dueDate, locale)}
                {item.dueDate < today() && (
                  <p className="text-destructive">{documents('overdue')}</p>
                )}
              </td>
              <td className={numberCell}>{formatMoney(item.openAmount, item.currency, locale)}</td>
              <td className="px-4 py-2 text-right">
                <Input
                  aria-label={t('matchFor', { name })}
                  className="ml-auto h-9 w-32 text-right text-sm tabular-nums"
                  inputMode="decimal"
                  autoComplete="off"
                  value={props.matched[item.id] ?? ''}
                  onChange={(event) => props.onChange(item.id, event.target.value)}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
