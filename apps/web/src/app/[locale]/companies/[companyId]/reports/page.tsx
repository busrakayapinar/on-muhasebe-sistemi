'use client';

import {
  canReadReport,
  type Company,
  hasPermission,
  REPORT_PERIODS,
  REPORT_TYPES,
  reportQuerySchema,
  reportSchema,
  type ReportPeriod,
  type ReportType,
} from '@on-muhasebe/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { CompanyScreen } from '@/components/company-screen';
import { ErrorAlert } from '@/components/error-alert';
import { PageHeader } from '@/components/page-header';
import { LoadError, Loading } from '@/components/states';
import { Alert, Input, Select } from '@/components/ui/form-controls';
import { ApiRequestError, read } from '@/lib/api';
import { today } from '@/lib/format';
import { ReportExports } from './report-exports';
import { ReportView } from './report-view';

export default function ReportsPage() {
  return <CompanyScreen>{(company) => <Reports company={company} />}</CompanyScreen>;
}

function Reports({ company }: { company: Company }) {
  const t = useTranslations('Reports');
  const locale = useLocale();
  const types = REPORT_TYPES.filter((type) => canReadReport(company.role, type));
  const [type, setType] = useState<ReportType>(types[0] ?? 'AGING');
  const [groupBy, setGroupBy] = useState<ReportPeriod>('MONTH');
  const [range, setRange] = useState(() => ({
    dateFrom: `${today().slice(0, 4)}-01-01`,
    dateTo: today(),
  }));
  const filters = { type, groupBy, locale, ...range };
  const parsed = reportQuerySchema.safeParse(filters);
  const tooManyColumns =
    !parsed.success && parsed.error.issues.every(({ path }) => path[0] === 'groupBy');
  const report = useQuery({
    queryKey: ['report', company.id, filters],
    queryFn: () =>
      read(
        `/companies/${company.id}/reports?${new URLSearchParams(filters).toString()}`,
        reportSchema,
      ),
    enabled: parsed.success,
    // Tarih değişirken eski tablo kalır; başka türün tablosu gösterilmez.
    placeholderData: (previous) =>
      previous?.type === type ? keepPreviousData(previous) : undefined,
  });
  const dates = type === 'AGING' ? (['dateTo'] as const) : (['dateFrom', 'dateTo'] as const);
  return (
    <section className="space-y-6">
      <PageHeader title={t('title')} description={t('description')} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="block text-muted-foreground">{t('type')}</span>
          <Select
            className="w-64"
            value={type}
            onChange={(event) => setType(event.target.value as ReportType)}
          >
            {types.map((item) => (
              <option key={item} value={item}>
                {t(item)}
              </option>
            ))}
          </Select>
        </label>
        {dates.map((name) => (
          <label key={name} className="space-y-1 text-sm">
            <span className="block text-muted-foreground">
              {t(type === 'AGING' ? 'asOf' : name)}
            </span>
            <Input
              type="date"
              className="w-44"
              value={range[name]}
              onChange={(event) => setRange({ ...range, [name]: event.target.value })}
            />
          </label>
        ))}
        {type === 'INCOME_EXPENSE' && (
          <label className="space-y-1 text-sm">
            <span className="block text-muted-foreground">{t('groupBy')}</span>
            <Select
              className="w-40"
              value={groupBy}
              onChange={(event) => setGroupBy(event.target.value as ReportPeriod)}
            >
              {REPORT_PERIODS.map((item) => (
                <option key={item} value={item}>
                  {t(item)}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>
      {!parsed.success ? (
        <Alert tone="warning">{t(tooManyColumns ? 'tooManyColumns' : 'rangeError')}</Alert>
      ) : report.error instanceof ApiRequestError && report.error.answered ? (
        <ErrorAlert error={report.error} />
      ) : report.isError ? (
        <LoadError onRetry={() => void report.refetch()} />
      ) : !report.data ? (
        <Loading />
      ) : (
        <ReportView report={report.data} />
      )}
      {hasPermission(company.role, 'report.export') && (
        <ReportExports company={company} filters={parsed.success ? parsed.data : null} />
      )}
    </section>
  );
}
