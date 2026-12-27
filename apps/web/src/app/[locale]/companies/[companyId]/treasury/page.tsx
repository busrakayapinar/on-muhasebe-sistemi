'use client';

import {
  type Company,
  createTransferSchema,
  createTreasuryAccountSchema,
  CURRENCIES,
  hasPermission,
  journalEntrySchema,
  TREASURY_ACCOUNT_TYPES,
  type TreasuryAccount,
  updateTreasuryAccountSchema,
} from '@on-muhasebe/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeftRight, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Alert } from '@/components/ui/form-controls';
import { write } from '@/lib/api';
import { formatMoney, today } from '@/lib/format';
import { overrideField, useAmountCodec, useLedgerRefresh, useTreasuryAccounts } from '@/lib/ledger';

export default function TreasuryPage() {
  return <CompanyScreen>{(company) => <Treasury company={company} />}</CompanyScreen>;
}

function Treasury({ company }: { company: Company }) {
  const t = useTranslations('Treasury');
  const accounts = useTreasuryAccounts(company.id);
  const [dialog, setDialog] = useState<TreasuryAccount | 'new' | 'transfer'>();
  const [notice, setNotice] = useState<'transferDone' | 'transferPending'>();
  const canManage = hasPermission(company.role, 'treasury.manage');
  const active = accounts.data?.filter(({ isActive }) => isActive) ?? [];
  const close = () => setDialog(undefined);
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        <div className="flex flex-wrap gap-2">
          {hasPermission(company.role, 'treasury.transact') && active.length > 1 && (
            <Button
              variant="outline"
              onClick={() => {
                setNotice(undefined);
                setDialog('transfer');
              }}
            >
              <ArrowLeftRight aria-hidden />
              {t('transfer')}
            </Button>
          )}
          {canManage && (
            <Button onClick={() => setDialog('new')}>
              <Plus aria-hidden />
              {t('add')}
            </Button>
          )}
        </div>
      </div>
      {notice && <Alert tone="info">{t(notice)}</Alert>}
      {accounts.isError ? (
        <LoadError onRetry={() => void accounts.refetch()} />
      ) : !accounts.data ? (
        <Loading />
      ) : accounts.data.length === 0 ? (
        <p role="status">{t('empty')}</p>
      ) : (
        <AccountTable rows={accounts.data} onOpen={canManage ? setDialog : undefined} />
      )}
      {dialog === 'transfer' ? (
        <TransferDialog
          company={company}
          accounts={active}
          onClose={close}
          onSaved={(posted) => setNotice(posted ? 'transferDone' : 'transferPending')}
        />
      ) : (
        dialog && (
          <AccountDialog
            company={company}
            account={dialog === 'new' ? undefined : dialog}
            onClose={close}
          />
        )
      )}
    </section>
  );
}

