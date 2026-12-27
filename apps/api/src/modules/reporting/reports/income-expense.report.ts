import {
  money,
  percentChange,
  type ReportPeriod,
  reportPeriods,
  toMoneyString,
} from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import { amountOf } from '../reporting.sql';
import { inRange, postedLines, type ReportBuilder } from './report.context';
import { column, sumOf, TableBuilder } from './report.table';

const label = (start: string, groupBy: ReportPeriod): string => {
  const [year = '', month = '01'] = start.split('-');
  if (groupBy === 'YEAR') return year;
  return groupBy === 'QUARTER' ? `${year} Q${Math.ceil(Number(month) / 3)}` : `${month}.${year}`;
};

/** [UZMAN ONAYI] Gelir ve gider, hesap türünün dönem hareketidir; yıl sonu kapanışı ayrılmaz. */
export const incomeExpense: ReportBuilder = async (context) => {
  const { tx, query, text } = context;
  const { rows } = await tx.execute<{
    period: string;
    code: string;
    name: string;
    type: 'REVENUE' | 'EXPENSE';
    balance: string;
  }>(sql`
    SELECT date_trunc(${query.groupBy.toLowerCase()}, e.transaction_date::timestamp)::date::text
        AS period, a.code, a.name, a.type, sum(l.base_debit - l.base_credit) AS balance
    FROM ${postedLines(context)} AND ${inRange(context)} AND a.type IN ('REVENUE', 'EXPENSE')
    GROUP BY 1, a.id ORDER BY a.code`);
  const periods = reportPeriods(query.dateFrom, query.dateTo, query.groupBy);
  const compared = periods.length > 1;
  const table = new TableBuilder(text.titles.INCOME_EXPENSE, [
    column('code', text.code, 'text'),
    column('name', text.name, 'text'),
    ...periods.map((start) => column(start, label(start, query.groupBy))),
    ...(compared ? [column('total', text.total), column('change', text.change, 'percent')] : []),
  ]);
  const extras = (amounts: string[]) =>
    compared ? [sumOf(amounts), percentChange(amounts.at(-1) ?? '0', amounts.at(-2) ?? '0')] : [];
  const group = (type: 'REVENUE' | 'EXPENSE', heading: string, totalLabel: string) => {
    const mine = rows.filter((row) => row.type === type);
    const items: number[] = [];
    table.heading(heading);
    for (const code of new Set(mine.map((row) => row.code))) {
      const own = mine.filter((row) => row.code === code);
      const amounts = periods.map((start) => {
        const balance = own.find((row) => row.period === start)?.balance ?? '0';
        return amountOf(toMoneyString(type === 'REVENUE' ? money(balance).negated() : balance));
      });
      items.push(table.item(code, own[0]?.name ?? '', ...amounts, ...extras(amounts)));
    }
    return table.total([null, totalLabel], items);
  };
  const income = group('REVENUE', text.income, text.incomeTotal);
  const expense = group('EXPENSE', text.expense, text.expenseTotal);
  table.total([null, text.net], [income], [expense]);
  return [table.build()];
};
