import { money, roundMoney } from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import { amountOf } from '../reporting.sql';
import { inRange, postedLines, type ReportBuilder } from './report.context';
import { column, sumOf, TableBuilder } from './report.table';

/** Aynı gider toplamının iki kırılımı: hesap (kategori) ve tedarikçi. */
export const spending: ReportBuilder = async (context) => {
  const { tx, scope, text } = context;
  const { rows: categories } = await tx.execute<{ label: string; amount: string }>(sql`
    SELECT a.code || ' ' || a.name AS label, sum(l.base_debit - l.base_credit) AS amount
    FROM ${postedLines(context)} AND ${inRange(context)} AND a.type = 'EXPENSE'
    GROUP BY a.id ORDER BY amount DESC, a.code`);
  // Gider satırı cari taşımaz; fişteki tek cari tedarikçi sayılır.
  const { rows: suppliers } = await tx.execute<{ label: string | null; amount: string }>(sql`
    WITH spent AS (
      SELECT e.id, sum(l.base_debit - l.base_credit) AS amount
      FROM ${postedLines(context)} AND ${inRange(context)} AND a.type = 'EXPENSE'
      GROUP BY e.id
    ), cards AS (
      SELECT s.id, min(x.counterparty_id::text)::uuid AS counterparty_id
      FROM spent s JOIN journal_lines x ON x.tenant_id = ${scope.tenantId}
        AND x.company_id = ${scope.companyId} AND x.journal_entry_id = s.id
      GROUP BY s.id HAVING count(DISTINCT x.counterparty_id) = 1
    )
    SELECT p.name AS label, sum(s.amount) AS amount
    FROM spent s LEFT JOIN cards c ON c.id = s.id
    LEFT JOIN counterparties p ON p.tenant_id = ${scope.tenantId}
      AND p.company_id = ${scope.companyId} AND p.id = c.counterparty_id
    GROUP BY p.id ORDER BY amount DESC, p.name`);

  const section = (title: string, rows: { label: string | null; amount: string }[]) => {
    const amounts = rows.map(({ amount }) => amountOf(amount));
    const total = money(sumOf(amounts));
    const table = new TableBuilder(title, [
      column('label', title === text.categories ? text.code : text.card, 'text'),
      column('amount', text.amount),
      column('share', text.share, 'percent'),
    ]);
    const items = rows.map(({ label }, index) => {
      const amount = amounts[index] ?? '0';
      const share = total.gt(0)
        ? roundMoney(money(amount).times(100).div(total), 1).toFixed(1)
        : null;
      return table.item(label ?? text.noCard, amount, share);
    });
    table.total([text.total], items);
    return table.build();
  };
  return [section(text.categories, categories), section(text.suppliers, suppliers)];
};
