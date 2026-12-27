'use client';

import {
  type Account,
  type Company,
  type Counterparty,
  createDocumentSchema,
  CURRENCIES,
  type DocumentFile,
  documentFileSchema,
  type Duplicate,
  ENTERABLE_DOCUMENT_TYPES,
  hasPermission,
  isDocumentAccount,
  MAX_DOCUMENT_LINES,
  MIN_CONFIDENCE,
  positiveAmountSchema,
  type ReviewFields,
  reviewToDocument,
  sameAmount,
  type TreasuryAccount,
} from '@on-muhasebe/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { ErrorAlert } from '@/components/error-alert';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Field, Input, Select } from '@/components/ui/form-controls';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, write } from '@/lib/api';
import { decimalInput, formatDay, formatMoney, parseDecimal, today } from '@/lib/format';
import {
  useAccounts,
  useCounterpartyOptions,
  useLedgerRefresh,
  useTaxRatesOn,
  useTreasuryAccounts,
} from '@/lib/ledger';
import { cn } from '@/lib/utils';
import { CounterpartyDialog } from '../../counterparties/counterparty-dialog';
import { documentTotals, LineFields, NO_VAT, Totals } from '../../documents/document-form';

interface Props {
  company: Company;
  file: DocumentFile;
}
type Header = Omit<ReviewFields, 'lines'>;
type Line = ReviewFields['lines'][number] & { key: number };

