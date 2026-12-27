import { money } from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import { amountOf } from '../reporting.sql';
import type { ReportBuilder } from './report.context';
import { column, sumOf, TableBuilder } from './report.table';

const SOURCES = ['PAYMENT', 'DOCUMENT', 'CHEQUE', 'MANUAL'];

/** Dönem başı + girişler − çıkışlar = dönem sonu; dönem sonu, hesapların defter bakiyesidir. */
export const cashFlow: ReportBuilder = async ({ tx, scope, query, text }) => {
  const treasuryLines = sql`treasury_accounts t
    JOIN journal_lines l ON l.tenant_id = t.tenant_id AND l.company_id = t.company_id
      AND l.account_id = t.account_id
    JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.company_id = l.company_id
      AND e.id = l.journal_entry_id AND e.status = 'POSTED'
      AND e.transaction_date <= ${query.dateTo}::date`;
  const mine = sql`t.tenant_id = ${scope.tenantId} AND t.company_id = ${scope.companyId}`;
  const { rows: accounts } = await tx.execute<
    Record<'name' | 'currency', string> & Record<'opening' | 'inflow' | 'outflow', string | null>
  >(sql`
    SELECT t.name, t.currency,
      sum(l.base_debit - l.base_credit) FILTER (WHERE e.transaction_date < ${query.dateFrom}::date) AS opening,
      sum(l.base_debit) FILTER (WHERE e.transaction_date >= ${query.dateFrom}::date) AS inflow,
      sum(l.base_credit) FILTER (WHERE e.transaction_date >= ${query.dateFrom}::date) AS outflow
    FROM ${treasuryLines} WHERE ${mine}
    GROUP BY t.id ORDER BY t.name, t.id`);
  // Ters kayıt, düzelttiği işlemin türünde gösterilir (özet ekranıyla aynı kural).
  const { rows: flows } = await tx.execute<{
    source: string;
    inflow: string | null;
    outflow: string | null;
  }>(sql`
    SELECT source, sum(net) FILTER (WHERE net > 0) AS inflow,
      -sum(net) FILTER (WHERE net < 0) AS outflow
    FROM (
      SELECT coalesce(o.source_type, e.source_type) AS source, sum(l.base_debit - l.base_credit) AS net
      FROM ${treasuryLines}
      LEFT JOIN journal_entries o ON o.tenant_id = e.tenant_id AND o.company_id = e.company_id
        AND o.id = e.reversal_of_id
      WHERE ${mine} AND e.transaction_date >= ${query.dateFrom}::date
      GROUP BY e.id, o.source_type) entries
    GROUP BY source`);

  const summary = new TableBuilder(text.summary, [
    column('item', text.item, 'text'),
    column('amount', text.amount),
  ]);
  const opening = summary.item(
    text.opening,
    sumOf(accounts.map((account) => amountOf(account.opening))),
  );
  const group = (side: 'inflow' | 'outflow') => {
    summary.heading(text[side]);
    const items = SOURCES.map((source) =>
      summary.item(
        text.sources[source] ?? source,
        amountOf(flows.find((flow) => flow.source === source)?.[side] ?? null),
      ),
    );
    return summary.total([text[`${side}Total`]], items);
  };
  const inflow = group('inflow');
  const outflow = group('outflow');
  const transfer = flows.find((flow) => flow.source === 'TRANSFER');
  const difference = summary.item(
    text.transfer,
    sumOf([
      amountOf(transfer?.inflow ?? null),
      money(amountOf(transfer?.outflow ?? null)).negated(),
    ]),
  );
  summary.total([text.closing], [opening, inflow, difference], [outflow]);

  const table = new TableBuilder(text.accounts, [
    column('account', text.account, 'text'),
    column('opening', text.opening),
    column('inflow', text.inflow),
    column('outflow', text.outflow),
    column('closing', text.closing),
  ]);
  const items = accounts.map((account) => {
    const [start, plus, minus] = [account.opening, account.inflow, account.outflow].map(amountOf);
    return table.item(
      `${account.name} (${account.currency})`,
      ...[start, plus, minus].map((value) => value ?? null),
      sumOf([start, plus, money(minus ?? '0').negated()]),
    );
  });
  table.total([text.total], items);
  return [summary.build(), table.build()];
};
