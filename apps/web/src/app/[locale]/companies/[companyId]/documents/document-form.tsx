'use client';

import {
  type Account,
  calculateDocument,
  type Company,
  type Counterparty,
  createDocumentSchema,
  CURRENCIES,
  type DocumentDirection,
  documentSchema,
  ENTERABLE_DOCUMENT_TYPES,
  type EnterableDocumentType,
  factorSchema,
  hasPermission,
  isDocumentAccount,
  MAX_DOCUMENT_LINES,
  type TaxRate,
  toMoneyString,
  type TreasuryAccount,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useId, useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Field, Input, Select } from '@/components/ui/form-controls';
import { ApiRequestError, write } from '@/lib/api';
import { formatMoney, formatPercent, parseDecimal, today } from '@/lib/format';
import {
  useAccounts,
  useCounterpartyOptions,
  useLedgerRefresh,
  useTaxRatesOn,
  useTreasuryAccounts,
} from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { CounterpartyDialog } from '../counterparties/counterparty-dialog';

interface Props {
  company: Company;
  direction: DocumentDirection;
  onCancel: () => void;
  onSaved: (id: string) => void;
}

export function DocumentForm(props: Props) {
  const accounts = useAccounts(props.company.id);
  const cards = useCounterpartyOptions(props.company.id);
  const treasury = useTreasuryAccounts(props.company.id);
  if (accounts.isError || cards.isError || treasury.isError) {
    const retry = () => void Promise.all([accounts.refetch(), cards.refetch(), treasury.refetch()]);
    return <LoadError onRetry={retry} />;
  }
  if (!accounts.data || !cards.data || !treasury.data) return <Loading />;
  return (
    <Form
      {...props}
      accounts={accounts.data}
      cards={cards.data}
      treasury={treasury.data.filter(({ isActive }) => isActive)}
    />
  );
}

export interface Row {
  key: number;
  description: string;
  accountId: string;
  quantity: string;
  unitPrice: string;
  taxCode: string;
  vatExemptionReason: string;
}
/** KDV seçim kutusunda "KDV yok"; vergi kodları yalnızca büyük harfle başlar. */
export const NO_VAT = '-';

