'use client';

import {
  type BankRule,
  bankRuleListSchema,
  type BankRulePreview,
  bankRulePreviewSchema,
  bankRuleRunListSchema,
  bankRuleRunSchema,
  type Company,
  DOCUMENT_DIRECTIONS,
  type DocumentDirection,
  hasPermission,
  undoResultSchema,
} from '@on-muhasebe/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert, Field, Input, Select } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { read, write } from '@/lib/api';
import { formatDay, formatMoment, formatMoney, today } from '@/lib/format';
import { useLedgerRefresh } from '@/lib/ledger';
import {
  type Category,
  CategoryFields,
  EMPTY_CATEGORY,
  isComplete,
} from '../reconciliation/tax-choice';

export default function BankRulesPage() {
  return <CompanyScreen>{(company) => <BankRules company={company} />}</CompanyScreen>;
}

function BankRules({ company }: { company: Company }) {
  const t = useTranslations('BankRules');
  const canManage = hasPermission(company.role, 'bank_rule.manage');
  const canApply = hasPermission(company.role, 'reconciliation.manage');
  const [editing, setEditing] = useState<BankRule | 'new'>();
  const [applying, setApplying] = useState<BankRule>();
  const [applied, setApplied] = useState<number>();
  const rules = useQuery({
    queryKey: ['bank-rules', company.id, 'list'],
    queryFn: async () =>
      (await read(`/companies/${company.id}/bank-rules`, bankRuleListSchema)).data,
  });
  const add = canManage && (
    <Button onClick={() => setEditing('new')}>
      <Plus aria-hidden />
      {t('add')}
    </Button>
  );
  return (
    <section className="space-y-5">
      <PageHeader
        title={t('title')}
        description={t('intro')}
        actions={rules.data?.length ? add : undefined}
      />
      {applied !== undefined && <Alert tone="success">{t('applied', { count: applied })}</Alert>}
      {rules.isError ? (
        <LoadError onRetry={() => void rules.refetch()} />
      ) : !rules.data ? (
        <Loading />
      ) : rules.data.length === 0 ? (
        <EmptyState text={t('empty')} action={add} />
      ) : (
        <Table label={t('title')}>
          <thead>
            <tr className="border-b">
              <th className={headCell}>{t('name')}</th>
              <th className={headCell}>{t('keyword')}</th>
              <th className={headCell}>{t('direction')}</th>
              <th className={headCell}>{t('account')}</th>
              {canApply && <th className={headCell}>{t('action')}</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rules.data.map((rule) => (
              <tr key={rule.id}>
                <td className={`${cell} min-w-36`}>
                  {canManage ? (
                    <button type="button" className="row-link" onClick={() => setEditing(rule)}>
                      {rule.name}
                    </button>
                  ) : (
                    <span className="font-medium">{rule.name}</span>
                  )}{' '}
                  {!rule.isActive && <Badge>{t('inactive')}</Badge>}
                </td>
                <td className={`${cell} break-words`}>{rule.keyword}</td>
                <td className={cell}>{t(rule.direction)}</td>
                <td className={`${cell} min-w-40`}>
                  {rule.accountCode} {rule.accountName}
                </td>
                {canApply && (
                  <td className={cell}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!rule.isActive}
                      onClick={() => {
                        setApplied(undefined);
                        setApplying(rule);
                      }}
                    >
                      {t('preview')}
                    </Button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <Runs company={company} canApply={canApply} />
      {editing && (
        <RuleDialog
          company={company}
          rule={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      {applying && (
        <ApplyDialog
          company={company}
          rule={applying}
          onClose={() => setApplying(undefined)}
          onApplied={setApplied}
        />
      )}
    </section>
  );
}

function RuleDialog(props: { company: Company; rule: BankRule | undefined; onClose: () => void }) {
  const { company, rule, onClose } = props;
  const t = useTranslations('BankRules');
  const common = useTranslations('Common');
  const id = useId();
  const refresh = useLedgerRefresh(company.id);
  const [name, setName] = useState(rule?.name ?? '');
  const [keyword, setKeyword] = useState(rule?.keyword ?? '');
  const [direction, setDirection] = useState<DocumentDirection>(rule?.direction ?? 'INCOMING');
  const [isActive, setIsActive] = useState(rule?.isActive ?? true);
  const [category, setCategory] = useState<Category>(rule ? pick(rule) : EMPTY_CATEGORY);
  const path = `/companies/${company.id}/bank-rules`;
  const save = useMutation({
    mutationFn: () => {
      const values = { name, keyword, direction, ...category };
      return rule
        ? write('PATCH', `${path}/${rule.id}`, { ...values, isActive, version: rule.version })
        : write('POST', path, values);
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
  });
  const test = useMutation({
    mutationFn: () =>
      write('POST', `${path}/preview`, { keyword, direction }, bankRulePreviewSchema),
  });
  const valid = name.trim().length >= 2 && keyword.trim().length >= 3 && isComplete(category);
  return (
    <Dialog wide title={rule ? rule.name : t('add')} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Field id={`${id}-name`} label={t('name')}>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={120}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field id={`${id}-keyword`} label={t('keyword')} hint={t('keywordHint')}>
          <Input
            id={`${id}-keyword`}
            aria-describedby={`${id}-keyword-note`}
            value={keyword}
            maxLength={100}
            onChange={(event) => {
              setKeyword(event.target.value);
              test.reset();
            }}
          />
        </Field>
        <Field id={`${id}-direction`} label={t('direction')}>
          <Select
            id={`${id}-direction`}
            value={direction}
            onChange={(event) => {
              setDirection(event.target.value as DocumentDirection);
              // Gelir hesabı giderde kullanılamaz.
              setCategory({ ...category, accountId: '' });
              test.reset();
            }}
          >
            {DOCUMENT_DIRECTIONS.map((value) => (
              <option key={value} value={value}>
                {t(value)}
              </option>
            ))}
          </Select>
        </Field>
        <CategoryFields
          company={company}
          direction={direction}
          date={today()}
          value={category}
          onChange={setCategory}
        />
        {rule && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
            />
            {t('active')}
          </label>
        )}
        <ErrorAlert error={save.error ?? test.error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!valid || save.isPending}>
            {common('save')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={keyword.trim().length < 3 || test.isPending}
            onClick={() => test.mutate()}
          >
            {t('try')}
          </Button>
        </div>
      </form>
      {test.data && <Affected preview={test.data} />}
    </Dialog>
  );
}

const pick = ({ accountId, taxCode, vatExemptionReason }: BankRule): Category => ({
  accountId,
  taxCode,
  vatExemptionReason,
});

/** Kural uygulanınca etkilenecek hareketler; bu listeyi görmeden uygulama yapılamaz. */
function Affected({ preview }: { preview: BankRulePreview }) {
  const t = useTranslations('BankRules');
  const locale = useLocale();
  const { lines, hasMore } = preview;
  if (lines.length === 0) return <Alert tone="info">{t('noLines')}</Alert>;
  return (
    <div className="space-y-3">
      <p role="status">{t('affected', { count: lines.length })}</p>
      {hasMore && <Alert tone="info">{t('hasMore')}</Alert>}
      <Table label={t('affectedTitle')}>
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('date')}</th>
            <th className={headCell}>{t('description')}</th>
            <th className={numberHead}>{t('amount')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {lines.map((line) => (
            <tr key={line.id}>
              <td className={`${cell} whitespace-nowrap`}>
                {formatDay(line.transactionDate, locale)}
              </td>
              <td className={`${cell} min-w-48 break-words`}>{line.description}</td>
              <td className={numberCell}>{formatMoney(line.amount, line.currency, locale)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function ApplyDialog(props: {
  company: Company;
  rule: BankRule;
  onClose: () => void;
  onApplied: (count: number) => void;
}) {
  const { company, rule, onClose } = props;
  const t = useTranslations('BankRules');
  const refresh = useLedgerRefresh(company.id);
  const path = `/companies/${company.id}/bank-rules`;
  const { keyword, direction } = rule;
  const preview = useQuery({
    queryKey: ['bank-rules', company.id, 'preview', keyword, direction],
    queryFn: () => write('POST', `${path}/preview`, { keyword, direction }, bankRulePreviewSchema),
    // Kullanıcı listeye bakarken satırlar sessizce değişmesin.
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const apply = useMutation({
    mutationFn: (lineIds: string[]) =>
      write('POST', `${path}/${rule.id}/apply`, { lineIds }, bankRuleRunSchema),
    onSuccess: async ({ lineCount }) => {
      props.onApplied(lineCount);
      onClose();
      await refresh();
    },
  });
  const lines = preview.data?.lines ?? [];
  return (
    <Dialog wide title={t('applyTitle', { name: rule.name })} onClose={onClose}>
      {preview.isError ? (
        <LoadError onRetry={() => void preview.refetch()} />
      ) : !preview.data ? (
        <Loading />
      ) : (
        <>
          {lines.length > 0 && (
            <p className="max-w-prose text-sm">
              {t('applyHint', { account: `${rule.accountCode} ${rule.accountName}` })}
            </p>
          )}
          <Affected preview={preview.data} />
          <ErrorAlert error={apply.error} />
          {lines.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={apply.isPending || preview.isFetching}
                onClick={() => apply.mutate(lines.map(({ id }) => id))}
              >
                {t('apply', { count: lines.length })}
              </Button>
              {apply.isError && (
                <Button
                  variant="outline"
                  onClick={() => {
                    apply.reset();
                    void preview.refetch();
                  }}
                >
                  {t('refreshPreview')}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

function Runs({ company, canApply }: { company: Company; canApply: boolean }) {
  const t = useTranslations('BankRules');
  const locale = useLocale();
  const refresh = useLedgerRefresh(company.id);
  const path = `/companies/${company.id}/bank-rule-runs`;
  const runs = useQuery({
    queryKey: ['bank-rules', company.id, 'runs'],
    queryFn: async () => (await read(path, bankRuleRunListSchema)).data,
  });
  const undo = useMutation({
    mutationFn: (id: string) => write('POST', `${path}/${id}/undo`, undefined, undoResultSchema),
    onSuccess: refresh,
  });
  if (runs.isError) return <LoadError onRetry={() => void runs.refetch()} />;
  if (!runs.data?.length) return null;
  return (
    <section className="space-y-3 pt-4">
      <h2 className="section-title">{t('runs')}</h2>
      {undo.data && <Alert tone="success">{t('undone', undo.data)}</Alert>}
      <ErrorAlert error={undo.error} />
      <Table label={t('runs')}>
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('date')}</th>
            <th className={headCell}>{t('name')}</th>
            <th className={numberHead}>{t('lineCount')}</th>
            <th className={numberHead}>{t('draftCount')}</th>
            <th className={headCell}>{t('state')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {runs.data.map((run) => (
            <tr key={run.id}>
              <td className={`${cell} whitespace-nowrap`}>{formatMoment(run.createdAt, locale)}</td>
              <td className={cell}>{run.ruleName}</td>
              <td className={numberCell}>{run.lineCount}</td>
              <td className={numberCell}>{run.draftCount}</td>
              <td className={cell}>
                {run.undoneAt ? (
                  <Badge>{t('wasUndone')}</Badge>
                ) : canApply && run.draftCount > 0 ? (
                  <ConfirmButton
                    label={t('undo')}
                    question={t('undoConfirm', { count: run.draftCount })}
                    disabled={undo.isPending}
                    onConfirm={() => undo.mutate(run.id)}
                  />
                ) : (
                  t('noDrafts')
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
