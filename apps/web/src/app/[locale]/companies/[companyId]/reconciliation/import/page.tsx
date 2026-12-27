'use client';

import {
  type Company,
  foldText,
  hasPermission,
  type ImportError,
  MAX_IMPORT_BYTES,
  MAX_STATEMENT_LINES,
  type ParsedStatement,
  parsedStatementSchema,
  STATEMENT_FIELD_NAMES,
  STATEMENT_FIELDS,
  type StatementField,
  type StatementResult,
  statementResultSchema,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert, Field, Input, Select } from '@/components/ui/form-controls';
import { cell, headCell, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, upload, write } from '@/lib/api';
import { formatDay, formatMoney } from '@/lib/format';
import { useLedgerRefresh, useTreasuryAccounts } from '@/lib/ledger';

export default function StatementImportPage() {
  return <CompanyScreen>{(company) => <StatementImport company={company} />}</CompanyScreen>;
}

type Mapping = Partial<Record<StatementField, number>>;
const MAX_SHOWN_ERRORS = 20;
const SAMPLE_ROWS = 5;

function StatementImport({ company }: { company: Company }) {
  const t = useTranslations('StatementImport');
  const accounts = useTreasuryAccounts(company.id);
  const back = `/companies/${company.id}/reconciliation`;
  const banks = accounts.data?.filter(({ type, isActive }) => type === 'BANK' && isActive) ?? [];
  return (
    <section className="space-y-6">
      <PageHeader
        title={t('title')}
        description={t('intro')}
        actions={
          <Button asChild variant="outline">
            <Link href={back}>{t('back')}</Link>
          </Button>
        }
      />
      {!hasPermission(company.role, 'reconciliation.manage') ? (
        <Alert tone="info">{t('notAllowed')}</Alert>
      ) : accounts.isError ? (
        <LoadError onRetry={() => void accounts.refetch()} />
      ) : !accounts.data ? (
        <Loading />
      ) : banks.length === 0 ? (
        <Alert tone="info">
          {t('noBank')}{' '}
          <Link className="font-medium underline" href={`/companies/${company.id}/treasury`}>
            {t('addBank')}
          </Link>
        </Alert>
      ) : (
        <Wizard company={company} banks={banks} back={back} />
      )}
    </section>
  );
}