function Form(
  props: Props & { accounts: Account[]; cards: Counterparty[]; treasury: TreasuryAccount[] },
) {
  const { company, direction } = props;
  const t = useTranslations('Documents');
  const common = useTranslations('Common');
  const fields = useTranslations('Fields');
  const locale = useLocale();
  const id = useId();
  const refresh = useLedgerRefresh(company.id);

  // Alt hesabı olan ve kapalı hesaplara kayıt yapılmaz.
  const parents = new Set(props.accounts.map(({ parentId }) => parentId));
  const accounts = props.accounts.filter(
    (account) =>
      account.isActive && !parents.has(account.id) && isDocumentAccount(direction, account),
  );
  const usual = accounts.find(({ code }) => code === (direction === 'OUTGOING' ? '600' : '770'));
  const blank = (key: number): Row => ({
    key,
    description: '',
    accountId: usual?.id ?? '',
    quantity: '1',
    unitPrice: '',
    taxCode: '',
    vatExemptionReason: '',
  });
  const [header, setHeader] = useState({
    documentType: 'INVOICE' as EnterableDocumentType,
    documentNo: '',
    documentDate: today(),
    dueDate: '',
    counterpartyId: '',
    currency: company.baseCurrency,
    treasuryAccountId: '',
    overrideReason: '',
  });
  const [pricesIncludeVat, setPricesIncludeVat] = useState(false);
  const [rows, setRows] = useState([blank(0)]);
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [newCard, setNewCard] = useState(false);
  const taxes = useTaxRatesOn(company.id, header.documentDate);
  const rates = taxes.data ?? [];
  // Kullanıcı seçmediyse genel oran geçerlidir.
  const codeOf = (row: Row) => {
    const wanted = row.taxCode || 'KDV_GENEL';
    if (wanted === NO_VAT) return NO_VAT;
    return rates.some(({ code }) => code === wanted) ? wanted : (rates[0]?.code ?? NO_VAT);
  };

  const save = useMutation({
    mutationFn: (body: object) =>
      write('POST', `/companies/${company.id}/documents`, body, documentSchema),
    onSuccess: async (document) => {
      await refresh();
      props.onSaved(document.id);
    },
    onError: (error) => {
      if (error instanceof ApiRequestError) setInvalid(new Set(error.fields));
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = {
      ...header,
      direction,
      pricesIncludeVat,
      documentNo: header.documentNo.trim() || null,
      dueDate: header.dueDate || null,
      counterpartyId: header.counterpartyId || null,
      treasuryAccountId: header.treasuryAccountId || null,
      overrideReason: header.overrideReason.trim() || null,
      lines: rows.map((row) => {
        const code = codeOf(row);
        return {
          description: row.description,
          accountId: row.accountId,
          quantity: parseDecimal(row.quantity, locale),
          unitPrice: parseDecimal(row.unitPrice, locale),
          taxCode: code === NO_VAT ? null : code,
          vatExemptionReason: code === NO_VAT ? row.vatExemptionReason : null,
        };
      }),
    };
    const parsed = createDocumentSchema.safeParse(body);
    if (!parsed.success) {
      setInvalid(new Set(parsed.error.issues.map(({ path }) => path.join('.'))));
      return;
    }
    setInvalid(new Set());
    save.mutate(parsed.data);
  };

  /** Düzeltilen alanın uyarısı, yeniden kaydetmeyi beklemeden kalkar. */
  const clear = (...names: string[]) =>
    setInvalid((current) => new Set([...current].filter((name) => !names.includes(name))));
  const update = (key: number, change: Partial<Row>) => {
    const index = rows.findIndex((row) => row.key === key);
    clear(...Object.keys(change).map((name) => `lines.${index}.${name}`));
    setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };
  const text = (name: keyof typeof header) => ({
    id: `${id}-${name}`,
    value: header[name],
    'aria-invalid': invalid.has(name),
    'aria-describedby': invalid.has(name) ? `${id}-${name}-note` : undefined,
    onChange: (event: { target: { value: string } }) => {
      // Belge türü, cari ve kasa birbirine bağlı kurallar taşır.
      const linked = ['documentType', 'counterpartyId', 'treasuryAccountId'];
      clear(name, ...(linked.includes(name) ? [...linked, 'documentNo'] : []));
      setHeader((current) => ({ ...current, [name]: event.target.value }));
    },
  });
  const error = (name: string, message: Parameters<typeof t>[0]) =>
    invalid.has(name) ? t(message) : undefined;
  const isReceipt = header.documentType === 'RECEIPT';
  const card = props.cards.find((item) => item.id === header.counterpartyId);

  return (
    <section className="space-y-6">
      <PageHeader title={t(direction === 'OUTGOING' ? 'addIncome' : 'addExpense')} />
      <form noValidate className="space-y-6" onSubmit={submit}>
        <div className="panel grid gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
          <Field
            id={`${id}-counterpartyId`}
            label={t(direction === 'OUTGOING' ? 'customer' : 'vendor')}
            className="sm:col-span-2"
            error={error('counterpartyId', 'cardError')}
          >
            <div className="flex gap-2">
              <Select {...text('counterpartyId')}>
                <option value="">{t(isReceipt ? 'noCard' : 'chooseCard')}</option>
                {props.cards.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
              {hasPermission(company.role, 'counterparty.manage') && (
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={t('newCard')}
                  title={t('newCard')}
                  onClick={() => setNewCard(true)}
                >
                  <Plus aria-hidden />
                </Button>
              )}
            </div>
          </Field>
          <Field id={`${id}-documentType`} label={t('documentType')}>
            <Select {...text('documentType')}>
              {ENTERABLE_DOCUMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {t(value)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            id={`${id}-documentNo`}
            label={t(isReceipt ? 'documentNoOptional' : 'documentNo')}
            error={error('documentNo', 'documentNoError')}
          >
            <Input {...text('documentNo')} maxLength={40} autoComplete="off" />
          </Field>
          <Field
            id={`${id}-documentDate`}
            label={t('documentDate')}
            error={error('documentDate', 'dateError')}
          >
            <Input {...text('documentDate')} type="date" />
          </Field>
          <Field
            id={`${id}-dueDate`}
            label={t('dueDateOptional')}
            error={error('dueDate', 'dueDateError')}
            hint={card ? t('dueHint', { days: card.paymentTermDays }) : undefined}
          >
            <Input {...text('dueDate')} type="date" min={header.documentDate} />
          </Field>
          <Field id={`${id}-currency`} label={t('currency')}>
            <Select {...text('currency')}>
              {CURRENCIES.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field
            id={`${id}-treasuryAccountId`}
            label={t(direction === 'OUTGOING' ? 'collectedTo' : 'paidFrom')}
            error={isReceipt ? error('treasuryAccountId', 'treasuryError') : undefined}
          >
            <Select {...text('treasuryAccountId')}>
              <option value="">{t('notPaid')}</option>
              {props.treasury
                .filter(({ currency }) => currency === header.currency)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>

        <fieldset className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="section-title float-left">{t('lines')}</legend>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={pricesIncludeVat}
                onChange={(event) => setPricesIncludeVat(event.target.checked)}
              />
              {t('pricesIncludeVat')}
            </label>
          </div>
          <ol className="space-y-3">
            {rows.map((row, index) => (
              <li key={row.key}>
                <LineFields
                  row={row}
                  number={index + 1}
                  accounts={accounts}
                  rates={rates}
                  taxCode={codeOf(row)}
                  invalid={(name) => invalid.has(`lines.${index}.${name}`)}
                  onChange={(change) => update(row.key, change)}
                  onRemove={
                    rows.length > 1
                      ? () => {
                          // Satır numaraları kayar; eski satır uyarıları yanlış yere düşmesin.
                          setInvalid(new Set());
                          setRows(rows.filter(({ key }) => key !== row.key));
                        }
                      : undefined
                  }
                />
              </li>
            ))}
          </ol>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={rows.length >= MAX_DOCUMENT_LINES}
            onClick={() => setRows([...rows, blank(Math.max(...rows.map(({ key }) => key)) + 1)])}
          >
            <Plus aria-hidden />
            {t('addLine')}
          </Button>
        </fieldset>

        <Totals
          currency={header.currency}
          pricesIncludeVat={pricesIncludeVat}
          lines={rows.map((row) => ({
            quantity: parseDecimal(row.quantity, locale),
            unitPrice: parseDecimal(row.unitPrice, locale),
            rate: rates.find(({ code }) => code === codeOf(row))?.rate ?? null,
          }))}
        />
        {hasPermission(company.role, 'period.override') && (
          <Field
            id={`${id}-overrideReason`}
            label={`${fields('overrideReason')}`}
            hint={fields('overrideReasonHint')}
            className="max-w-xl"
          >
            <Input {...text('overrideReason')} maxLength={300} autoComplete="off" />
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
      {newCard && (
        <CounterpartyDialog company={company} card={undefined} onClose={() => setNewCard(false)} />
      )}
    </section>
  );
}

export function LineFields(props: {
  row: Row;
  number: number;
  accounts: Account[];
  rates: TaxRate[];
  taxCode: string;
  /** Dolu ise satır turuncu işaretlenir ve bu uyarı gösterilir. */
  note?: string | undefined;
  /** Yan yana ekranda alanlar iki sütunda kalır. */
  narrow?: boolean;
  invalid: (name: string) => boolean;
  onChange: (change: Partial<Row>) => void;
  onRemove: (() => void) | undefined;
}) {
  const { row, onChange } = props;
  const t = useTranslations('Documents');
  const locale = useLocale();
  const id = useId();
  const bind = (name: keyof Omit<Row, 'key'>) => ({
    id: `${id}-${name}`,
    value: row[name],
    'aria-invalid': props.invalid(name),
    'aria-describedby': props.invalid(name) ? `${id}-${name}-note` : undefined,
    onChange: (event: { target: { value: string } }) => onChange({ [name]: event.target.value }),
  });
  const error = (name: string) => (props.invalid(name) ? t('lineError') : undefined);
  const number = 'text-right tabular-nums';
  const wide = cn('col-span-2', !props.narrow && 'lg:col-span-1');
  return (
    <fieldset
      className={cn(
        'panel grid grid-cols-2 items-start gap-3 p-4',
        !props.narrow &&
          'lg:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_5.5rem_8.5rem_minmax(0,1.2fr)_auto]',
        props.note && 'border-warning bg-warning-soft',
      )}
    >
      <legend className="sr-only">{t('line', { number: props.number })}</legend>
      {props.note && <p className="col-span-full text-sm text-warning">{props.note}</p>}
      <Field
        id={`${id}-description`}
        label={t('description')}
        className={wide}
        error={error('description')}
      >
        <Input {...bind('description')} maxLength={300} autoComplete="off" />
      </Field>
      <Field
        id={`${id}-accountId`}
        label={t('category')}
        className={wide}
        error={error('accountId')}
      >
        <Select {...bind('accountId')}>
          <option value="">{t('chooseCategory')}</option>
          {props.accounts.map(({ id: accountId, code, name }) => (
            <option key={accountId} value={accountId}>
              {name} ({code})
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${id}-quantity`} label={t('quantity')} error={error('quantity')}>
        <Input {...bind('quantity')} className={number} inputMode="decimal" autoComplete="off" />
      </Field>
      <Field id={`${id}-unitPrice`} label={t('unitPrice')} error={error('unitPrice')}>
        <Input {...bind('unitPrice')} className={number} inputMode="decimal" autoComplete="off" />
      </Field>
      <Field id={`${id}-taxCode`} label={t('vat')} error={error('taxCode')}>
        <Select {...bind('taxCode')} value={props.taxCode}>
          {props.rates.map(({ code, rate }) => (
            <option key={code} value={code}>
              {formatPercent(rate, locale)}
            </option>
          ))}
          <option value={NO_VAT}>{t('noVat')}</option>
        </Select>
      </Field>
      {props.onRemove ? (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className={cn('self-end', !props.narrow && 'lg:mt-6.5 lg:self-start')}
          aria-label={t('removeLine', { number: props.number })}
          onClick={props.onRemove}
        >
          <Trash2 aria-hidden />
        </Button>
      ) : (
        <span aria-hidden className={cn('hidden w-11', !props.narrow && 'lg:block')} />
      )}
      {props.taxCode === NO_VAT && (
        <Field
          id={`${id}-vatExemptionReason`}
          label={t('exemptionReason')}
          className="col-span-full"
          error={error('vatExemptionReason')}
          hint={t('exemptionHint')}
        >
          <Input {...bind('vatExemptionReason')} maxLength={300} autoComplete="off" />
        </Field>
      )}
    </fieldset>
  );
}

interface PricedLine {
  quantity: string;
  unitPrice: string;
  rate: string | null;
}
/** Henüz tamamlanmamış satır toplama girmez. */
export function documentTotals(lines: PricedLine[], pricesIncludeVat: boolean) {
  const ready = lines.filter(
    ({ quantity, unitPrice }) =>
      factorSchema.safeParse(quantity).success && factorSchema.safeParse(unitPrice).success,
  );
  return calculateDocument(ready, pricesIncludeVat);
}

/** Yazarken gösterilen hesap; sunucu aynı işlevle yeniden hesaplar ve kendi sonucunu yazar. */
export function Totals(props: {
  currency: string;
  pricesIncludeVat: boolean;
  lines: PricedLine[];
}) {
  const t = useTranslations('Documents');
  const locale = useLocale();
  const totals = documentTotals(props.lines, props.pricesIncludeVat);
  return (
    <dl
      aria-live="polite"
      className="ml-auto grid max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-right tabular-nums"
    >
      {(['net', 'vat', 'total'] as const).map((key) => (
        <div
          key={key}
          className={`contents ${key === 'total' ? 'text-lg font-semibold' : 'text-muted-foreground'}`}
        >
          <dt>{t(`totals.${key}`)}</dt>
          <dd>{formatMoney(toMoneyString(totals[key]), props.currency, locale)}</dd>
        </div>
      ))}
    </dl>
  );
}
