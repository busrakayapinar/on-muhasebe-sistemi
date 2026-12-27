'use client';

import {
  type Company,
  foldText,
  hasPermission,
  IMPORT_KINDS,
  type ImportError,
  type ImportField,
  importFields,
  type ImportKind,
  type ImportRequest,
  importResultSchema,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  type ParsedFile,
  parsedFileSchema,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Alert, Field, Input, Select } from '@/components/ui/form-controls';
import { cell, headCell, Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { ApiRequestError, upload, write } from '@/lib/api';
import { useLedgerRefresh } from '@/lib/ledger';
import { cn } from '@/lib/utils';

export default function ImportPage() {
  return <CompanyScreen>{(company) => <Wizard company={company} />}</CompanyScreen>;
}

/** Alanın dosyadaki sütun sırası. */
type Mapping = Partial<Record<ImportField, number>>;
const STEPS = ['file', 'columns', 'check'] as const;
const PAGE = 50;

function Wizard({ company }: { company: Company }) {
  const t = useTranslations('Import');
  const refresh = useLedgerRefresh(company.id);
  const [kind, setKind] = useState<ImportKind>('COUNTERPARTIES');
  const [file, setFile] = useState<ParsedFile>();
  const [mapping, setMapping] = useState<Mapping>({});
  const base = `/companies/${company.id}/imports`;

  const labelsOf = (field: ImportField) => [
    field,
    t(`fields.${field}`),
    ...t(`aliases.${field}`).split('|'),
  ];
  const parse = useMutation({
    mutationFn: (selected: File) => upload(`${base}/parse`, selected, parsedFileSchema),
    onSuccess: (parsed) => {
      setFile(parsed);
      setMapping(suggest(parsed.columns, importFields(kind), labelsOf));
    },
  });
  const request = (): ImportRequest => ({
    kind,
    rows: (file?.rows ?? []).map(({ row, cells }) => ({
      row,
      values: Object.fromEntries(
        Object.entries(mapping).map(([field, column]) => [field, cells[column] ?? '']),
      ),
    })),
  });
  const check = useMutation({
    mutationFn: () => write('POST', `${base}/preview`, request(), importResultSchema),
  });
  const save = useMutation({
    mutationFn: () => write('POST', `${base}/commit`, request(), importResultSchema),
    onSuccess: refresh,
  });
  const restart = () => {
    setFile(undefined);
    parse.reset();
    check.reset();
    save.reset();
  };

  if (!hasPermission(company.role, 'import.run')) {
    return (
      <section className="space-y-5">
        <PageHeader title={t('title')} />
        <Alert tone="info">{t('notAllowed')}</Alert>
      </section>
    );
  }
  const step = !file ? 0 : !check.data ? 1 : 2;
  return (
    <section className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      <Steps current={step} />
      {save.data ? (
        <div className="space-y-4">
          <Alert tone="success">{t('done', { count: save.data.total })}</Alert>
          {kind === 'DOCUMENTS' && !hasPermission(company.role, 'journal.post') && (
            <Alert tone="info">{t('draftNote')}</Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link
                href={`/companies/${company.id}/${kind === 'DOCUMENTS' ? 'documents' : 'counterparties'}`}
              >
                {t('openRecords')}
              </Link>
            </Button>
            <Button variant="outline" onClick={restart}>
              {t('another')}
            </Button>
          </div>
        </div>
      ) : !file ? (
        <FileStep
          kind={kind}
          busy={parse.isPending}
          error={parse.error}
          onKind={setKind}
          onFile={(selected) => parse.mutate(selected)}
        />
      ) : !check.data ? (
        <ColumnStep
          kind={kind}
          file={file}
          mapping={mapping}
          busy={check.isPending}
          error={check.error}
          onChange={setMapping}
          onBack={restart}
          onNext={() => check.mutate()}
        />
      ) : (
        <CheckStep
          request={request()}
          errors={[...check.data.errors, ...rowErrors(save.error)]}
          error={save.error}
          busy={save.isPending}
          onBack={() => {
            check.reset();
            save.reset();
          }}
          onSave={() => save.mutate()}
        />
      )}
    </section>
  );
}

/** Başlığı alan adına veya bilinen eş adına uyan sütunlar önceden seçilir. */
function suggest(
  columns: readonly string[],
  fields: readonly [ImportField, boolean][],
  labelsOf: (field: ImportField) => string[],
): Mapping {
  const names = columns.map(foldText);
  const used = new Set<number>();
  const result: Mapping = {};
  for (const [field] of fields) {
    const labels = new Set(labelsOf(field).map(foldText));
    const index = names.findIndex((name, column) => labels.has(name) && !used.has(column));
    if (index === -1) continue;
    used.add(index);
    result[field] = index;
  }
  return result;
}

/** Kayıt sırasında bulunan satır hataları da önizlemedeki gibi gösterilir. */
function rowErrors(error: unknown): ImportError[] {
  if (!(error instanceof ApiRequestError)) return [];
  return error.details.flatMap(({ field, issue, meta }) => {
    const row = /^rows\.(\d+)$/.exec(field)?.[1];
    if (!row) return [];
    const name = meta?.field;
    return [{ row: Number(row), field: typeof name === 'string' ? name : null, issue }];
  });
}

function Steps({ current }: { current: number }) {
  const t = useTranslations('Import');
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === current ? 'step' : undefined}
          className={cn(
            'flex items-center gap-2',
            index === current ? 'font-medium' : 'text-muted-foreground',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'flex size-6 items-center justify-center rounded-full text-xs',
              index <= current ? 'bg-primary text-primary-foreground' : 'bg-secondary',
            )}
          >
            {index + 1}
          </span>
          {t(`steps.${step}`)}
        </li>
      ))}
    </ol>
  );
}

