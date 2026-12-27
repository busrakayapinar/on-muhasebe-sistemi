'use client';

import {
  type Company,
  type Dashboard,
  dashboardSchema,
  type Due,
  hasPermission,
  money,
  shiftMonth,
} from '@on-muhasebe/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { DueDays } from '@/components/due-days';
import { PageHeader } from '@/components/page-header';
import { Section } from '@/components/section';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/form-controls';
import { Link } from '@/i18n/navigation';
import { read } from '@/lib/api';
import { formatDay, formatMoney, formatMonth, formatPercent } from '@/lib/format';
import { IncomeChart } from './income-chart';

export default function DashboardPage() {
  return <CompanyScreen>{(company) => <Overview company={company} />}</CompanyScreen>;
}

function Overview({ company }: { company: Company }) {
  const t = useTranslations('Dashboard');
  const [month, setMonth] = useState<string>();
  const base = `/companies/${company.id}`;
  const query = useQuery({
    queryKey: ['dashboard', company.id, month ?? 'current'],
    queryFn: () => read(`${base}/dashboard${month ? `?month=${month}` : ''}`, dashboardSchema),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  return (
    <div className="space-y-5">
      <PageHeader
        title={t('title')}
        actions={
          hasPermission(company.role, 'journal.draft') && (
            <>
              <Button asChild>
                <Link href={`${base}/documents?new=OUTGOING`}>
                  <Plus aria-hidden />
                  {t('addIncome')}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`${base}/documents?new=INCOMING`}>
                  <Minus aria-hidden />
                  {t('addExpense')}
                </Link>
              </Button>
            </>
          )
        }
      />
      {query.isError ? (
        <LoadError onRetry={() => void query.refetch()} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {data.draftCount > 0 && (
            <Alert tone="warning">
              {t('drafts', { count: data.draftCount })}{' '}
              <Link className="font-medium underline underline-offset-4" href={`${base}/journal`}>
                {t('openDrafts')}
              </Link>
            </Alert>
          )}
          <MonthPicker
            month={data.month}
            latest={data.today.slice(0, 7)}
            busy={query.isPlaceholderData}
            onChange={setMonth}
          />
          <Tiles data={data} base={base} />
          <div className="grid gap-5 lg:grid-cols-2">
            {data.performance && (
              <IncomeChart months={data.performance.months} currency={data.currency} />
            )}
            {data.performance && (
              <Categories rows={data.performance.categories} currency={data.currency} />
            )}
            <Upcoming due={data.due} base={base} />
          </div>
        </>
      )}
    </div>
  );
}

function MonthPicker(props: {
  month: string;
  latest: string;
  busy: boolean;
  onChange: (month: string) => void;
}) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  return (
    <div role="group" aria-label={t('month')} className="flex items-center gap-1">
      <Button
        size="icon"
        variant="ghost"
        aria-label={t('previousMonth')}
        disabled={props.busy || props.month <= '2000-01'}
        onClick={() => props.onChange(shiftMonth(props.month, -1))}
      >
        <ChevronLeft aria-hidden />
      </Button>
      <span aria-live="polite" className="min-w-32 text-center font-medium">
        {formatMonth(props.month, locale)}
      </span>
      <Button
        size="icon"
        variant="ghost"
        aria-label={t('nextMonth')}
        disabled={props.busy || props.month >= props.latest}
        onClick={() => props.onChange(shiftMonth(props.month, 1))}
      >
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}

function Tiles({ data, base }: { data: Dashboard; base: string }) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const { cash, currency } = data;
  const show = (value: string) => formatMoney(value, currency, locale);
  const foreign = cash.byCurrency.filter(
    (item) => item.currency !== currency && !money(item.total).isZero(),
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Tile label={t('cash')} value={show(cash.total)} href={`${base}/treasury`}>
        {foreign.length > 0 && (
          <p>
            {t('including', {
              amounts: foreign
                .map((item) => formatMoney(item.total, item.currency, locale))
                .join(' · '),
            })}
          </p>
        )}
      </Tile>
      <Tile
        label={t('flow', { month: formatMonth(data.month, locale) })}
        value={show(money(cash.monthIn).minus(cash.monthOut).toFixed(2))}
      >
        <Flow label={t('month')} incoming={show(cash.monthIn)} outgoing={show(cash.monthOut)} />
        <Flow label={t('today')} incoming={show(cash.todayIn)} outgoing={show(cash.todayOut)} />
      </Tile>
      <Tile label={t('receivable')} value={show(data.receivable)} href={`${base}/due`}>
        <Late due={data.due} bucket="OVERDUE_RECEIVABLE" balance={data.receivable} />
      </Tile>
      <Tile label={t('payable')} value={show(data.payable)} href={`${base}/due`}>
        <Late due={data.due} bucket="OVERDUE_PAYABLE" balance={data.payable} />
      </Tile>
    </div>
  );
}

