'use client';

import {
  type Account,
  type Company,
  type Counterparty,
  counterpartyUse,
  CURRENCIES,
  type JournalEntry,
  journalEntrySchema,
  journalLineInputSchema,
  MAX_ENTRY_LINES,
  money,
  positiveAmountSchema,
  sumMoney,
  toMoneyString,
  type TreasuryAccount,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useMemo, useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Input, Select } from '@/components/ui/form-controls';
import { write } from '@/lib/api';
import { decimalInput, formatMoney, parseDecimal, today } from '@/lib/format';
import {
  useAccounts,
  useCounterpartyOptions,
  useLedgerRefresh,
  useTreasuryAccounts,
} from '@/lib/ledger';

interface Props {
  company: Company;
  /** Yoksa yeni fiş. */
  entry: JournalEntry | undefined;
  onCancel: () => void;
  onSaved: (id: string) => void;
}
interface Row {
  key: number;
  accountId: string;
  counterpartyId: string;
  debit: string;
  credit: string;
  currency: string;
  exchangeRate: string;
}

export function EntryForm(props: Props) {
  const accounts = useAccounts(props.company.id);
  const cards = useCounterpartyOptions(props.company.id);
  const treasury = useTreasuryAccounts(props.company.id);
  const queries = [accounts, cards, treasury];
  if (queries.some(({ isError }) => isError)) {
    return <LoadError onRetry={() => queries.forEach((query) => void query.refetch())} />;
  }
  if (!accounts.data || !cards.data || !treasury.data) return <Loading />;
  return <Editor {...props} accounts={accounts.data} cards={cards.data} treasury={treasury.data} />;
}

/** Sunucunun da kabul edeceği hesaplar: açık, alt hesabı olmayan, kasa/banka ana hesabı olmayan. */
function postable(accounts: Account[]): Account[] {
  const groups = new Set(accounts.map(({ parentId }) => parentId));
  return accounts.filter(
    ({ id, code, isActive }) =>
      isActive && !groups.has(id) && !['100', '102', '108'].includes(code),
  );
}