function FileStep(props: {
  kind: ImportKind;
  busy: boolean;
  error: unknown;
  onKind: (kind: ImportKind) => void;
  onFile: (file: File) => void;
}) {
  const t = useTranslations('Import');
  const id = useId();
  const [tooLarge, setTooLarge] = useState(false);
  const issue =
    props.error instanceof ApiRequestError && props.error.code === 'IMPORT_FILE_INVALID'
      ? props.error.details[0]?.issue
      : undefined;
  return (
    <div className="panel max-w-2xl space-y-5 p-4 sm:p-5">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('what')}</legend>
        {IMPORT_KINDS.map((value) => (
          <label key={value} className="flex min-h-11 items-center gap-3">
            <input
              type="radio"
              name={`${id}-kind`}
              className="size-4"
              checked={props.kind === value}
              onChange={() => props.onKind(value)}
            />
            {t(value)}
          </label>
        ))}
      </fieldset>
      <p className="text-sm text-muted-foreground">
        {t('columnsNeeded', {
          columns: importFields(props.kind)
            .filter(([, required]) => required)
            .map(([field]) => t(`fields.${field}`))
            .join(', '),
        })}
      </p>
      <Field id={`${id}-file`} label={t('file')} hint={t('fileHint', { rows: MAX_IMPORT_ROWS })}>
        <Input
          id={`${id}-file`}
          type="file"
          accept=".csv,.xlsx"
          aria-describedby={`${id}-file-note`}
          disabled={props.busy}
          className="py-2 file:mr-3 file:font-medium"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const large = file.size > MAX_IMPORT_BYTES;
            setTooLarge(large);
            if (!large) props.onFile(file);
            // Aynı dosya düzeltilip yeniden seçilebilsin.
            event.target.value = '';
          }}
        />
      </Field>
      {props.busy && <p role="status">{t('reading')}</p>}
      {tooLarge ? (
        <Alert tone="error">{t('fileIssues.TOO_LARGE')}</Alert>
      ) : issue && t.has(`fileIssues.${issue}` as 'fileIssues.EMPTY') ? (
        <Alert tone="error">
          {t(`fileIssues.${issue}` as 'fileIssues.TOO_MANY_ROWS', { rows: MAX_IMPORT_ROWS })}
        </Alert>
      ) : (
        <ErrorAlert error={props.error} />
      )}
    </div>
  );
}