function Tile(props: { label: string; value: string; href?: string; children?: ReactNode }) {
  return (
    <div className="panel min-w-0 space-y-1.5 p-4">
      <h2 className="text-sm text-muted-foreground">
        {props.href ? (
          <Link
            href={props.href}
            className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {props.label}
          </Link>
        ) : (
          props.label
        )}
      </h2>
      <p className="text-xl font-semibold tracking-tight break-words">{props.value}</p>
      <div className="space-y-0.5 text-xs text-muted-foreground tabular-nums">{props.children}</div>
    </div>
  );
}

function Flow(props: { label: string; incoming: string; outgoing: string }) {
  const t = useTranslations('Dashboard');
  return (
    <p>
      {props.label}:{' '}
      <span className="whitespace-nowrap text-income">{t('in', { amount: props.incoming })}</span>
      {' · '}
      <span className="whitespace-nowrap text-expense">{t('out', { amount: props.outgoing })}</span>
    </p>
  );
}

function Late(props: {
  due: Due;
  bucket: 'OVERDUE_RECEIVABLE' | 'OVERDUE_PAYABLE';
  balance: string;
}) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const total = props.due.totals.find(({ bucket }) => bucket === props.bucket);
  if (!total?.count) return <p>{t('noLate')}</p>;
  return (
    <>
      <p className="text-destructive">
        {t('lateTotal', { amount: formatMoney(total.total, props.due.currency, locale) })}
      </p>
      {money(total.total).gt(props.balance) && <p>{t('advance')}</p>}
    </>
  );
}

const MAX_CATEGORIES = 8;

function Categories(props: {
  rows: NonNullable<Dashboard['performance']>['categories'];
  currency: string;
}) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const [all, setAll] = useState(false);
  const rows = all ? props.rows : props.rows.slice(0, MAX_CATEGORIES);
  const largest = props.rows.reduce(
    (a, { amount }) => (a.lt(amount) ? money(amount) : a),
    money('0'),
  );
  return (
    <Section title={t('spending')}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('noSpending')}</p>
      ) : (
        <ul className="space-y-4 text-sm">
          {rows.map((row) => (
            <li key={row.accountId} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words">{row.name}</span>
                <span className="font-medium whitespace-nowrap tabular-nums">
                  {formatMoney(row.amount, props.currency, locale)}
                </span>
              </div>
              <div aria-hidden className="h-2 rounded-r-sm bg-muted">
                <div
                  className="h-full rounded-r-sm bg-chart-expense"
                  style={{
                    width: largest.isZero()
                      ? 0
                      : `${Math.max(0, money(row.amount).div(largest).times(100).toNumber())}%`,
                  }}
                />
              </div>
              <Change value={row.change} />
            </li>
          ))}
        </ul>
      )}
      {props.rows.length > MAX_CATEGORIES && (
        <Button size="sm" variant="outline" aria-expanded={all} onClick={() => setAll(!all)}>
          {t(all ? 'showLess' : 'showAll', { count: props.rows.length })}
        </Button>
      )}
    </Section>
  );
}

function Change({ value }: { value: string | null }) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  if (value === null) return <p className="text-xs text-muted-foreground">{t('noPrevious')}</p>;
  const amount = money(value);
  if (amount.isZero()) return <p className="text-xs text-muted-foreground">{t('unchanged')}</p>;
  const up = amount.gt(0);
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <p className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
      <Icon aria-hidden className="size-3.5" />
      {t(up ? 'increased' : 'decreased', {
        percent: formatPercent(amount.abs().toFixed(1), locale),
      })}
    </p>
  );
}

function Upcoming({ due, base }: { due: Due; base: string }) {
  const t = useTranslations('Dashboard');
  const labels = useTranslations('Due');
  const locale = useLocale();
  const items = [...due.items].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 6);
  return (
    <Section
      title={t('upcoming')}
      action={
        <Link className="row-link text-sm" href={`${base}/due`}>
          {t('seeAll')}
        </Link>
      }
    >
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels('empty')}</p>
      ) : (
        <ul className="divide-y text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="font-medium break-words">{item.counterpartyName}</p>
                <p className="text-muted-foreground">{labels(`short.${item.bucket}`)}</p>
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p className="font-medium">{formatMoney(item.openAmount, item.currency, locale)}</p>
                <p className="text-muted-foreground">{formatDay(item.dueDate, locale)}</p>
                <DueDays daysLate={item.daysLate} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
