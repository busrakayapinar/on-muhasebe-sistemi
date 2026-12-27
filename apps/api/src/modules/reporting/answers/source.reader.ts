import { Injectable } from '@nestjs/common';
import {
  type AnswerSources,
  type ReportIntent,
  type ReportIntentOf,
  toMoneyString,
} from '@on-muhasebe/shared';
import { type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../../common/access/company-scope';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { DueService } from '../due.service';
import { amountOf } from '../reporting.sql';
import { inRange, postedLines } from '../reports/report.context';
import { sumOf } from '../reports/report.table';
import { vatMovement } from '../reports/vat.report';
import { DUE_BUCKETS_OF, dueHorizon, dueSides } from './due.sides';

const LIST_LIMIT = 100;
type LedgerIntent = Exclude<ReportIntent, DueIntent>;
type DueIntent = ReportIntentOf<'GET_UPCOMING_PAYABLES_RECEIVABLES'>;

/** Yanıttaki sayıyı oluşturan kayıtlar. Fiş başına, sayıya kattığı tutar gösterilir. */
@Injectable()
export class SourceReader {
  constructor(
    private readonly database: DatabaseService,
    private readonly due: DueService,
  ) {}

  read(scope: CompanyScope, intent: ReportIntent): Promise<AnswerSources> {
    return intent.type === 'GET_UPCOMING_PAYABLES_RECEIVABLES'
      ? this.dueItems(scope, intent)
      : this.entries(scope, intent);
  }

  private async entries(scope: CompanyScope, intent: LedgerIntent): Promise<AnswerSources> {
    const { where, amount } = movementOf(scope, intent);
    const { rows } = await this.database.withReadSnapshot(scope, (tx) =>
      tx.execute<{
        id: string;
        date: string;
        reference: string;
        document_no: string | null;
        description: string;
        amount: string;
        count: number;
        total: string;
      }>(sql`
        WITH entries AS (
          SELECT e.id, e.transaction_date, e.fiscal_year, e.entry_no, e.description,
            coalesce(e.reversal_of_id, e.id) AS origin_id, sum(${amount}) AS amount
          FROM ${postedLines({ scope })} AND ${where}
          GROUP BY e.id
        )
        SELECT x.id, x.transaction_date::text AS date, x.fiscal_year || '/' || x.entry_no AS reference,
          d.document_no, x.description, x.amount,
          count(*) OVER ()::int AS count, sum(x.amount) OVER () AS total
        FROM entries x
        LEFT JOIN financial_documents d ON d.tenant_id = ${scope.tenantId}
          AND d.company_id = ${scope.companyId} AND d.journal_entry_id = x.origin_id
        ORDER BY x.transaction_date DESC, x.fiscal_year DESC, x.entry_no DESC
        LIMIT ${LIST_LIMIT}`),
    );
    return {
      total: amountOf(rows[0]?.total ?? null),
      currency: scope.baseCurrency,
      count: rows[0]?.count ?? 0,
      rows: rows.map((row) => ({
        id: row.id,
        journalEntryId: row.id,
        counterpartyId: null,
        date: row.date,
        reference: row.document_no ?? row.reference,
        description: row.description,
        amount: toMoneyString(row.amount),
        currency: scope.baseCurrency,
      })),
    };
  }

  private async dueItems(scope: CompanyScope, intent: DueIntent): Promise<AnswerSources> {
    const due = await this.due.get(scope, dueHorizon(intent));
    const buckets = dueSides(intent).flatMap((side) => DUE_BUCKETS_OF[side]);
    const totals = due.totals.filter(({ bucket }) => buckets.includes(bucket));
    return {
      total: sumOf(totals.map(({ total }) => total)),
      currency: due.currency,
      count: totals.reduce((sum, { count }) => sum + count, 0),
      rows: due.items
        .filter(({ bucket }) => buckets.includes(bucket))
        .slice(0, LIST_LIMIT)
        .map((item) => ({
          id: item.id,
          journalEntryId: null,
          counterpartyId: item.counterpartyId,
          date: item.dueDate,
          reference: item.reference,
          description: item.counterpartyName,
          amount: item.openAmount,
          currency: item.currency,
        })),
    };
  }
}

/** Her niyetin satır süzgeci ve işareti; rapordaki toplamla aynı satırları seçer. */
function movementOf(scope: CompanyScope, intent: LedgerIntent): { where: SQL; amount: SQL } {
  const debit = sql`l.base_debit - l.base_credit`;
  const credit = sql`l.base_credit - l.base_debit`;
  switch (intent.type) {
    case 'GET_CASH_POSITION':
      return {
        where: sql`e.transaction_date <= ${intent.date}::date AND EXISTS (
          SELECT 1 FROM treasury_accounts t WHERE t.tenant_id = l.tenant_id
            AND t.company_id = l.company_id AND t.account_id = l.account_id)`,
        amount: debit,
      };
    case 'GET_PERIOD_INCOME_EXPENSE': {
      const { direction, accountCode } = intent;
      const type =
        direction === 'BOTH'
          ? sql`a.type IN ('REVENUE', 'EXPENSE')`
          : sql`a.type = ${direction === 'INCOME' ? 'REVENUE' : 'EXPENSE'}`;
      const category =
        accountCode === null
          ? sql`true`
          : sql`(a.code = ${accountCode} OR starts_with(a.code, ${`${accountCode}.`}))`;
      return {
        where: sql`${inRange({ scope, query: intent })} AND ${type} AND ${category}`,
        amount: direction === 'EXPENSE' ? debit : credit,
      };
    }
    case 'GET_COUNTERPARTY_BALANCE':
      return {
        where: sql`e.transaction_date <= ${intent.date}::date
          AND l.counterparty_id = ${intent.counterpartyId}`,
        amount: debit,
      };
    case 'GET_VAT_SUMMARY':
      return {
        where: sql`split_part(a.code, '.', 1) IN ('191', '391')
          AND ${vatMovement({ scope, query: intent })}`,
        amount: credit,
      };
  }
}
