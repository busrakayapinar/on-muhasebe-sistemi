'use client';

import { type Dashboard, money } from '@on-muhasebe/shared';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Section } from '@/components/section';
import { Button } from '@/components/ui/button';
import { cell, headCell, numberCell, numberHead } from '@/components/ui/table';
import { axisTicks, barSpan } from '@/lib/chart';
import { formatCompact, formatMoney, formatMonth } from '@/lib/format';
import { cn } from '@/lib/utils';

type Months = NonNullable<Dashboard['performance']>['months'];
const SERIES = [
  { key: 'income', color: 'bg-chart-income' },
  { key: 'expense', color: 'bg-chart-expense' },
] as const;

export function IncomeChart({ months, currency }: { months: Months; currency: string }) {
  const t = useTranslations('Dashboard');
  const [asTable, setAsTable] = useState(false);
  return (
    <Section
      title={t('monthly')}
      className="lg:col-span-2"
      action={
        <Button
          size="sm"
          variant="outline"
          aria-pressed={asTable}
          onClick={() => setAsTable(!asTable)}
        >
          {t('showTable')}
        </Button>
      }
    >
      {asTable ? (
        <MonthTable months={months} currency={currency} />
      ) : (
        <Chart months={months} currency={currency} />
      )}
    </Section>
  );
}

function Chart({ months, currency }: { months: Months; currency: string }) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const [active, setActive] = useState<number>();
  const ticks = axisTicks(months.flatMap(({ income, expense }) => [income, expense]));
  const shown = active === undefined ? undefined : months[active];
  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap gap-4 text-sm">
        {SERIES.map(({ key, color }) => (
          <li key={key} className="flex items-center gap-2">
            <span aria-hidden className={cn('size-3 rounded-xs', color)} />
            {t(key)}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <div aria-hidden className="relative h-56 w-14 shrink-0 text-xs text-muted-foreground">
          {ticks.map(({ value, position }) => (
            <span
              key={value}
              className="absolute right-0 translate-y-1/2 tabular-nums"
              style={{ bottom: `${position}%` }}
            >
              {formatCompact(value, locale)}
            </span>
          ))}
        </div>
        <div className="relative h-56 min-w-0 flex-1" onMouseLeave={() => setActive(undefined)}>
          {ticks.map(({ value, position }) => (
            <div
              key={value}
              className={cn(
                'absolute inset-x-0 border-t',
                money(value).isZero() ? 'border-input' : 'border-border',
              )}
              style={{ bottom: `${position}%` }}
            />
          ))}
          <ol className="absolute inset-0 flex">
            {months.map((month, index) => (
              <li key={month.month} className="min-w-0 flex-1">
                {/* Odak ve üzerine gelme aynı ayrıntıyı açar; dokunma alanı bütün sütundur. */}
                <button
                  type="button"
                  aria-label={`${formatMonth(month.month, locale)}: ${SERIES.map(
                    ({ key }) => `${t(key)} ${formatMoney(month[key], currency, locale)}`,
                  ).join(', ')}`}
                  className="relative flex size-full justify-center gap-0.5 rounded-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                  onMouseEnter={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(undefined)}
                  onClick={() => setActive(index)}
                >
                  {SERIES.map(({ key, color }) => {
                    const { bottom, height, negative } = barSpan(month[key], ticks);
                    return (
                      <span key={key} aria-hidden className="relative h-full w-[28%] max-w-6">
                        <span
                          className={cn(
                            'absolute inset-x-0',
                            negative ? 'rounded-b-sm' : 'rounded-t-sm',
                            color,
                          )}
                          style={{ bottom: `${bottom}%`, height: `${height}%` }}
                        />
                      </span>
                    );
                  })}
                </button>
              </li>
            ))}
          </ol>
          {shown && active !== undefined && (
            <div
              aria-hidden
              className={cn(
                'pointer-events-none absolute top-0 z-10 rounded-md border bg-card px-3 py-2 text-xs whitespace-nowrap shadow-md',
                active < months.length / 2 ? 'right-0' : 'left-0',
              )}
            >
              <p className="font-medium">{formatMonth(shown.month, locale)}</p>
              {SERIES.map(({ key, color }) => (
                <p key={key} className="mt-1 flex items-center gap-2">
                  <span className={cn('size-2.5 rounded-xs', color)} />
                  {t(key)}
                  <span className="ml-auto pl-3 font-medium tabular-nums">
                    {formatMoney(shown[key], currency, locale)}
                  </span>
                </p>
              ))}
            </div>
          )}
        </div>
      </div>
      <ol aria-hidden className="ml-16 flex text-center text-xs text-muted-foreground">
        {months.map(({ month }) => (
          <li key={month} className="min-w-0 flex-1">
            {formatMonth(month, locale, 'short')}
          </li>
        ))}
      </ol>
    </div>
  );
}

function MonthTable({ months, currency }: { months: Months; currency: string }) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  return (
    <div
      role="region"
      aria-label={t('monthly')}
      tabIndex={0}
      className="relative overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">
            <th className={headCell}>{t('month')}</th>
            <th className={numberHead}>{t('income')}</th>
            <th className={numberHead}>{t('expense')}</th>
            <th className={numberHead}>{t('difference')}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {months.map(({ month, income, expense }) => (
            <tr key={month}>
              <td className={`${cell} whitespace-nowrap`}>{formatMonth(month, locale)}</td>
              <td className={numberCell}>{formatMoney(income, currency, locale)}</td>
              <td className={numberCell}>{formatMoney(expense, currency, locale)}</td>
              <td className={numberCell}>
                {formatMoney(money(income).minus(expense).toFixed(2), currency, locale)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