export function ReviewForm(props: Props) {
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

const blankLine = { description: '', quantity: '1', unitPrice: '', vatExemptionReason: '' };

/** Sağ taraf: OCR önerisiyle dolu, düzeltilebilir form. Kesin kaydı yalnızca onay düğmesi oluşturur. */
function Form(
  props: Props & { accounts: Account[]; cards: Counterparty[]; treasury: TreasuryAccount[] },
) {
  const { company, file } = props;
  const t = useTranslations('DocumentFiles');
  const docs = useTranslations('Documents');
  const labels = useTranslations('Fields');
  const locale = useLocale();
  const id = useId();
  const client = useQueryClient();
  const refreshLedger = useLedgerRefresh(company.id);

  const parents = new Set(props.accounts.map(({ parentId }) => parentId));
  const accounts = props.accounts.filter(
    (account) =>
      account.isActive && !parents.has(account.id) && isDocumentAccount('INCOMING', account),
  );
  const usual = accounts.find(({ code }) => code === '770')?.id ?? '';
  /** Ekranda tutar kullanıcının dilinde yazılır; okunamayan metin olduğu gibi kalır. */
  const show = (value: string) =>
    /^\d+(\.\d+)?$/.test(value) ? decimalInput(value, locale) : value;
  const [{ lines: firstLines, ...firstHeader }] = useState(file.fields);
  const [header, setHeader] = useState<Header>({
    ...firstHeader,
    payableTotal: show(firstHeader.payableTotal),
  });
  const [lines, setLines] = useState<Line[]>(() =>
    firstLines.map((line, key) => ({
      ...line,
      key,
      accountId: line.accountId || usual,
      quantity: show(line.quantity),
      unitPrice: show(line.unitPrice),
    })),
  );
  const [version, setVersion] = useState(file.version);
  const [overrideReason, setOverrideReason] = useState('');
  const [accepted, setAccepted] = useState({ duplicate: false, difference: false });
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [newCard, setNewCard] = useState(false);
  const taxes = useTaxRatesOn(company.id, header.documentDate || today());
  const rates = taxes.data ?? [];

  const fields: ReviewFields = {
    ...header,
    payableTotal: parseDecimal(header.payableTotal, locale).trim(),
    lines: lines.map((line) => ({
      description: line.description,
      accountId: line.accountId,
      taxCode: line.taxCode,
      vatExemptionReason: line.vatExemptionReason,
      quantity: parseDecimal(line.quantity, locale).trim(),
      unitPrice: parseDecimal(line.unitPrice, locale).trim(),
    })),
  };
  const closed = file.status === 'APPROVED' || file.status === 'DISCARDED';
  const canEdit = !closed && hasPermission(company.role, 'ocr.review');
  const canApprove = !closed && hasPermission(company.role, 'ocr.approve');

  const priced = fields.lines.map(({ quantity, unitPrice, taxCode }) => ({
    quantity,
    unitPrice,
    rate: rates.find(({ code }) => code === taxCode)?.rate ?? null,
  }));
  const calculated = documentTotals(priced, header.pricesIncludeVat).total;
  const totalKnown = positiveAmountSchema.safeParse(fields.payableTotal).success;
  const differs = totalKnown && !sameAmount(fields.payableTotal, calculated);

  const base = `/companies/${company.id}/document-files/${file.id}`;
  const failed = (error: unknown) => {
    if (error instanceof ApiRequestError) setInvalid(new Set(error.fields));
  };
  const save = useMutation({
    mutationFn: () => write('PATCH', `${base}/review`, { version, fields }, documentFileSchema),
    onSuccess: (saved) => {
      setVersion(saved.version);
      client.setQueryData(['document-files', company.id, file.id], saved);
      void client.invalidateQueries({ queryKey: ['document-files', company.id, 'list'] });
    },
    onError: failed,
  });
  const approve = useMutation({
    mutationFn: () =>
      write(
        'POST',
        `${base}/approve`,
        {
          version,
          fields,
          acceptDuplicate: accepted.duplicate,
          acceptDifference: accepted.difference,
          overrideReason: overrideReason.trim() || null,
        },
        documentFileSchema,
      ),
    onSuccess: async (saved) => {
      await refreshLedger();
      void client.invalidateQueries({ queryKey: ['document-files', company.id, 'list'] });
      client.setQueryData(['document-files', company.id, file.id], saved);
      // Sonuç bildirimi formun üstündedir.
      window.scrollTo({ top: 0 });
    },
    onError: failed,
  });
  const busy = save.isPending || approve.isPending;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canApprove || busy) return;
    save.reset();
    const parsed = createDocumentSchema.safeParse(
      reviewToDocument(fields, overrideReason.trim() || null),
    );
    const issues = parsed.success ? [] : parsed.error.issues.map(({ path }) => path.join('.'));
    if (!totalKnown) issues.push('payableTotal');
    setInvalid(new Set(issues));
    if (issues.length === 0) approve.mutate();
  };

  const clear = (...names: string[]) =>
    setInvalid((current) => new Set([...current].filter((name) => !names.includes(name))));
  const change = (values: Partial<Header>) => {
    // Belge türü, cari ve kasa birbirine bağlı kurallar taşır.
    const linked = ['documentType', 'counterpartyId', 'treasuryAccountId'];
    const names = Object.keys(values);
    clear(
      ...names,
      ...(names.some((name) => linked.includes(name)) ? [...linked, 'documentNo'] : []),
    );
    setHeader((current) => ({ ...current, ...values }));
  };
  const changeLine = (key: number, values: Partial<Line>) => {
    const index = lines.findIndex((line) => line.key === key);
    clear(...Object.keys(values).map((name) => `lines.${index}.${name}`));
    setLines(lines.map((line) => (line.key === key ? { ...line, ...values } : line)));
  };

  /** Düşük güvenli ve henüz değiştirilmemiş alan turuncu işaretlenir. */
  const doubtful = (name: string, current: unknown, suggested: unknown) =>
    !closed && (file.confidences[name] ?? 1) < MIN_CONFIDENCE && current === suggested;
  const flagged = (name: keyof Header) =>
    doubtful(name, fields[name], file.suggested?.[name] ?? null);
  const lineFlagged = (index: number) => {
    const suggested = file.suggested?.lines[index];
    const line = fields.lines[index];
    const same =
      suggested &&
      (['description', 'quantity', 'unitPrice', 'taxCode'] as const).every(
        (name) => line?.[name] === suggested[name],
      );
    return Boolean(same) && doubtful(`lines.${index}`, true, true);
  };

  type TextName = {
    [K in keyof Header]: Header[K] extends boolean ? never : K;
  }[keyof Header];
  const bind = (name: TextName) => ({
    id: `${id}-${name}`,
    value: header[name],
    className: flagged(name) ? 'border-warning bg-warning-soft' : undefined,
    'aria-invalid': invalid.has(name),
    'aria-describedby': invalid.has(name) || flagged(name) ? `${id}-${name}-note` : undefined,
    onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value }),
  });
  const field = (
    name: TextName,
    label: string,
    control: ReactNode,
    options: { error?: string; hint?: string | undefined; className?: string } = {},
  ) => (
    <Field
      id={`${id}-${name}`}
      label={label}
      className={cn(options.className)}
      error={invalid.has(name) ? (options.error ?? docs('lineError')) : undefined}
      hint={flagged(name) ? t('lowConfidence') : options.hint}
    >
      {control}
    </Field>
  );
  const isReceipt = header.documentType === 'RECEIPT';
  const card = props.cards.find((item) => item.id === header.counterpartyId);
  const otherSupplier =
    card?.taxNumber && header.supplierTaxId && card.taxNumber !== header.supplierTaxId;
  const duplicateFound =
    file.duplicates.length > 0 ||
    (approve.error instanceof ApiRequestError && approve.error.code === 'DUPLICATE_SUSPECTED');

  return (
    <>
      <form noValidate className="space-y-5" onSubmit={submit}>
        {!closed && <Warnings file={file} />}
        {!closed && duplicateFound && (
          <Duplicates
            company={company}
            duplicates={file.duplicates}
            accepted={accepted.duplicate}
            onAccept={
              canApprove
                ? (duplicate) => setAccepted((current) => ({ ...current, duplicate }))
                : undefined
            }
          />
        )}
        <fieldset disabled={!canEdit || busy} className="space-y-5">
          <legend className="section-title">{t('fields')}</legend>
          <div className="panel grid gap-4 p-4 sm:grid-cols-2">
            {field(
              'supplierName',
              t('supplierName'),
              <Input {...bind('supplierName')} maxLength={200} autoComplete="off" />,
            )}
            {field(
              'supplierTaxId',
              t('supplierTaxId'),
              <Input
                {...bind('supplierTaxId')}
                maxLength={11}
                inputMode="numeric"
                autoComplete="off"
              />,
            )}
            {field(
              'counterpartyId',
              t('card'),
              <div className="flex gap-2">
                <Select {...bind('counterpartyId')}>
                  <option value="">{docs(isReceipt ? 'noCard' : 'chooseCard')}</option>
                  {props.cards.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </Select>
                {canEdit && hasPermission(company.role, 'counterparty.manage') && (
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    aria-label={docs('newCard')}
                    title={docs('newCard')}
                    onClick={() => setNewCard(true)}
                  >
                    <Plus aria-hidden />
                  </Button>
                )}
              </div>,
              {
                className: 'sm:col-span-2',
                error: docs('cardError'),
                hint: otherSupplier ? t('otherSupplier') : undefined,
              },
            )}
            {field(
              'documentType',
              docs('documentType'),
              <Select {...bind('documentType')}>
                {ENTERABLE_DOCUMENT_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {docs(value)}
                  </option>
                ))}
              </Select>,
            )}
            {field(
              'documentNo',
              docs(isReceipt ? 'documentNoOptional' : 'documentNo'),
              <Input {...bind('documentNo')} maxLength={40} autoComplete="off" />,
              { error: docs('documentNoError') },
            )}
            {field(
              'documentDate',
              docs('documentDate'),
              <Input {...bind('documentDate')} type="date" />,
              { error: docs('dateError') },
            )}
            {field(
              'dueDate',
              docs('dueDateOptional'),
              <Input {...bind('dueDate')} type="date" min={header.documentDate} />,
              {
                error: docs('dueDateError'),
                hint: card ? docs('dueHint', { days: card.paymentTermDays }) : undefined,
              },
            )}
            {field(
              'currency',
              docs('currency'),
              <Select {...bind('currency')}>
                {CURRENCIES.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </Select>,
            )}
            {field(
              'treasuryAccountId',
              docs('paidFrom'),
              <Select {...bind('treasuryAccountId')}>
                <option value="">{docs('notPaid')}</option>
                {props.treasury
                  .filter(({ currency }) => currency === header.currency)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </Select>,
              { error: docs('treasuryError') },
            )}
            {field(
              'payableTotal',
              t('payableTotal'),
              <Input {...bind('payableTotal')} inputMode="decimal" autoComplete="off" />,
              { error: t('payableTotalError'), hint: t('payableTotalHint') },
            )}
            <Check
              label={t('withholding')}
              checked={header.withholding}
              onChange={(withholding) => change({ withholding })}
            />
          </div>

          <fieldset className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="section-title float-left">{docs('lines')}</legend>
              <Check
                label={docs('pricesIncludeVat')}
                checked={header.pricesIncludeVat}
                onChange={(pricesIncludeVat) => change({ pricesIncludeVat })}
              />
            </div>
            <ol className="space-y-3">
              {lines.map((line, index) => (
                <li key={line.key}>
                  <LineFields
                    narrow
                    row={{ ...line, taxCode: line.taxCode ?? NO_VAT }}
                    number={index + 1}
                    accounts={accounts}
                    rates={rates}
                    taxCode={line.taxCode ?? NO_VAT}
                    note={lineFlagged(index) ? t('lowConfidence') : undefined}
                    invalid={(name) => invalid.has(`lines.${index}.${name}`)}
                    onChange={({ taxCode, ...values }) =>
                      changeLine(line.key, {
                        ...values,
                        ...(taxCode === undefined
                          ? {}
                          : { taxCode: taxCode === NO_VAT ? null : taxCode }),
                      })
                    }
                    onRemove={
                      lines.length > 1
                        ? () => {
                            setInvalid(new Set());
                            setLines(lines.filter(({ key }) => key !== line.key));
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
              disabled={lines.length >= MAX_DOCUMENT_LINES}
              onClick={() =>
                setLines([
                  ...lines,
                  {
                    ...blankLine,
                    key: Math.max(...lines.map(({ key }) => key)) + 1,
                    accountId: usual,
                    taxCode: rates.find(({ code }) => code === 'KDV_GENEL')?.code ?? null,
                  },
                ])
              }
            >
              <Plus aria-hidden />
              {docs('addLine')}
            </Button>
          </fieldset>
          <Totals
            currency={header.currency}
            pricesIncludeVat={header.pricesIncludeVat}
            lines={priced}
          />
          {canApprove && hasPermission(company.role, 'period.override') && (
            <Field
              id={`${id}-overrideReason`}
              label={labels('overrideReason')}
              hint={labels('overrideReasonHint')}
            >
              <Input
                id={`${id}-overrideReason`}
                value={overrideReason}
                maxLength={300}
                autoComplete="off"
                onChange={(event) => setOverrideReason(event.target.value)}
              />
            </Field>
          )}
        </fieldset>

        {!closed && differs && (
          <Alert tone="warning">
            <p>
              {t('difference', {
                printed: formatMoney(fields.payableTotal, header.currency, locale),
                calculated: formatMoney(calculated.toFixed(2), header.currency, locale),
              })}
            </p>
            {canApprove && (
              <Check
                label={t('acceptDifference')}
                checked={accepted.difference}
                onChange={(difference) => setAccepted((current) => ({ ...current, difference }))}
              />
            )}
          </Alert>
        )}
        {invalid.size > 0 && !approve.error && !save.error && (
          <Alert tone="error">{docs('formError')}</Alert>
        )}
        <ErrorAlert error={approve.error ?? save.error} />
        {save.isSuccess && !approve.error && <Alert tone="success">{t('saved')}</Alert>}
        {canEdit && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {canApprove && (
                <Button
                  type="submit"
                  disabled={
                    busy ||
                    header.withholding ||
                    (differs && !accepted.difference) ||
                    (duplicateFound && !accepted.duplicate)
                  }
                >
                  {t(approve.isPending ? 'approving' : 'approve')}
                </Button>
              )}
              <Button
                type="button"
                variant={canApprove ? 'outline' : 'default'}
                disabled={busy}
                onClick={() => {
                  approve.reset();
                  save.mutate();
                }}
              >
                {t('save')}
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {t(canApprove ? 'approveNote' : 'reviewNote')}
            </p>
          </div>
        )}
      </form>
      {/* Formun dışında: pencerenin kaydet olayı onay formunu tetiklemesin. */}
      {newCard && (
        <CounterpartyDialog
          company={company}
          card={undefined}
          initial={{
            type: 'VENDOR',
            name: header.supplierName,
            taxNumber: header.supplierTaxId || null,
          }}
          onCreated={(counterpartyId) => change({ counterpartyId })}
          onClose={() => setNewCard(false)}
        />
      )}
    </>
  );
}

function Check(props: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4 shrink-0"
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      {props.label}
    </label>
  );
}

function Warnings({ file }: { file: DocumentFile }) {
  const t = useTranslations('DocumentFiles');
  if (file.warnings.length === 0) return null;
  return (
    <Alert tone="warning">
      <ul className="space-y-1">
        {file.warnings.map((warning) => (
          <li key={warning}>{t(`warnings.${warning}`)}</li>
        ))}
      </ul>
    </Alert>
  );
}

function Duplicates(props: {
  company: Company;
  duplicates: Duplicate[];
  accepted: boolean;
  onAccept: ((accepted: boolean) => void) | undefined;
}) {
  const t = useTranslations('DocumentFiles');
  const locale = useLocale();
  return (
    <Alert tone="warning">
      <p className="font-medium">{t('duplicateTitle')}</p>
      <ul className="mt-1 space-y-1">
        {props.duplicates.map(({ kind, id, label, date }) => (
          <li key={id} className="break-words">
            {kind === 'FILE' ? (
              <Link
                className="underline underline-offset-4"
                href={`/companies/${props.company.id}/document-files/${id}`}
              >
                {t('duplicateFile', { name: label, date: formatDay(date, locale) })}
              </Link>
            ) : (
              t('duplicateDocument', { name: label, date: formatDay(date, locale) })
            )}
          </li>
        ))}
      </ul>
      {props.onAccept && (
        <Check label={t('acceptDuplicate')} checked={props.accepted} onChange={props.onAccept} />
      )}
    </Alert>
  );
}