function AccountTable(props: {
  rows: TreasuryAccount[];
  onOpen: ((account: TreasuryAccount) => void) | undefined;
}) {
  const t = useTranslations('Treasury');
  const locale = useLocale();
  const { onOpen } = props;
  const cell = 'px-4 py-3 align-top';
  const consistent = props.rows.every((row) => row.currentBalance === row.ledgerBalance);
  return (
    <>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className={`${cell} font-medium`}>{t('name')}</th>
              <th className={`${cell} font-medium`}>{t('type')}</th>
              <th className={`${cell} font-medium`}>{t('code')}</th>
              <th className={`${cell} text-right font-medium`}>{t('balance')}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {props.rows.map((row) => (
              <tr key={row.id}>
                <td className={`${cell} min-w-40`}>
                  {onOpen ? (
                    <button
                      type="button"
                      className="rounded-sm text-left font-medium break-words underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => onOpen(row)}
                    >
                      {row.name}
                    </button>
                  ) : (
                    <span className="font-medium">{row.name}</span>
                  )}
                  {!row.isActive && (
                    <span className="ml-2 text-muted-foreground">({t('inactive')})</span>
                  )}
                  {row.bankName && <p className="text-muted-foreground">{row.bankName}</p>}
                </td>
                <td className={cell}>{t(row.type)}</td>
                <td className={`${cell} tabular-nums`}>{row.accountCode}</td>
                <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>
                  {formatMoney(row.currentBalance, row.currency, locale)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {consistent ? (
        <p className="text-sm text-muted-foreground">{t('reconciled')}</p>
      ) : (
        <Alert tone="error">{t('mismatch')}</Alert>
      )}
    </>
  );
}

function AccountDialog(props: {
  company: Company;
  account: TreasuryAccount | undefined;
  onClose: () => void;
}) {
  const { company, account, onClose } = props;
  const t = useTranslations('Treasury');
  const common = useTranslations('Common');
  const refresh = useLedgerRefresh(company.id);
  const path = `/companies/${company.id}/treasury-accounts`;
  const finish = async () => {
    await refresh();
    onClose();
  };
  const toggle = useMutation({
    mutationFn: ({ id, name, bankName, iban, isActive, version }: TreasuryAccount) =>
      write('PATCH', `${path}/${id}`, { name, bankName, iban, isActive: !isActive, version }),
    onSuccess: finish,
  });
  const details = [
    { name: 'name', label: 'treasuryName' },
    { name: 'bankName', optional: true },
    { name: 'iban', optional: true },
  ] as const;
  if (!account) {
    return (
      <Dialog title={t('add')} onClose={onClose}>
        <SchemaForm
          schema={createTreasuryAccountSchema}
          defaultValues={{
            type: 'CASH',
            currency: company.baseCurrency as (typeof CURRENCIES)[number],
            name: '',
            bankName: null,
            iban: null,
          }}
          fields={[
            {
              name: 'type',
              options: TREASURY_ACCOUNT_TYPES.map((value) => ({ value, label: t(value) })),
            },
            { name: 'currency', options: CURRENCIES.map((value) => ({ value, label: value })) },
            ...details,
          ]}
          submitLabel={t('create')}
          onSubmit={async (values) => {
            await write('POST', path, values);
            await finish();
          }}
        />
      </Dialog>
    );
  }
  const { id, name, bankName, iban, isActive, version } = account;
  return (
    <Dialog title={name} onClose={onClose}>
      <SchemaForm
        schema={updateTreasuryAccountSchema}
        defaultValues={{ name, bankName, iban, isActive, version }}
        fields={[...details]}
        submitLabel={common('save')}
        onSubmit={async (values) => {
          await write('PATCH', `${path}/${id}`, values);
          await finish();
        }}
      />
      <div className="space-y-3 border-t pt-4">
        <Button
          size="sm"
          variant="outline"
          disabled={toggle.isPending}
          onClick={() => toggle.mutate(account)}
        >
          {isActive ? t('deactivate') : t('activate')}
        </Button>
        <ErrorAlert error={toggle.error} />
      </div>
    </Dialog>
  );
}

function TransferDialog(props: {
  company: Company;
  accounts: TreasuryAccount[];
  onClose: () => void;
  onSaved: (posted: boolean) => void;
}) {
  const { company, accounts, onClose } = props;
  const t = useTranslations('Treasury');
  const locale = useLocale();
  const codec = useAmountCodec();
  const refresh = useLedgerRefresh(company.id);
  const options = accounts.map((row) => ({
    value: row.id,
    label: `${row.name} (${formatMoney(row.currentBalance, row.currency, locale)})`,
  }));
  return (
    <Dialog title={t('transfer')} onClose={onClose}>
      <SchemaForm
        schema={createTransferSchema}
        defaultValues={{
          fromId: accounts[0]?.id ?? '',
          toId: accounts[1]?.id ?? '',
          amount: '',
          toAmount: null,
          transactionDate: today(),
          description: null,
          overrideReason: null,
        }}
        fields={[
          { name: 'fromId', options },
          { name: 'toId', options },
          { name: 'amount', inputMode: 'decimal', codec },
          { name: 'toAmount', hint: 'toAmountHint', inputMode: 'decimal', codec },
          { name: 'transactionDate', type: 'date' },
          { name: 'description', label: 'descriptionOptional', optional: true },
          ...(overrideField(company) as never[]),
        ]}
        submitLabel={t('transferSubmit')}
        onSubmit={async (values) => {
          const entry = await write(
            'POST',
            `/companies/${company.id}/treasury-transfers`,
            values,
            journalEntrySchema,
          );
          props.onSaved(entry.status === 'POSTED');
          await refresh();
          onClose();
        }}
      />
    </Dialog>
  );
}
