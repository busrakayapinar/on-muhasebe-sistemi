import { money, toMoneyString } from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import { amountOf } from '../reporting.sql';
import type { ReportBuilder } from './report.context';
import { column, sumOf, TableBuilder } from './report.table';

const BUCKETS = ['not_due', 'd0', 'd31', 'd61', 'd90'] as const;

/**
 * Bitiş günündeki açık belgeler. O günden sonraki tahsilat ve ters kayıt sayılmaz; karşılıksız veya
 * iade çekin eşleştirmesi, çek bugün o durumdaysa geçersizdir.
 */
export const aging: ReportBuilder = async ({ tx, scope, query, text }) => {
  const asOf = sql`${query.dateTo}::date`;
  const reversed = (entry: ReturnType<typeof sql>) => sql`EXISTS (
    SELECT 1 FROM journal_entries r WHERE r.tenant_id = ${scope.tenantId}
      AND r.company_id = ${scope.companyId} AND r.reversal_of_id = ${entry}
      AND r.status = 'POSTED' AND r.transaction_date <= ${asOf})`;
  const { rows } = await tx.execute<
    { id: string; name: string; direction: 'INCOMING' | 'OUTGOING' } & Record<
      (typeof BUCKETS)[number],
      string | null
    >
  >(sql`
    WITH paid AS MATERIALIZED (
      SELECT p.document_id, sum(p.amount) AS amount FROM payment_allocations p
      JOIN journal_entries pe ON pe.tenant_id = p.tenant_id AND pe.company_id = p.company_id
        AND pe.id = p.journal_entry_id AND pe.status = 'POSTED' AND pe.transaction_date <= ${asOf}
      LEFT JOIN cheques_notes c ON pe.source_type = 'CHEQUE' AND c.tenant_id = pe.tenant_id
        AND c.company_id = pe.company_id AND c.id = pe.source_id
      WHERE p.tenant_id = ${scope.tenantId} AND p.company_id = ${scope.companyId}
        AND (c.id IS NULL OR c.status NOT IN ('BOUNCED', 'RETURNED'))
        AND NOT ${reversed(sql`pe.id`)}
      GROUP BY p.document_id
    ), open_documents AS MATERIALIZED (
      SELECT d.counterparty_id, d.direction, ${asOf} - d.due_date AS days,
        (d.payable_total - coalesce(paid.amount, 0)) * l.exchange_rate AS amount
      FROM financial_documents d
      JOIN journal_entries e ON e.tenant_id = d.tenant_id AND e.company_id = d.company_id
        AND e.id = d.journal_entry_id AND e.status = 'POSTED' AND e.transaction_date <= ${asOf}
      JOIN journal_lines l ON l.tenant_id = e.tenant_id AND l.company_id = e.company_id
        AND l.journal_entry_id = e.id AND l.line_no = 1
      LEFT JOIN paid ON paid.document_id = d.id
      WHERE d.tenant_id = ${scope.tenantId} AND d.company_id = ${scope.companyId}
        AND d.paid_treasury_account_id IS NULL AND NOT ${reversed(sql`e.id`)}
    )
    SELECT p.id, p.name, o.direction,
      sum(o.amount) FILTER (WHERE o.days < 0) AS not_due,
      sum(o.amount) FILTER (WHERE o.days BETWEEN 0 AND 30) AS d0,
      sum(o.amount) FILTER (WHERE o.days BETWEEN 31 AND 60) AS d31,
      sum(o.amount) FILTER (WHERE o.days BETWEEN 61 AND 90) AS d61,
      sum(o.amount) FILTER (WHERE o.days > 90) AS d90
    FROM open_documents o
    JOIN counterparties p ON p.tenant_id = ${scope.tenantId} AND p.company_id = ${scope.companyId}
      AND p.id = o.counterparty_id
    WHERE o.amount <> 0
    GROUP BY p.id, o.direction ORDER BY p.name, p.id`);
  const { rows: balances } = await tx.execute<{ id: string; name: string; balance: string }>(sql`
    SELECT p.id, p.name, sum(l.base_debit - l.base_credit) AS balance
    FROM journal_lines l
    JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.company_id = l.company_id
      AND e.id = l.journal_entry_id AND e.status = 'POSTED' AND e.transaction_date <= ${asOf}
    JOIN counterparties p ON p.tenant_id = l.tenant_id AND p.company_id = l.company_id
      AND p.id = l.counterparty_id
    WHERE l.tenant_id = ${scope.tenantId} AND l.company_id = ${scope.companyId}
    GROUP BY p.id ORDER BY p.name, p.id`);

  const open = new Map<string, string>();
  const side = (direction: 'INCOMING' | 'OUTGOING', title: string) => {
    const table = new TableBuilder(title, [
      column('card', text.card, 'text'),
      ...[text.notDue, ...text.buckets].map((label, index) => column(BUCKETS[index] ?? '', label)),
      column('total', text.total),
    ]);
    const items = rows
      .filter((row) => row.direction === direction)
      .map((row) => {
        const amounts = BUCKETS.map((bucket) => amountOf(row[bucket]));
        const total = sumOf(amounts);
        open.set(`${direction}:${row.id}`, total);
        return table.item(row.name, ...amounts, total);
      });
    table.total([text.total], items);
    return table.build();
  };
  const sections = [side('OUTGOING', text.receivables), side('INCOMING', text.payables)];

  const check = new TableBuilder(text.reconciliation, [
    column('card', text.card, 'text'),
    column('receivable', text.openReceivable),
    column('payable', text.openPayable),
    column('unmatched', text.unmatched),
    column('balance', text.ledgerBalance),
  ]);
  const items: number[] = [];
  for (const { id, name, balance: raw } of balances) {
    const balance = amountOf(raw);
    const receivable = open.get(`OUTGOING:${id}`) ?? amountOf(null);
    const payable = open.get(`INCOMING:${id}`) ?? amountOf(null);
    if ([balance, receivable, payable].every((value) => money(value).isZero())) continue;
    const unmatched = toMoneyString(money(balance).minus(receivable).plus(payable));
    items.push(check.item(name, receivable, payable, unmatched, balance));
  }
  check.total([text.total], items);
  return [...sections, check.build()];
};
