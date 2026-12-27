'use client';

import {
  changeChequeStatusSchema,
  type ChangeChequeStatusInput,
  type Cheque,
  CHEQUE_DIRECTIONS,
  CHEQUE_STATUSES,
  CHEQUE_TYPES,
  chequeListSchema,
  type Company,
  type Counterparty,
  createChequeSchema,
  CURRENCIES,
  hasPermission,
  nextChequeStatuses,
} from '@on-muhasebe/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { Pagination } from '@/components/pagination';
import { type FormField, SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/form-controls';
import { read, write } from '@/lib/api';
import { formatDay, formatMoney, today } from '@/lib/format';
import {
  overrideField,
  useAmountCodec,
  useCounterpartyOptions,
  useLedgerRefresh,
  useTreasuryAccounts,
} from '@/lib/ledger';

export default function ChequesPage() {
  return <CompanyScreen>{(company) => <Cheques company={company} />}</CompanyScreen>;
}

function Cheques({ company }: { company: Company }) {
  const t = useTranslations('Cheques');
  const [direction, setDirection] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Cheque | 'new'>();
  const canManage = hasPermission(company.role, 'cheque.manage');
  const query = new URLSearchParams({
    page: String(page),
    ...(direction ? { direction } : {}),
    ...(status ? { status } : {}),
  }).toString();
  const list = useQuery({
    queryKey: ['cheques', company.id, query],
    queryFn: () => read(`/companies/${company.id}/cheques?${query}`, chequeListSchema),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        {canManage && (
          <Button onClick={() => setDialog('new')}>
            <Plus aria-hidden />
            {t('add')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Select
          aria-label={t('filterDirection')}
          className="w-48"
          value={direction}
          onChange={(event) => {
            setDirection(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t('allDirections')}</option>
          {CHEQUE_DIRECTIONS.map((value) => (
            <option key={value} value={value}>
              {t(value)}
            </option>
          ))}
        </Select>
        <Select
          aria-label={t('filterStatus')}
          className="w-48"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t('allStatuses')}</option>
          {CHEQUE_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(value)}
            </option>
          ))}
        </Select>
      </div>
      {list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.data.length === 0 ? (
        <p role="status">{direction || status ? t('noResults') : t('empty')}</p>
      ) : (
        <>
          <ChequeTable rows={list.data.data} onChange={canManage ? setDialog : undefined} />
          <p className="text-sm text-muted-foreground">{t('undoNote')}</p>
          <Pagination page={page} totalPages={list.data.page.totalPages} onChange={setPage} />
        </>
      )}
      {dialog && (
        <ChequeDialog
          company={company}
          cheque={dialog === 'new' ? undefined : dialog}
          onClose={() => setDialog(undefined)}
        />
      )}
    </section>
  );
}

function ChequeTable(props: { rows: Cheque[]; onChange: ((cheque: Cheque) => void) | undefined }) {
  const t = useTranslations('Cheques');
  const locale = useLocale();
  const { onChange } = props;
  const cell = 'px-4 py-3 align-top';
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className={`${cell} font-medium`}>{t('serialNo')}</th>
            <th className={`${cell} font-medium`}>{t('card')}</th>
            <th className={`${cell} font-medium`}>{t('dueDate')}</th>
            <th className={`${cell} text-right font-medium`}>{t('amount')}</th>
            <th className={`${cell} font-medium`}>{t('status')}</th>
            {onChange && (
              <th className={cell}>
                <span className="sr-only">{t('change')}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y">
          {props.rows.map((row) => (
            <tr key={row.id}>
              <td className={cell}>
                <span className="font-medium">{row.serialNo}</span>
                <p className="whitespace-nowrap text-muted-foreground">
                  {t(row.direction)} · {t(row.type)}
                </p>
              </td>
              <td className={`${cell} min-w-36 break-words`}>{row.counterpartyName}</td>
              <td className={`${cell} whitespace-nowrap`}>
                {formatDay(row.dueDate, locale)}
                {row.status === 'PORTFOLIO' && row.dueDate < today() && (
                  <p className="text-destructive">{t('overdue')}</p>
                )}
              </td>
              <td className={`${cell} text-right whitespace-nowrap tabular-nums`}>
                {formatMoney(row.amount, row.currency, locale)}
              </td>
              <td className={cell}>
                {t(row.status)}
                {row.endorsedToCounterpartyName && (
                  <p className="text-muted-foreground">
                    {t('endorsedTo', { name: row.endorsedToCounterpartyName })}
                  </p>
                )}
                {row.pendingStatus && (
                  <p className="text-muted-foreground">
                    {t('pending', { status: t(row.pendingStatus) })}
                  </p>
                )}
              </td>
              {onChange && (
                <td className={`${cell} text-right`}>
                  {!row.pendingStatus &&
                    nextChequeStatuses(row.direction, row.status).length > 0 && (
                      <Button size="sm" variant="outline" onClick={() => onChange(row)}>
                        {t('change')}
                      </Button>
                    )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ChequeDialog(props: {
  company: Company;
  cheque: Cheque | undefined;
  onClose: () => void;
}) {
  const { company, cheque, onClose } = props;
  const t = useTranslations('Cheques');
  const cards = useCounterpartyOptions(company.id);
  return (
    <Dialog
      title={cheque ? t('changeTitle', { serial: cheque.serialNo }) : t('add')}
      onClose={onClose}
    >
      {cards.isError ? (
        <LoadError onRetry={() => void cards.refetch()} />
      ) : !cards.data ? (
        <Loading />
      ) : cards.data.length === 0 ? (
        <p>{t('needCard')}</p>
      ) : cheque ? (
        <StatusForm company={company} cheque={cheque} cards={cards.data} onClose={onClose} />
      ) : (
        <CreateForm company={company} cards={cards.data} onClose={onClose} />
      )}
    </Dialog>
  );
}

const cardOptions = (cards: Counterparty[]) =>
  cards.map(({ id, name }) => ({ value: id, label: name }));

function CreateForm(props: { company: Company; cards: Counterparty[]; onClose: () => void }) {
  const { company, cards, onClose } = props;
  const t = useTranslations('Cheques');
  const codec = useAmountCodec();
  const refresh = useLedgerRefresh(company.id);
  return (
    <SchemaForm
      schema={createChequeSchema}
      defaultValues={{
        type: 'CHEQUE',
        direction: 'INCOMING',
        serialNo: '',
        bankName: null,
        counterpartyId: cards[0]?.id ?? '',
        issueDate: today(),
        dueDate: today(),
        amount: '',
        currency: company.baseCurrency as (typeof CURRENCIES)[number],
        overrideReason: null,
      }}
      fields={[
        { name: 'direction', options: CHEQUE_DIRECTIONS.map((v) => ({ value: v, label: t(v) })) },
        { name: 'type', options: CHEQUE_TYPES.map((v) => ({ value: v, label: t(v) })) },
        { name: 'serialNo' },
        { name: 'bankName', optional: true },
        { name: 'counterpartyId', options: cardOptions(cards) },
        { name: 'issueDate', type: 'date' },
        { name: 'dueDate', type: 'date' },
        { name: 'amount', inputMode: 'decimal', codec },
        { name: 'currency', options: CURRENCIES.map((v) => ({ value: v, label: v })) },
        ...(overrideField(company) as never[]),
      ]}
      submitLabel={t('create')}
      onSubmit={async (values) => {
        await write('POST', `/companies/${company.id}/cheques`, values);
        await refresh();
        onClose();
      }}
    />
  );
}

function StatusForm(props: {
  company: Company;
  cheque: Cheque;
  cards: Counterparty[];
  onClose: () => void;
}) {
  const { company, cheque, onClose } = props;
  const t = useTranslations('Cheques');
  const refresh = useLedgerRefresh(company.id);
  const treasury = useTreasuryAccounts(company.id);
  const targets = nextChequeStatuses(cheque.direction, cheque.status);
  const [status, setStatus] = useState(targets[0] as ChangeChequeStatusInput['status']);
  if (treasury.isError) return <LoadError onRetry={() => void treasury.refetch()} />;
  if (!treasury.data) return <Loading />;

  const accounts = treasury.data.filter((row) => row.isActive && row.currency === cheque.currency);
  const others = props.cards.filter(({ id }) => id !== cheque.counterpartyId);
  const needsAccount = status === 'COLLECTED' || status === 'PAID';
  const needsCard = status === 'ENDORSED';
  const fields: FormField<ChangeChequeStatusInput>[] = [
    ...(needsAccount
      ? [
          {
            name: 'treasuryAccountId' as const,
            options: accounts.map(({ id, name }) => ({ value: id, label: name })),
          },
        ]
      : []),
    ...(needsCard
      ? [{ name: 'endorsedToCounterpartyId' as const, options: cardOptions(others) }]
      : []),
    { name: 'transactionDate', type: 'date' },
    ...(overrideField(company) as never[]),
  ];
  return (
    <>
      <div className="space-y-1.5">
        <label htmlFor="cheque-status" className="block text-sm font-medium">
          {t('newStatus')}
        </label>
        <Select
          id="cheque-status"
          value={status}
          onChange={(event) => setStatus(event.target.value as ChangeChequeStatusInput['status'])}
        >
          {targets.map((value) => (
            <option key={value} value={value}>
              {t(value)}
            </option>
          ))}
        </Select>
      </div>
      {/* Durum değişince gereken alanlar da değişir; form baştan kurulur. */}
      <SchemaForm
        key={status}
        schema={changeChequeStatusSchema}
        defaultValues={{
          status,
          transactionDate: today(),
          treasuryAccountId: needsAccount ? (accounts[0]?.id ?? '') : null,
          endorsedToCounterpartyId: needsCard ? (others[0]?.id ?? '') : null,
          version: cheque.version,
          overrideReason: null,
        }}
        fields={fields}
        submitLabel={t('apply')}
        onSubmit={async (values) => {
          await write('POST', `/companies/${company.id}/cheques/${cheque.id}/status`, values);
          await refresh();
          onClose();
        }}
      />
    </>
  );
}
