'use client';

import {
  type Company,
  type Counterparty,
  counterpartyListSchema,
  hasPermission,
} from '@on-muhasebe/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { Pagination } from '@/components/pagination';
import { EmptyState, LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form-controls';
import { Table } from '@/components/ui/table';
import { Link } from '@/i18n/navigation';
import { write } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { CounterpartyDialog } from './counterparty-dialog';

const SEARCH_DELAY_MS = 250;

export default function CounterpartiesPage() {
  return <CompanyScreen>{(company) => <Counterparties company={company} />}</CompanyScreen>;
}

function useDebounced(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function Counterparties({ company }: { company: Company }) {
  const t = useTranslations('Counterparties');
  const [text, setText] = useState('');
  const [type, setType] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<Counterparty | 'new'>();
  const search = useDebounced(text);
  const filters = { search, type: type || null, includeInactive, page };
  const list = useQuery({
    queryKey: ['counterparties', company.id, filters],
    queryFn: () =>
      write(
        'POST',
        `/companies/${company.id}/counterparties/search`,
        filters,
        counterpartyListSchema,
      ),
    placeholderData: keepPreviousData,
  });
  const canManage = hasPermission(company.role, 'counterparty.manage');
  const filtered = search !== '' || type !== '' || includeInactive;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t('title')}</h1>
        {canManage && (
          <Button onClick={() => setDialog('new')}>
            <Plus aria-hidden />
            {t('add')}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          className="max-w-sm"
          maxLength={100}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setPage(1);
          }}
        />
        <Select
          aria-label={t('filterType')}
          className="w-44"
          value={type}
          onChange={(event) => {
            setType(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t('all')}</option>
          <option value="CUSTOMER">{t('customers')}</option>
          <option value="VENDOR">{t('vendors')}</option>
        </Select>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={includeInactive}
            onChange={(event) => {
              setIncludeInactive(event.target.checked);
              setPage(1);
            }}
          />
          {t('showInactive')}
        </label>
      </div>
      {list.isError ? (
        <LoadError onRetry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : list.data.data.length === 0 ? (
        <EmptyState
          text={filtered ? t('noResults') : `${t('empty')} ${canManage ? t('emptyAction') : ''}`}
        />
      ) : (
        <>
          <CardTable
            rows={list.data.data}
            companyId={company.id}
            currency={company.baseCurrency}
            onOpen={setDialog}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-sm text-muted-foreground">
              {t('count', { count: list.data.page.totalItems })}
            </p>
            <Pagination page={page} totalPages={list.data.page.totalPages} onChange={setPage} />
          </div>
        </>
      )}
      {dialog && (
        <CounterpartyDialog
          key={dialog === 'new' ? 'new' : dialog.id}
          company={company}
          card={dialog === 'new' ? undefined : dialog}
          onClose={() => setDialog(undefined)}
        />
      )}
    </section>
  );
}

function CardTable(props: {
  rows: Counterparty[];
  companyId: string;
  currency: string;
  onOpen: (card: Counterparty) => void;
}) {
  const t = useTranslations('Counterparties');
  const locale = useLocale();
  const cell = 'px-4 py-3 align-top';
  const number = `${cell} text-right tabular-nums whitespace-nowrap`;
  return (
    <Table label={t('title')}>
      <thead>
        <tr className="border-b text-left text-muted-foreground">
          <th className={`${cell} font-medium`}>{t('name')}</th>
          <th className={`${cell} font-medium`}>{t('type')}</th>
          <th className={`${number} font-medium`}>{t('term')}</th>
          <th className={`${number} font-medium`}>{t('riskLimit')}</th>
          <th className={`${number} font-medium`}>{t('balance')}</th>
          <th className={cell}>
            <span className="sr-only">{t('actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {props.rows.map((card) => (
          <tr key={card.id}>
            <td className={`${cell} min-w-48`}>
              <button type="button" className="row-link" onClick={() => props.onOpen(card)}>
                {card.name}
              </button>
              {!card.isActive && (
                <span className="ml-2 text-muted-foreground">({t('inactive')})</span>
              )}
              {card.tags.length > 0 && (
                <ul className="mt-1.5 flex flex-wrap gap-1">
                  {card.tags.map((tag) => (
                    <li key={tag} className="rounded-md bg-secondary px-2 py-0.5 text-xs">
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
            </td>
            <td className={cell}>{t(card.type)}</td>
            <td className={number}>{t('days', { days: card.paymentTermDays })}</td>
            <td className={number}>
              {card.riskLimit === null
                ? t('noLimit')
                : formatMoney(card.riskLimit, props.currency, locale)}
            </td>
            <td className={number}>{formatMoney(card.balance, props.currency, locale)}</td>
            <td className={`${cell} text-right`}>
              <Link
                className="row-link"
                href={`/companies/${props.companyId}/counterparties/${card.id}`}
                aria-label={t('statementOf', { name: card.name })}
              >
                {t('statement')}
              </Link>
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
