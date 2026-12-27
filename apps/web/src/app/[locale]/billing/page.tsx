'use client';

import { type BillingOverview, billingOverviewSchema, type Me } from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { RequireSession } from '@/components/require-session';
import { Section } from '@/components/section';
import { LoadError, Loading } from '@/components/states';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Alert } from '@/components/ui/form-controls';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { useRouter } from '@/i18n/navigation';
import { read, write } from '@/lib/api';
import { formatBytes, formatMoment, formatMoney } from '@/lib/format';
import { isTenantOwner } from '@/lib/session';
import { Plans } from './plans';
import { TenantExports } from './tenant-exports';

const TONES: Record<BillingOverview['status'], BadgeTone> = {
  TRIAL: 'neutral',
  ACTIVE: 'income',
  PAST_DUE: 'warning',
  CANCELED: 'neutral',
};

export default function BillingPage() {
  const t = useTranslations('Billing');
  return (
    <RequireSession>
      {(me) =>
        isTenantOwner(me) ? <Billing me={me} /> : <Alert tone="info">{t('ownersOnly')}</Alert>
      }
    </RequireSession>
  );
}

function Billing({ me }: { me: Me }) {
  const t = useTranslations('Billing');
  const client = useQueryClient();
  const router = useRouter();
  const key = ['billing', me.activeTenantId];
  // Ödeme bildirimi formdan sonra gelir; plan etkinleşene kadar sayfa kendini yeniler.
  const [waiting, setWaiting] = useState(false);
  const billing = useQuery({
    queryKey: key,
    queryFn: () => read('/billing', billingOverviewSchema),
    refetchInterval: ({ state }) => (waiting && state.data?.status !== 'ACTIVE' ? 3000 : false),
  });
  const complete = useMutation({
    mutationFn: (id: string) => write('POST', `/billing/checkouts/${id}/complete`),
    onSuccess: () => setWaiting(true),
  });
  const cancel = useMutation({
    mutationFn: () => write('POST', '/billing/cancel'),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  const { mutate } = complete;
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('checkout');
    if (!id) return;
    router.replace('/billing');
    mutate(id);
  }, [mutate, router]);

  if (billing.isError) return <LoadError onRetry={() => void billing.refetch()} />;
  if (!billing.data) return <Loading />;
  const { data } = billing;
  return (
    <div className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      <ErrorAlert error={complete.error} />
      {waiting && (
        <Alert tone={data.status === 'ACTIVE' ? 'success' : 'info'}>
          {data.status === 'ACTIVE' ? t('activated') : t('waiting')}
        </Alert>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <Summary data={data}>
          <ErrorAlert error={cancel.error} />
          {data.renews && (
            <ConfirmButton
              label={t('cancel')}
              question={t('cancelConfirm')}
              disabled={cancel.isPending}
              onConfirm={() => cancel.mutate()}
            />
          )}
        </Summary>
        <UsageList data={data} />
      </div>
      <Plans data={data} onDone={() => client.invalidateQueries({ queryKey: key })} />
      <Payments data={data} />
      <TenantExports tenantId={me.activeTenantId} />
    </div>
  );
}

function Summary({ data, children }: { data: BillingOverview; children: React.ReactNode }) {
  const t = useTranslations('Billing');
  const names = useTranslations('PlanNames');
  const status = useTranslations('SubscriptionStatus');
  const locale = useLocale();
  const ended = data.planCode !== data.effectivePlanCode;
  const date = formatMoment(data.periodEnd, locale);
  return (
    <Section
      title={t('current')}
      action={<Badge tone={TONES[data.status]}>{status(data.status)}</Badge>}
    >
      <p className="text-2xl font-semibold">{names(data.effectivePlanCode)}</p>
      <p className="text-sm text-muted-foreground">
        {ended
          ? t('ended', { plan: names(data.planCode), date })
          : data.status === 'PAST_DUE'
            ? t('pastDue')
            : data.renews
              ? t('renews', { date })
              : t('ends', { date })}
      </p>
      {children}
    </Section>
  );
}

function UsageList({ data }: { data: BillingOverview }) {
  const t = useTranslations('Billing');
  const metrics = useTranslations('QuotaMetrics');
  const locale = useLocale();
  return (
    <Section title={t('usage')}>
      <ul className="space-y-4">
        {data.usage.map(({ metric, used, limit }) => {
          const show = (value: number) =>
            metric === 'storage'
              ? formatBytes(value, locale)
              : new Intl.NumberFormat(locale).format(value);
          const full = used >= limit;
          return (
            <li key={metric} className="space-y-1.5">
              <div className="flex justify-between gap-3 text-sm">
                <span>{metrics(metric)}</span>
                <span className={full ? 'font-medium text-warning' : 'text-muted-foreground'}>
                  {t('usageOf', { used: show(used), limit: show(limit) })}
                </span>
              </div>
              <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className={full ? 'h-full bg-warning' : 'h-full bg-primary'}
                  style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
                />
              </div>
              {full && <p className="text-sm text-warning">{t('limitReached')}</p>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Payments({ data }: { data: BillingOverview }) {
  const t = useTranslations('Billing');
  const names = useTranslations('PlanNames');
  const locale = useLocale();
  if (data.payments.length === 0) return null;
  return (
    <section className="space-y-3">
      <h2 className="section-title">{t('payments')}</h2>
      <Table label={t('payments')}>
        <thead>
          <tr>
            <th className={headCell}>{t('paidAt')}</th>
            <th className={headCell}>{t('plan')}</th>
            <th className={headCell}>{t('period')}</th>
            <th className={numberHead}>{t('amount')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {data.payments.map((payment) => (
            <tr key={payment.id}>
              <td className={cell}>{formatMoment(payment.createdAt, locale)}</td>
              <td className={cell}>{names(payment.planCode)}</td>
              <td className={cell}>
                {formatMoment(payment.periodStart, locale)} –{' '}
                {formatMoment(payment.periodEnd, locale)}
              </td>
              <td className={numberCell}>
                {formatMoney(payment.amount, payment.currency, locale)}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
