import { money, toMoneyString } from '@on-muhasebe/shared';
import { type SQL, sql } from 'drizzle-orm';
import { amountOf } from '../reporting.sql';
import { inRange, postedLines, type RangeContext, type ReportBuilder } from './report.context';
import { column, sumOf, TableBuilder } from './report.table';

const main = sql`split_part(a.code, '.', 1)`;

/** KDV hesaplarını birbirine kapatan fişler. */
const settlements = (context: RangeContext): SQL => sql`
  SELECT e.id FROM ${postedLines(context)}
  GROUP BY e.id
  HAVING bool_and(${main} IN ('190', '191', '192', '360', '391', '392'))
    AND bool_or((${main} = '391' AND l.base_debit > 0) OR (${main} = '191' AND l.base_credit > 0))
    AND NOT bool_or(e.source_type = 'REVERSAL')`;

/** Dönemin KDV hareketi: mahsup fişleri ve onların ters kayıtları dışındaki satırlar. */
export const vatMovement = (context: RangeContext): SQL =>
  sql`${inRange(context)} AND coalesce(e.reversal_of_id, e.id) NOT IN (${settlements(context)})`;

/**
 * [UZMAN ONAYI] Dönem hareketi 391 ve 191 hesaplarındandır (TR_ACCOUNTING_RULES Bölüm 8). Ay sonunda
 * bu hesapları kapatan mahsup fişi hareketi sıfırlayacağı için dışarıda bırakılır.
 */
export const vatPrecheck: ReportBuilder = async (context) => {
  const { tx, scope, query, text } = context;
  const { rows: totals } = await tx.execute<
    Record<'calculated' | 'deductible' | 'carried', string | null>
  >(sql`
    SELECT
      sum(l.base_credit - l.base_debit) FILTER (WHERE ${main} = '391'
        AND ${vatMovement(context)}) AS calculated,
      sum(l.base_debit - l.base_credit) FILTER (WHERE ${main} = '191'
        AND ${vatMovement(context)}) AS deductible,
      sum(l.base_debit - l.base_credit) FILTER (WHERE ${main} = '190'
        AND e.transaction_date < ${query.dateFrom}::date) AS carried
    FROM ${postedLines(context)} AND ${main} IN ('190', '191', '391')`);
  const { rows: rates } = await tx.execute<{
    direction: 'INCOMING' | 'OUTGOING';
    rate: string | null;
    base: string;
    vat: string;
  }>(sql`
    SELECT d.direction, r.rate,
      sum(x.net_amount * l.exchange_rate * CASE WHEN e.reversal_of_id IS NULL THEN 1 ELSE -1 END) AS base,
      sum(x.vat_amount * l.exchange_rate * CASE WHEN e.reversal_of_id IS NULL THEN 1 ELSE -1 END) AS vat
    FROM journal_entries e
    JOIN financial_documents d ON d.tenant_id = e.tenant_id AND d.company_id = e.company_id
      AND d.journal_entry_id = coalesce(e.reversal_of_id, e.id)
    JOIN journal_lines l ON l.tenant_id = d.tenant_id AND l.company_id = d.company_id
      AND l.journal_entry_id = d.journal_entry_id AND l.line_no = 1
    JOIN financial_document_lines x ON x.tenant_id = d.tenant_id AND x.company_id = d.company_id
      AND x.document_id = d.id
    LEFT JOIN tax_rates r ON r.id = x.tax_rate_id
    WHERE e.tenant_id = ${scope.tenantId} AND e.company_id = ${scope.companyId}
      AND e.status = 'POSTED' AND ${inRange(context)}
    GROUP BY d.direction, r.rate ORDER BY r.rate DESC NULLS LAST`);

  const [total] = totals;
  const calculated = amountOf(total?.calculated ?? null);
  const deductible = amountOf(total?.deductible ?? null);
  const carried = amountOf(total?.carried ?? null);
  const summary = new TableBuilder(text.summary, [
    column('item', text.item, 'text'),
    column('amount', text.amount),
  ]);
  const plus = [summary.item(text.calculated, calculated)];
  const minus = [summary.item(text.deductible, deductible), summary.item(text.carried, carried)];
  if (money(calculated).gte(sumOf([deductible, carried]))) {
    summary.total([text.vatPayable], plus, minus);
  } else {
    summary.total([text.vatCarry], minus, plus);
  }

  const section = (direction: 'INCOMING' | 'OUTGOING', title: string, ledger: string) => {
    const table = new TableBuilder(title, [
      column('rate', text.rate, 'text'),
      column('base', text.base),
      column('vat', text.vat),
    ]);
    const mine = rates.filter((row) => row.direction === direction);
    const items = mine.map(({ rate, base, vat }) =>
      table.item(rate === null ? text.exempt : `%${Number(rate)}`, amountOf(base), amountOf(vat)),
    );
    const rest = toMoneyString(money(ledger).minus(sumOf(mine.map(({ vat }) => amountOf(vat)))));
    if (!money(rest).isZero()) items.push(table.item(text.otherVat, null, rest));
    table.total([text.total], items);
    return table.build();
  };
  return [
    summary.build(),
    section('OUTGOING', text.calculated, calculated),
    section('INCOMING', text.deductible, deductible),
  ];
};