function Wizard(props: {
  company: Company;
  banks: { id: string; name: string; currency: string; iban: string | null }[];
  back: string;
}) {
  const { company, banks } = props;
  const t = useTranslations('StatementImport');
  const id = useId();
  const refresh = useLedgerRefresh(company.id);
  const [account, setAccount] = useState(banks.length === 1 ? (banks[0]?.id ?? '') : '');
  const [file, setFile] = useState<ParsedStatement & { name: string }>();
  const [mapping, setMapping] = useState<Mapping>({});
  const [tooLarge, setTooLarge] = useState(false);
  const base = `/companies/${company.id}/bank-statements`;

  const parse = useMutation({
    mutationFn: async (selected: File) => ({
      ...(await upload(`${base}/parse`, selected, parsedStatementSchema)),
      name: selected.name.slice(0, 200),
    }),
    onSuccess: (parsed) => {
      setFile(parsed);
      setMapping(
        parsed.mapping ??
          suggest(parsed.columns, (field) => [
            field,
            t(`fields.${field}`),
            ...t(`aliases.${field}`).split('|'),
          ]),
      );
      // Dosyadaki IBAN kayıtlı bir hesabınsa o hesap seçilir.
      const own = banks.find(({ iban }) => iban && iban === parsed.accountIban);
      if (own) setAccount(own.id);
    },
  });
  const request = () => ({
    treasuryAccountId: account,
    fileName: file?.name ?? '',
    format: file?.format ?? 'TABLE',
    accountIban: file?.accountIban ?? null,
    currency: file?.currency ?? null,
    rows: (file?.rows ?? []).map(({ row, cells }) => ({
      row,
      values: Object.fromEntries(
        Object.entries(mapping).map(([field, column]) => [field, cells[column] ?? '']),
      ),
    })),
  });
  const check = useMutation({
    mutationFn: () => write('POST', `${base}/preview`, request(), statementResultSchema),
  });
  const save = useMutation({
    mutationFn: () => write('POST', `${base}/commit`, request(), statementResultSchema),
    onSuccess: refresh,
  });
  // Önizleme yalnızca o anki seçimler için geçerlidir.
  const change = (action: () => void) => {
    action();
    check.reset();
    save.reset();
  };

  if (save.data) {
    return (
      <div className="space-y-4">
        <Alert tone="success">{t('done', { count: save.data.added })}</Alert>
        <Button asChild>
          <Link href={props.back}>{t('openLines')}</Link>
        </Button>
      </div>
    );
  }
  const issue =
    parse.error instanceof ApiRequestError && parse.error.code === 'IMPORT_FILE_INVALID'
      ? parse.error.details[0]?.issue
      : undefined;
  const missing = [
    ...STATEMENT_FIELD_NAMES.filter(
      (field) => STATEMENT_FIELDS[field] && mapping[field] === undefined,
    ).map((field) => t(`fields.${field}`)),
    ...(mapping.amount === undefined &&
    (mapping.debit === undefined || mapping.credit === undefined)
      ? [t('amountOrSides')]
      : []),
  ];
  const currency = banks.find((bank) => bank.id === account)?.currency ?? company.baseCurrency;
  return (
    <div className="space-y-5">
      <div className="panel grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <Field
          id={`${id}-file`}
          label={t('file')}
          hint={t('fileHint', { rows: MAX_STATEMENT_LINES })}
        >
          <Input
            id={`${id}-file`}
            type="file"
            accept=".csv,.xlsx,.txt,.sta,.940,.mt940"
            aria-describedby={`${id}-file-note`}
            disabled={parse.isPending}
            className="py-2 file:mr-3 file:font-medium"
            onChange={(event) => {
              const selected = event.target.files?.[0];
              if (!selected) return;
              const large = selected.size > MAX_IMPORT_BYTES;
              setTooLarge(large);
              change(() => setFile(undefined));
              if (!large) parse.mutate(selected);
            }}
          />
        </Field>
        <Field id={`${id}-account`} label={t('account')}>
          <Select
            id={`${id}-account`}
            value={account}
            onChange={({ target }) => change(() => setAccount(target.value))}
          >
            <option value="">{t('chooseAccount')}</option>
            {banks.map((bank) => (
              <option key={bank.id} value={bank.id}>
                {bank.name} ({bank.currency})
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {parse.isPending && <p role="status">{t('reading')}</p>}
      {tooLarge ? (
        <Alert tone="error">{t('fileIssues.TOO_LARGE')}</Alert>
      ) : issue && t.has(`fileIssues.${issue}` as 'fileIssues.EMPTY') ? (
        <Alert tone="error">
          {t(`fileIssues.${issue}` as 'fileIssues.TOO_MANY_ROWS', { rows: MAX_STATEMENT_LINES })}
        </Alert>
      ) : (
        <ErrorAlert error={parse.error} />
      )}
      {file && (
        <>
          {file.format === 'TABLE' && (
            <Columns
              file={file}
              mapping={mapping}
              onChange={(value) => change(() => setMapping(value))}
            />
          )}
          <Sample file={file} mapping={mapping} />
          {missing.length > 0 && (
            <Alert tone="warning">{t('missing', { fields: missing.join(', ') })}</Alert>
          )}
          {!check.data && (
            <Button
              disabled={missing.length > 0 || !account || check.isPending}
              onClick={() => check.mutate()}
            >
              {t(check.isPending ? 'checking' : 'check')}
            </Button>
          )}
          <ErrorAlert error={check.error ?? save.error} />
          {check.data && (
            <Result
              result={check.data}
              currency={currency}
              busy={save.isPending}
              onSave={() => save.mutate()}
            />
          )}
        </>
      )}
    </div>
  );
}

/** Başlığı alan adına veya bankaların bilinen adlarına uyan sütunlar önceden seçilir. */
function suggest(
  columns: readonly string[],
  labelsOf: (field: StatementField) => string[],
): Mapping {
  const names = columns.map(foldText);
  const used = new Set<number>();
  const result: Mapping = {};
  for (const field of STATEMENT_FIELD_NAMES) {
    const labels = new Set(labelsOf(field).map(foldText));
    const index = names.findIndex((name, column) => labels.has(name) && !used.has(column));
    if (index === -1) continue;
    used.add(index);
    result[field] = index;
  }
  return result;
}

function Columns(props: {
  file: ParsedStatement;
  mapping: Mapping;
  onChange: (mapping: Mapping) => void;
}) {
  const { file, mapping } = props;
  const t = useTranslations('StatementImport');
  const id = useId();
  const set = (field: StatementField, value: string) => {
    const next = { ...mapping };
    if (value === '') delete next[field];
    else next[field] = Number(value);
    props.onChange(next);
  };
  return (
    <fieldset className="panel space-y-4 p-4 sm:p-5">
      <legend className="sr-only">{t('columns')}</legend>
      <p className="max-w-prose text-sm">{t('columnsIntro', { count: file.rows.length })}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STATEMENT_FIELD_NAMES.map((field) => (
          <Field key={field} id={`${id}-${field}`} label={t(`fields.${field}`)}>
            <Select
              id={`${id}-${field}`}
              value={mapping[field] ?? ''}
              onChange={(event) => set(field, event.target.value)}
            >
              <option value="">{t('noColumn')}</option>
              {file.columns.map((name, index) => (
                <option key={index} value={index}>
                  {name || t('unnamed', { number: index + 1 })}
                </option>
              ))}
            </Select>
          </Field>
        ))}
      </div>
    </fieldset>
  );
}

function Sample({ file, mapping }: { file: ParsedStatement; mapping: Mapping }) {
  const t = useTranslations('StatementImport');
  const fields = STATEMENT_FIELD_NAMES.filter((field) => mapping[field] !== undefined);
  if (fields.length === 0) return null;
  return (
    <Table label={t('sample')}>
      <thead>
        <tr className="border-b">
          {fields.map((field) => (
            <th key={field} className={headCell}>
              {t(`fields.${field}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y">
        {file.rows.slice(0, SAMPLE_ROWS).map(({ row, cells }) => (
          <tr key={row}>
            {fields.map((field) => (
              <td key={field} className={`${cell} max-w-80 break-words`}>
                {cells[mapping[field] ?? -1]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function Result(props: {
  result: StatementResult;
  currency: string;
  busy: boolean;
  onSave: () => void;
}) {
  const { result, currency } = props;
  const t = useTranslations('StatementImport');
  const locale = useLocale();
  const explain = ({ issue }: ImportError) => t(`issues.${issue}` as 'issues.INVALID_DATE');
  if (result.errors.length > 0) {
    return (
      <div className="space-y-3">
        <Alert tone="error">{t('hasErrors', { count: result.errors.length })}</Alert>
        <ul className="space-y-1 text-sm">
          {result.errors.slice(0, MAX_SHOWN_ERRORS).map((error, index) => (
            <li key={index}>
              {error.issue === 'NO_LINES'
                ? explain(error)
                : t('rowError', { row: error.row, problem: explain(error) })}
            </li>
          ))}
        </ul>
        <p className="text-sm text-muted-foreground">{t('fixHint')}</p>
      </div>
    );
  }
  if (result.added === 0) return <Alert tone="info">{t('nothingNew')}</Alert>;
  const facts = [
    [t('added'), String(result.added)],
    [t('duplicates'), String(result.duplicates)],
    [t('skipped'), String(result.skipped)],
    [t('totalIn'), formatMoney(result.totalIn, currency, locale)],
    [t('totalOut'), formatMoney(result.totalOut, currency, locale)],
    [
      t('period'),
      [result.dateFrom, result.dateTo]
        .map((date) => (date ? formatDay(date, locale) : ''))
        .join(' – '),
    ],
  ];
  return (
    <div className="space-y-4">
      <dl className="panel grid gap-4 p-4 sm:grid-cols-3 sm:p-5">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="max-w-prose text-sm text-muted-foreground">{t('saveHint')}</p>
      <Button disabled={props.busy} onClick={props.onSave}>
        {props.busy ? t('saving') : t('save', { count: result.added })}
      </Button>
    </div>
  );
}