function ColumnStep(props: {
  kind: ImportKind;
  file: ParsedFile;
  mapping: Mapping;
  busy: boolean;
  error: unknown;
  onChange: (mapping: Mapping) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { file, mapping } = props;
  const t = useTranslations('Import');
  const id = useId();
  const fields = importFields(props.kind);
  const missing = fields.filter(([field, required]) => required && mapping[field] === undefined);
  const sample = file.rows[0]?.cells ?? [];
  const set = (field: ImportField, value: string) => {
    const next = { ...mapping };
    if (value === '') delete next[field];
    else next[field] = Number(value);
    props.onChange(next);
  };
  return (
    <div className="space-y-5">
      <p>{t('columnsIntro', { count: file.rows.length })}</p>
      <div className="panel grid gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
        {fields.map(([field, required]) => {
          const column = mapping[field];
          const example = column === undefined ? '' : sample[column];
          return (
            <Field
              key={field}
              id={`${id}-${field}`}
              label={`${t(`fields.${field}`)}${required ? '' : ` ${t('optional')}`}`}
              hint={example ? t('example', { value: example.slice(0, 60) }) : undefined}
            >
              <Select
                id={`${id}-${field}`}
                value={column ?? ''}
                aria-describedby={example ? `${id}-${field}-note` : undefined}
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
          );
        })}
      </div>
      {props.kind === 'DOCUMENTS' && (
        <p className="max-w-prose text-sm text-muted-foreground">{t('documentHint')}</p>
      )}
      {missing.length > 0 && (
        <Alert tone="warning">
          {t('missing', { fields: missing.map(([field]) => t(`fields.${field}`)).join(', ') })}
        </Alert>
      )}
      <ErrorAlert error={props.error} />
      <div className="flex flex-wrap gap-2">
        <Button disabled={missing.length > 0 || props.busy} onClick={props.onNext}>
          {t(props.busy ? 'checking' : 'check')}
        </Button>
        <Button variant="ghost" disabled={props.busy} onClick={props.onBack}>
          {t('otherFile')}
        </Button>
      </div>
    </div>
  );
}

function CheckStep(props: {
  request: ImportRequest;
  errors: ImportError[];
  error: unknown;
  busy: boolean;
  onBack: () => void;
  onSave: () => void;
}) {
  const { request, errors } = props;
  const t = useTranslations('Import');
  const codes = useTranslations('Errors');
  const [onlyErrors, setOnlyErrors] = useState(errors.length > 0);
  const [limit, setLimit] = useState(PAGE);
  const byRow = new Map<number, ImportError[]>();
  for (const error of errors) byRow.set(error.row, [...(byRow.get(error.row) ?? []), error]);
  const fields = importFields(request.kind)
    .map(([field]) => field)
    .filter((field) => request.rows.some(({ values }) => field in values));
  const rows = onlyErrors ? request.rows.filter(({ row }) => byRow.has(row)) : request.rows;
  const explain = ({ field, issue }: ImportError) => {
    const known = `issues.${issue}` as 'issues.INVALID';
    const code = issue as 'NOT_FOUND';
    const text = t.has(known) ? t(known) : codes.has(code) ? codes(code) : t('issues.INVALID');
    const label = `fields.${field}` as 'fields.name';
    return field && t.has(label) ? `${t(label)}: ${text}` : text;
  };
  return (
    <div className="space-y-5">
      {errors.length > 0 ? (
        <Alert tone="error">
          {t('hasErrors', { rows: byRow.size, total: request.rows.length })}
        </Alert>
      ) : (
        <Alert tone="success">{t('ready', { count: request.rows.length })}</Alert>
      )}
      {byRow.size > 0 && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={onlyErrors}
            onChange={(event) => setOnlyErrors(event.target.checked)}
          />
          {t('onlyErrors')}
        </label>
      )}
      <Table label={t('steps.check')}>
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('row')}</th>
            {byRow.size > 0 && <th className={headCell}>{t('problem')}</th>}
            {fields.map((field) => (
              <th key={field} className={headCell}>
                {t(`fields.${field}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.slice(0, limit).map(({ row, values }) => {
            const problems = byRow.get(row) ?? [];
            const broken = new Set(problems.map(({ field }) => field));
            return (
              <tr key={row}>
                <td className={cell}>{row}</td>
                {byRow.size > 0 && (
                  <td className={`${cell} min-w-56 text-destructive`}>
                    {problems.map((problem, index) => (
                      <p key={index}>{explain(problem)}</p>
                    ))}
                  </td>
                )}
                {fields.map((field) => (
                  <td
                    key={field}
                    className={cn(
                      cell,
                      'max-w-64 break-words',
                      broken.has(field) && 'bg-expense-soft',
                    )}
                  >
                    {values[field]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </Table>
      {rows.length > limit && (
        <Button size="sm" variant="outline" onClick={() => setLimit(limit + PAGE)}>
          {t('more', { count: rows.length - limit })}
        </Button>
      )}
      {rowErrors(props.error).length === 0 && <ErrorAlert error={props.error} />}
      <div className="flex flex-wrap gap-2">
        {errors.length === 0 && (
          <Button disabled={props.busy} onClick={props.onSave}>
            {props.busy ? t('saving') : t('save', { count: request.rows.length })}
          </Button>
        )}
        <Button variant="outline" disabled={props.busy} onClick={props.onBack}>
          {t('back')}
        </Button>
      </div>
      {errors.length > 0 && <p className="text-sm text-muted-foreground">{t('fixHint')}</p>}
    </div>
  );
}
