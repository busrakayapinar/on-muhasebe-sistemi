'use client';

import {
  type Company,
  hasPermission,
  setTaxRateSchema,
  type TaxRate,
  taxRateListSchema,
} from '@on-muhasebe/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { type FormField, SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { read, write } from '@/lib/api';
import { decimalInput, formatDay, formatPercent, parseDecimal, today } from '@/lib/format';

type RateInput = { code: string; name: string; rate: string; validFrom: string };

export function TaxRates({ company }: { company: Company }) {
  const t = useTranslations('Rates');
  const locale = useLocale();
  const client = useQueryClient();
  const path = `/companies/${company.id}/tax-rates`;
  const key = ['tax-rates', company.id];
  const [editing, setEditing] = useState<TaxRate | 'new'>();
  const rates = useQuery({
    queryKey: key,
    queryFn: async () => (await read(path, taxRateListSchema)).data,
  });
  const canManage = hasPermission(company.role, 'tax.manage');
  const cell = 'px-4 py-3';
  const rateField: FormField<RateInput> = {
    name: 'rate',
    inputMode: 'decimal',
    codec: {
      format: (value) => (typeof value === 'string' ? decimalInput(value, locale) : ''),
      parse: (text) => parseDecimal(text, locale, { grouping: false }),
    },
  };
  const isNew = editing === 'new';

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="text-lg font-semibold">{t('taxTitle')}</h1>
          <p className="mt-1 text-muted-foreground">{t('taxDescription')}</p>
        </div>
        {canManage && (
          <Button variant="outline" onClick={() => setEditing('new')}>
            {t('addTax')}
          </Button>
        )}
      </div>
      {rates.isError ? (
        <LoadError onRetry={() => void rates.refetch()} />
      ) : !rates.data ? (
        <Loading />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className={`${cell} font-medium`}>{t('tax')}</th>
                <th className={`${cell} text-right font-medium`}>{t('rate')}</th>
                <th className={`${cell} font-medium`}>{t('period')}</th>
                <th className={`${cell} font-medium`}>{t('source')}</th>
                {canManage && <th className={cell} />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {rates.data.map((rate) => (
                <tr key={rate.id} className={rate.validTo ? 'text-muted-foreground' : ''}>
                  <td className={`${cell} min-w-56`}>{rate.name}</td>
                  <td className={`${cell} text-right tabular-nums`}>
                    {formatPercent(rate.rate, locale)}
                  </td>
                  <td className={`${cell} whitespace-nowrap`}>
                    {rate.validTo
                      ? t('between', {
                          from: formatDay(rate.validFrom, locale),
                          to: formatDay(rate.validTo, locale),
                        })
                      : t('since', { from: formatDay(rate.validFrom, locale) })}
                  </td>
                  <td className={cell}>{rate.isSystem ? t('system') : t('own')}</td>
                  {canManage && (
                    <td className={`${cell} text-right`}>
                      {!rate.validTo && (
                        <Button size="sm" variant="outline" onClick={() => setEditing(rate)}>
                          {t('changeTax')}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <Dialog title={isNew ? t('addTax') : editing.name} onClose={() => setEditing(undefined)}>
          <SchemaForm<RateInput>
            schema={setTaxRateSchema}
            defaultValues={{
              code: isNew ? '' : editing.code,
              name: isNew ? '' : editing.name,
              rate: isNew ? '' : editing.rate,
              validFrom: today(),
            }}
            fields={[
              ...(isNew
                ? ([
                    { name: 'code', label: 'newTaxCode', hint: 'newTaxCodeHint' },
                    { name: 'name', label: 'taxName' },
                  ] satisfies FormField<RateInput>[])
                : []),
              rateField,
              { name: 'validFrom', type: 'date' },
            ]}
            submitLabel={t('saveTax')}
            onSubmit={async (values) => {
              await write('POST', path, values);
              await client.invalidateQueries({ queryKey: key });
              setEditing(undefined);
            }}
          />
        </Dialog>
      )}
    </section>
  );
}