function Editor(
  props: Props & { accounts: Account[]; cards: Counterparty[]; treasury: TreasuryAccount[] },
) {
  const { company, entry } = props;
  const t = useTranslations('Journal');
  const fields = useTranslations('Fields');
  const common = useTranslations('Common');
  const locale = useLocale();
  const refresh = useLedgerRefresh(company.id);
  const options = useMemo(() => postable(props.accounts), [props.accounts]);
  const codes = useMemo(
    () => new Map(props.accounts.map(({ id, code }) => [id, code])),
    [props.accounts],
  );
  const blank = (key: number): Row => ({
    key,
    accountId: '',
    counterpartyId: '',
    debit: '',
    credit: '',
    currency: company.baseCurrency,
    exchangeRate: '',
  });
  const amountText = (value: string) => (money(value).isZero() ? '' : decimalInput(value, locale));
  const [date, setDate] = useState(entry?.transactionDate ?? today());
  const [description, setDescription] = useState(entry?.description ?? '');
  const [rows, setRows] = useState<Row[]>(
    () =>
      entry?.lines.map((line) => ({
        key: line.lineNo,
        accountId: line.accountId,
        counterpartyId: line.counterpartyId ?? '',
        debit: amountText(line.debit),
        credit: amountText(line.credit),
        currency: line.currency,
        exchangeRate: line.rateSource === 'MANUAL' ? decimalInput(line.exchangeRate, locale) : '',
      })) ?? [blank(1), blank(2)],
  );
  const [invalid, setInvalid] = useState(false);
  const update = (key: number, change: Partial<Row>) => {
    setInvalid(false);
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };
  const cardRule = (row: Row) => counterpartyUse(codes.get(row.accountId) ?? '');
  const chooseAccount = (row: Row, accountId: string) => {
    const account = props.treasury.find((item) => item.accountId === accountId);
    update(row.key, {
      accountId,
      counterpartyId:
        counterpartyUse(codes.get(accountId) ?? '') === 'forbidden' ? '' : row.counterpartyId,
      // Kasa/banka satırı yalnızca hesabın kendi para biriminde olabilir.
      ...(account ? { currency: account.currency, exchangeRate: '' } : {}),
    });
  };

  const save = useMutation({
    mutationFn: (body: object) => {
      const base = `/companies/${company.id}/journal-entries`;
      return entry
        ? write('PATCH', `${base}/${entry.id}`, body, journalEntrySchema)
        : write('POST', base, body, journalEntrySchema);
    },
    onSuccess: async ({ id }) => {
      await refresh();
      props.onSaved(id);
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const lines = rows.map((row) => {
      const isDebit = row.debit.trim() !== '';
      return {
        accountId: row.accountId,
        counterpartyId: row.counterpartyId || null,
        side: isDebit ? 'DEBIT' : 'CREDIT',
        amount: parseDecimal(isDebit ? row.debit : row.credit, locale),
        currency: row.currency,
        exchangeRate: row.exchangeRate.trim()
          ? parseDecimal(row.exchangeRate, locale, { grouping: false })
          : null,
      };
    });
    const valid = rows.every(
      (row, index) =>
        (row.debit.trim() === '') !== (row.credit.trim() === '') &&
        (cardRule(row) !== 'required' || row.counterpartyId !== '') &&
        journalLineInputSchema.safeParse(lines[index]).success,
    );
    setInvalid(!valid);
    if (!valid) return;
    save.mutate({
      transactionDate: date,
      documentDate: entry?.documentDate ?? null,
      dueDate: entry?.dueDate ?? null,
      description,
      lines,
      ...(entry ? { version: entry.version } : {}),
    });
  };

  const control = 'h-10 text-sm';
  return (
    <section className="space-y-4">
      <h1 className="text-lg font-semibold">{entry ? t('editTitle') : t('add')}</h1>
      <form className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
          <label className="space-y-1.5 text-sm font-medium">
            <span className="block">{fields('transactionDate')}</span>
            <Input
              type="date"
              required
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span className="block">{fields('description')}</span>
            <Input
              required
              minLength={2}
              maxLength={300}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </div>
        <ol className="space-y-3">
          {rows.map((row, index) => {
            const isTreasury = props.treasury.some(({ accountId }) => accountId === row.accountId);
            return (
              <li key={row.key} className="rounded-lg border bg-card p-3">
                <fieldset className="grid grid-cols-2 items-end gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_7rem_7rem_5.5rem_6rem_auto]">
                  <legend className="sr-only">{t('line', { number: index + 1 })}</legend>
                  <label className="col-span-2 space-y-1 text-sm md:col-span-1">
                    <span className="block text-muted-foreground">{t('account')}</span>
                    <Select
                      required
                      className={control}
                      value={row.accountId}
                      onChange={(event) => chooseAccount(row, event.target.value)}
                    >
                      <option value="">{t('chooseAccount')}</option>
                      {options.map(({ id, code, name }) => (
                        <option key={id} value={id}>
                          {code} {name}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className="col-span-2 space-y-1 text-sm md:col-span-1">
                    <span className="block text-muted-foreground">{t('card')}</span>
                    <Select
                      className={control}
                      required={cardRule(row) === 'required'}
                      disabled={cardRule(row) === 'forbidden'}
                      value={row.counterpartyId}
                      onChange={(event) => update(row.key, { counterpartyId: event.target.value })}
                    >
                      <option value="">{t('noCard')}</option>
                      {props.cards.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </Select>
                  </label>
                  {(['debit', 'credit'] as const).map((side) => (
                    <label key={side} className="space-y-1 text-sm">
                      <span className="block text-muted-foreground">{t(side)}</span>
                      <Input
                        className={`${control} text-right tabular-nums`}
                        inputMode="decimal"
                        autoComplete="off"
                        value={row[side]}
                        onChange={(event) =>
                          update(row.key, {
                            [side]: event.target.value,
                            // Bir satırda yalnızca bir taraf dolu olabilir.
                            ...(event.target.value
                              ? { [side === 'debit' ? 'credit' : 'debit']: '' }
                              : {}),
                          })
                        }
                      />
                    </label>
                  ))}
                  <label className="space-y-1 text-sm">
                    <span className="block text-muted-foreground">{t('currency')}</span>
                    <Select
                      className={control}
                      disabled={isTreasury}
                      value={row.currency}
                      onChange={(event) =>
                        update(row.key, { currency: event.target.value, exchangeRate: '' })
                      }
                    >
                      {CURRENCIES.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </Select>
                  </label>
                  <label className="space-y-1 text-sm">
                    <span className="block text-muted-foreground">{t('rate')}</span>
                    <Input
                      className={`${control} text-right tabular-nums`}
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={row.currency === company.baseCurrency}
                      value={row.exchangeRate}
                      onChange={(event) => update(row.key, { exchangeRate: event.target.value })}
                    />
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    type="button"
                    className="justify-self-start"
                    aria-label={`${t('removeLine')} ${index + 1}`}
                    disabled={rows.length <= 2}
                    onClick={() => setRows(rows.filter(({ key }) => key !== row.key))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </fieldset>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            size="sm"
            variant="outline"
            type="button"
            disabled={rows.length >= MAX_ENTRY_LINES}
            onClick={() => setRows([...rows, blank(Math.max(...rows.map(({ key }) => key)) + 1)])}
          >
            <Plus aria-hidden />
            {t('addLine')}
          </Button>
          <Balance rows={rows} />
        </div>
        <p className="text-sm text-muted-foreground">
          {t('draftNote')}
          {rows.some(({ currency }) => currency !== company.baseCurrency) && ` ${t('rateHint')}`}
        </p>
        {invalid && <Alert tone="error">{t('lineError')}</Alert>}
        <ErrorAlert error={save.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending}>
            {t('saveDraft')}
          </Button>
          <Button type="button" variant="ghost" onClick={props.onCancel}>
            {common('cancel')}
          </Button>
        </div>
      </form>
    </section>
  );
}

/** Yazarken anlık fark; kesin denetimi sunucu ve veritabanı yapar. */
function Balance({ rows }: { rows: Row[] }) {
  const t = useTranslations('Journal');
  const locale = useLocale();
  const currency = rows[0]?.currency ?? 'TRY';
  if (rows.some((row) => row.currency !== currency)) {
    return <p className="text-sm">{t('mixed')}</p>;
  }
  const total = (side: 'debit' | 'credit') =>
    sumMoney(
      rows
        .map((row) => parseDecimal(row[side], locale))
        .filter((value) => positiveAmountSchema.safeParse(value).success),
    );
  const debit = total('debit');
  const difference = debit.minus(total('credit'));
  const show = (value: typeof debit) => formatMoney(toMoneyString(value), currency, locale);
  return (
    <p
      role="status"
      className={`text-sm font-medium tabular-nums ${difference.isZero() ? '' : 'text-destructive'}`}
    >
      {difference.isZero()
        ? t('balanced', { amount: show(debit) })
        : t('difference', { amount: show(difference) })}
    </p>
  );
}
