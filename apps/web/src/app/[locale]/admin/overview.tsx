'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Section } from '@/components/section';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { overviewQuery } from './queries';

export function Overview() {
  const t = useTranslations('Admin');
  const queues = useTranslations('QueueNames');
  const status = useTranslations('SubscriptionStatus');
  const locale = useLocale();
  const { data, refetch, isFetching } = useQuery(overviewQuery);
  if (!data) return null;
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const { errors } = data;
  const rate = errors && errors.requests > 0 ? errors.serverErrors / errors.requests : 0;
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  const stats = [
    [t('activeTenants'), number(data.tenants.active)],
    [t('suspendedTenants'), number(data.tenants.suspended)],
    ...data.subscriptions.map((row) => [
      t('subscriptions', { status: status(row.status) }),
      number(row.total),
    ]),
  ];
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button size="sm" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
          {t('refresh')}
        </Button>
      </div>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="panel p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Section title={t('errors')}>
        {errors ? (
          <dl className="grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-muted-foreground">{t('requests')}</dt>
              <dd className="text-xl tabular-nums">{number(errors.requests)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t('serverErrors')}</dt>
              <dd className="text-xl tabular-nums">
                {number(errors.serverErrors)} ({percent.format(rate)})
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t('rejectedWebhooks')}</dt>
              <dd className="text-xl tabular-nums">{number(errors.rejectedWebhooks)}</dd>
            </div>
          </dl>
        ) : (
          <p>{t('unavailable')}</p>
        )}
      </Section>
      <section className="space-y-3">
        <h2 className="section-title">{t('queues')}</h2>
        <Table label={t('queues')}>
          <thead>
            <tr>
              <th className={headCell}>{t('queue')}</th>
              <th className={numberHead}>{t('waiting')}</th>
              <th className={numberHead}>{t('active')}</th>
              <th className={numberHead}>{t('failed')}</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.queues.map(({ name, counts }) => {
              const key = name as Parameters<typeof queues.has>[0];
              return (
                <tr key={name}>
                  <td className={cell}>{queues.has(key) ? queues(key) : name}</td>
                  {counts ? (
                    <>
                      <td className={numberCell}>{number(counts.waiting)}</td>
                      <td className={numberCell}>{number(counts.active)}</td>
                      <td className={numberCell}>
                        {counts.failed > 0 ? (
                          <Badge tone="expense">{number(counts.failed)}</Badge>
                        ) : (
                          number(0)
                        )}
                      </td>
                    </>
                  ) : (
                    <td className={cell} colSpan={3}>
                      <Badge tone="expense">{t('unavailable')}</Badge>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Table>
      </section>
    </div>
  );
}
