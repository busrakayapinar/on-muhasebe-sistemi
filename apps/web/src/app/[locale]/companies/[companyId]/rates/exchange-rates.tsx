'use client';

import {
  type Company,
  CURRENCIES,
  exchangeRateListSchema,
  hasPermission,
  type ImportedRates,
  importedRatesSchema,
  importExchangeRatesSchema,
  setExchangeRateSchema,
} from '@on-muhasebe/shared';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Pagination } from '@/components/pagination';
import { SchemaForm } from '@/components/schema-form';
import { LoadError, Loading } from '@/components/states';
import { Alert } from '@/components/ui/form-controls';
import { read, write } from '@/lib/api';
import { decimalInput, formatDay, formatDecimal, parseDecimal, today } from '@/lib/format';

const PAGE_SIZE = 30;

export function ExchangeRates({ company }: { company: Company }) {
  const t = useTranslations('Rates');
  const locale = useLocale();
  const client = useQueryClient();
  const path = `/companies/${company.id}/exchange-rates`;
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ImportedRates>();
  const rates = useQuery({
    queryKey: ['exchange-rates', company.id, page],
    queryFn: () => read(`${path}?page=${page}&pageSize=${PAGE_SIZE}`, exchangeRateListSchema),
    placeholderData: keepPreviousData,
  });
  const refresh = () => client.invalidateQueries({ queryKey: ['exchange-rates', company.id] });
  const canManage = hasPermission(company.role, 'tax.manage');
  const foreign = CURRENCIES.filter((code) => code !== company.baseCurrency);
  const cell = 'px-4 py-3';

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{t('fxTitle')}</h2>
        <p className="mt-1 text-muted-foreground">
          {t('fxDescription', { currency: company.baseCurrency })}
        </p>
      </div>
      {canManage && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {company.baseCurrency === 'TRY' && (
            <div className="space-y-4 rounded-lg border bg-card p-6">
              <h3 className="font-semibold">{t('import')}</h3>
              <p className="text-sm text-muted-foreground">{t('importDescription')}</p>
              <SchemaForm
                schema={importExchangeRatesSchema}
                defaultValues={{ date: today() }}
                fields={[{ name: 'date', type: 'date' }]}
                submitLabel={t('import')}
                onSubmit={async (values) => {
                  setResult(undefined);
                  setResult(
                    await write('POST', `${path}/tcmb-import`, values, importedRatesSchema),
                  );
                  await refresh();
                }}
              />
              {result && (
                <Alert tone="info">
                  {result.imported.length > 0 &&
                    t('imported', {
                      date: formatDay(result.rateDate, locale),
                      codes: result.imported.join(', '),
                    })}{' '}
                  {result.keptManual.length > 0 &&
                    t('keptManual', { codes: result.keptManual.join(', ') })}
                </Alert>
              )}
            </div>
          )}
          <div className="space-y-4 rounded-lg border bg-card p-6">
            <h3 className="font-semibold">{t('manual')}</h3>
            <p className="text-sm text-muted-foreground">{t('manualNote')}</p>
            <SchemaForm
              schema={setExchangeRateSchema}
              defaultValues={{ currency: foreign[0], rate: '', rateDate: today() }}
              fields={[
                { name: 'currency', options: foreign.map((value) => ({ value, label: value })) },
                {
                  name: 'rate',
                  label: 'exchangeRate',
                  inputMode: 'decimal',
                  codec: {
                    format: (value) =>
                      typeof value === 'string' ? decimalInput(value, locale) : '',
                    parse: (text) => parseDecimal(text, locale, { grouping: false }),
                  },
                },
                { name: 'rateDate', type: 'date' },
              ]}
              resetOnSuccess
              submitLabel={t('saveRate')}
              onSubmit={async (values) => {
                await write('POST', path, values);
                await refresh();
              }}
            />
          </div>
        </div>
      )}
      {rates.isError ? (
        <LoadError onRetry={() => void rates.refetch()} />
      ) : !rates.data ? (
        <Loading />
      ) : rates.data.data.length === 0 ? (
        <p>{canManage ? t('empty') : t('emptyReadOnly')}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className={`${cell} font-medium`}>{t('date')}</th>
                  <th className={`${cell} font-medium`}>{t('currency')}</th>
                  <th className={`${cell} text-right font-medium`}>{company.baseCurrency}</th>
                  <th className={`${cell} font-medium`}>{t('source')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rates.data.data.map((rate) => (
                  <tr key={rate.id}>
                    <td className={`${cell} whitespace-nowrap`}>
                      {formatDay(rate.rateDate, locale)}
                    </td>
                    <td className={cell}>{rate.baseCurrency}</td>
                    <td className={`${cell} text-right tabular-nums`}>
                      {formatDecimal(rate.rate, locale, 4)}
                    </td>
                    <td className={cell}>{t(rate.source)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalPages={rates.data.page.totalPages} onChange={setPage} />
        </>
      )}
    </section>
  );
}
