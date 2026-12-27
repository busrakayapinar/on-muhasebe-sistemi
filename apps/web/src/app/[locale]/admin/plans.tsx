'use client';

import {
  type PlatformPlan,
  platformPlanListSchema,
  platformPlanSchema,
  updatePlanSchema,
} from '@on-muhasebe/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { cell, headCell, numberCell, numberHead, Table } from '@/components/ui/table';
import { read, write } from '@/lib/api';
import { decimalInput, formatBytes, formatMoney, parseDecimal } from '@/lib/format';
import { PLATFORM_KEY, quiet } from './queries';

const GIGABYTE = 1024 ** 3;
const schema = updatePlanSchema.omit({ version: true });
const whole = (text: string) => (/^\d{1,9}$/.test(text.trim()) ? Number(text) : Number.NaN);
const count = { format: (value: unknown) => String(value ?? ''), parse: whole };
const gigabytes = {
  format: (value: unknown) => String(Math.round(Number(value) / GIGABYTE)),
  parse: (text: string) => whole(text) * GIGABYTE,
};

export function Plans() {
  const t = useTranslations('Admin');
  const names = useTranslations('PlanNames');
  const locale = useLocale();
  const client = useQueryClient();
  const [editing, setEditing] = useState<PlatformPlan>();
  const key = [...PLATFORM_KEY, 'plans'];
  const plans = useQuery({
    ...quiet,
    queryKey: key,
    queryFn: async () => (await read('/platform/plans', platformPlanListSchema)).data,
  });
  if (plans.isError) return <LoadError onRetry={() => void plans.refetch()} />;
  if (!plans.data) return <Loading />;
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  const price = {
    format: (value: unknown) => (typeof value === 'string' ? decimalInput(value, locale) : ''),
    parse: (text: string) => (text.trim() ? parseDecimal(text, locale) : null),
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('plansNote')}</p>
      <Table label={t('tabs.plans')}>
        <thead>
          <tr>
            <th className={headCell}>{t('plan')}</th>
            <th className={numberHead}>{t('companyLimit')}</th>
            <th className={numberHead}>{t('userLimit')}</th>
            <th className={numberHead}>{t('ocrLimit')}</th>
            <th className={numberHead}>{t('storage')}</th>
            <th className={numberHead}>{t('price')}</th>
            <th className={headCell}>
              <span className="sr-only">{t('edit')}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {plans.data.map((plan) => (
            <tr key={plan.code}>
              <td className={cell}>{names(plan.code)}</td>
              <td className={numberCell}>{number(plan.companyLimit)}</td>
              <td className={numberCell}>{number(plan.userLimit)}</td>
              <td className={numberCell}>{number(plan.monthlyOcrLimit)}</td>
              <td className={numberCell}>{formatBytes(plan.storageLimitBytes, locale)}</td>
              <td className={numberCell}>
                {plan.monthlyPrice ? formatMoney(plan.monthlyPrice, plan.currency, locale) : '—'}
              </td>
              <td className={cell}>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t('editPlan', { plan: names(plan.code) })}
                  onClick={() => setEditing(plan)}
                >
                  {t('edit')}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      {editing && (
        <Dialog
          title={t('editPlan', { plan: names(editing.code) })}
          onClose={() => setEditing(undefined)}
        >
          <SchemaForm
            schema={schema}
            defaultValues={{
              companyLimit: editing.companyLimit,
              userLimit: editing.userLimit,
              monthlyOcrLimit: editing.monthlyOcrLimit,
              storageLimitBytes: editing.storageLimitBytes,
              monthlyPrice: editing.monthlyPrice,
              providerPlanRef: editing.providerPlanRef,
            }}
            fields={[
              { name: 'companyLimit', inputMode: 'numeric', codec: count },
              { name: 'userLimit', inputMode: 'numeric', codec: count },
              { name: 'monthlyOcrLimit', inputMode: 'numeric', codec: count },
              { name: 'storageLimitBytes', inputMode: 'numeric', codec: gigabytes },
              {
                name: 'monthlyPrice',
                hint: 'monthlyPriceHint',
                inputMode: 'decimal',
                codec: price,
              },
              { name: 'providerPlanRef', hint: 'providerPlanRefHint', optional: true },
            ]}
            submitLabel={t('save')}
            onSubmit={async (values) => {
              const body = { ...values, version: editing.version };
              await write('PATCH', `/platform/plans/${editing.code}`, body, platformPlanSchema);
              await client.invalidateQueries({ queryKey: key });
              setEditing(undefined);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}
