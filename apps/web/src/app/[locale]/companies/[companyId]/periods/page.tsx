'use client';

import {
  type Company,
  type FiscalPeriod,
  fiscalPeriodListSchema,
  hasPermission,
} from '@on-muhasebe/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ConfirmButton } from '@/components/confirm-button';
import { ErrorAlert } from '@/components/error-alert';
import { LoadError, Loading } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { read, write } from '@/lib/api';
import { today } from '@/lib/format';

const YEARS_BACK = 5;

export default function PeriodsPage() {
  return <CompanyScreen>{(company) => <Periods company={company} />}</CompanyScreen>;
}

function Periods({ company }: { company: Company }) {
  const t = useTranslations('Periods');
  const locale = useLocale();
  const client = useQueryClient();
  const currentMonth = today().slice(0, 'YYYY-MM'.length);
  const currentYear = Number(currentMonth.slice(0, 'YYYY'.length));
  const [year, setYear] = useState(currentYear);
  const base = `/companies/${company.id}/fiscal-periods`;
  const key = ['periods', company.id, year];
  const periods = useQuery({
    queryKey: key,
    queryFn: async () => (await read(`${base}?year=${year}`, fiscalPeriodListSchema)).data,
  });
  const change = useMutation({
    mutationFn: (input: { action: 'soft-close' | 'reopen' | 'lock'; month: number | null }) =>
      write(
        'POST',
        `${base}/${input.action}`,
        { year, month: input.month },
        fiscalPeriodListSchema,
      ),
    onSuccess: ({ data }) => client.setQueryData(key, data),
  });
  const canClose = hasPermission(company.role, 'period.soft_close');
  const canLock = hasPermission(company.role, 'period.lock');
  const label = ({ month }: FiscalPeriod) =>
    new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      Date.UTC(year, month - 1),
    );
  const ended = ({ month }: FiscalPeriod) =>
    `${year}-${String(month).padStart(2, '0')}` < currentMonth;

  return (
    <section className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">{t('title')}</h1>
        <p className="mt-1 text-muted-foreground">{t('description')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Select
          aria-label={t('year')}
          className="w-32"
          value={year}
          onChange={(event) => setYear(Number(event.target.value))}
        >
          {Array.from({ length: YEARS_BACK + 2 }, (_, index) => currentYear + 1 - index).map(
            (value) => (
              <option key={value}>{value}</option>
            ),
          )}
        </Select>
        {canClose && periods.data?.some(({ status }) => status === 'OPEN') && (
          <ConfirmButton
            label={t('closeYear')}
            question={t('closeYearConfirm', { year: String(year) })}
            disabled={change.isPending}
            onConfirm={() => change.mutate({ action: 'soft-close', month: null })}
          />
        )}
      </div>
      <ErrorAlert error={change.error} />
      {periods.isError ? (
        <LoadError onRetry={() => void periods.refetch()} />
      ) : !periods.data ? (
        <Loading />
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {periods.data.map((period) => (
            <li key={period.month} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="min-w-36 flex-1 font-medium">{label(period)}</span>
              <span className="w-20 text-sm">{t(period.status)}</span>
              <div className="flex min-h-9 flex-wrap gap-2 sm:w-56 sm:justify-end">
                {canClose && period.status !== 'LOCKED' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={change.isPending}
                    onClick={() =>
                      change.mutate({
                        action: period.status === 'OPEN' ? 'soft-close' : 'reopen',
                        month: period.month,
                      })
                    }
                  >
                    {period.status === 'OPEN' ? t('softClose') : t('reopen')}
                  </Button>
                )}
                {canLock && period.status !== 'LOCKED' && ended(period) && (
                  <ConfirmButton
                    label={t('lock')}
                    question={t('lockConfirm', { period: label(period) })}
                    disabled={change.isPending}
                    onConfirm={() => change.mutate({ action: 'lock', month: period.month })}
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
