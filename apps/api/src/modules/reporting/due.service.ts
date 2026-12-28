import { Injectable } from '@nestjs/common';
import {
  CHEQUE_HORIZON_DAYS,
  type ChequeType,
  type Due,
  DUE_BUCKETS,
  DUE_SOON_DAYS,
  type DueBucket,
} from '@on-muhasebe/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { companies } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { amountOf } from './reporting.sql';

const LIST_LIMIT = 100;

/** Bugünden sonra kaç gün ileriye bakılacağı. */
export interface DueHorizon {
  documents: number;
  cheques: number;
}
export const DEFAULT_HORIZON: DueHorizon = {
  documents: DUE_SOON_DAYS,
  cheques: CHEQUE_HORIZON_DAYS,
};

/** Şirketin kendi saat dilimindeki bugün. */
export async function companyToday(tx: Transaction, scope: CompanyScope): Promise<string> {
  const [row] = await tx
    .select({ today: sql<string>`(now() AT TIME ZONE ${companies.timezone})::date::text` })
    .from(companies)
    .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)));
  if (!row) throw notFound();
  return row.today;
}

/** Geciken ve yaklaşan vadeler: onaylı ve kalanı olan belgeler ile portföydeki çek/senetler. */
@Injectable()
export class DueService {
  constructor(private readonly database: DatabaseService) {}

  get(scope: CompanyScope, horizon = DEFAULT_HORIZON): Promise<Due> {
    return this.database.withTenantContext(scope, async (tx) =>
      this.read(tx, scope, await companyToday(tx, scope), LIST_LIMIT, horizon),
    );
  }

  /**
   * `limit` her bölüm için ayrıdır; toplamlar bütün kayıtları kapsar. Kalan tutar `document_states`
   * ile aynı kuraldır; ama görünüm her belge için ayrı toplar, burada şirket bir kez taranır.
   */
  async read(
    tx: Transaction,
    scope: CompanyScope,
    today: string,
    limit: number,
    horizon = DEFAULT_HORIZON,
  ): Promise<Due> {
    const { rows } = await tx.execute<{
      id: string;
      bucket: DueBucket;
      counterparty_id: string;
      name: string;
      reference: string;
      cheque_type: ChequeType | null;
      due_date: string;
      days_late: number;
      currency: string;
      open_amount: string;
      position: number;
      bucket_count: number;
      bucket_total: string;
    }>(sql`
      WITH paid AS MATERIALIZED (
        SELECT document_id, sum(amount) AS amount FROM active_allocations
        WHERE tenant_id = ${scope.tenantId} AND company_id = ${scope.companyId}
        GROUP BY document_id
      ), due AS (
        SELECT d.id, d.counterparty_id, coalesce(d.document_no, '') AS reference,
          NULL::text AS cheque_type, d.due_date, d.currency,
          (d.payable_total - coalesce(paid.amount, 0))::numeric(19,4) AS open_amount,
          l.exchange_rate,
          CASE WHEN d.due_date < ${today}::date THEN 'OVERDUE_' ELSE 'SOON_' END
            || CASE d.direction WHEN 'OUTGOING' THEN 'RECEIVABLE' ELSE 'PAYABLE' END AS bucket
        FROM financial_documents d
        JOIN journal_entries e ON e.tenant_id = d.tenant_id AND e.company_id = d.company_id
          AND e.id = d.journal_entry_id AND e.status = 'POSTED'
        LEFT JOIN paid ON paid.document_id = d.id
        JOIN journal_lines l ON l.tenant_id = d.tenant_id AND l.company_id = d.company_id
          AND l.journal_entry_id = d.journal_entry_id AND l.line_no = 1
        WHERE d.tenant_id = ${scope.tenantId} AND d.company_id = ${scope.companyId}
          AND d.due_date <= ${today}::date + ${horizon.documents}::int
          AND d.paid_treasury_account_id IS NULL
          AND d.payable_total - coalesce(paid.amount, 0) > 0
          AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.tenant_id = d.tenant_id
            AND r.company_id = d.company_id AND r.reversal_of_id = d.journal_entry_id
            AND r.status = 'POSTED')
        UNION ALL
        SELECT c.id, c.counterparty_id, c.serial_no, c.type, c.due_date, c.currency, c.amount,
          l.exchange_rate, 'CHEQUE_' || c.direction
        FROM cheques_notes c
        JOIN cheque_movements m ON m.tenant_id = c.tenant_id AND m.company_id = c.company_id
          AND m.cheque_id = c.id AND m.from_status IS NULL
        JOIN journal_entries e ON e.tenant_id = m.tenant_id AND e.company_id = m.company_id
          AND e.id = m.journal_entry_id AND e.status = 'POSTED'
        JOIN journal_lines l ON l.tenant_id = e.tenant_id AND l.company_id = e.company_id
          AND l.journal_entry_id = e.id AND l.line_no = 1
        WHERE c.tenant_id = ${scope.tenantId} AND c.company_id = ${scope.companyId}
          AND c.status = 'PORTFOLIO'
          AND c.due_date <= ${today}::date + ${horizon.cheques}::int
      ), ranked AS (
        SELECT due.*,
          row_number() OVER (PARTITION BY bucket ORDER BY due_date, id) AS position,
          count(*) OVER (PARTITION BY bucket) AS bucket_count,
          sum(open_amount * exchange_rate) OVER (PARTITION BY bucket) AS bucket_total
        FROM due
      )
      SELECT r.id, r.bucket, r.counterparty_id, p.name, r.reference, r.cheque_type,
        r.due_date::text, ${today}::date - r.due_date AS days_late, r.currency, r.open_amount,
        r.position::int, r.bucket_count::int, r.bucket_total
      FROM ranked r
      JOIN counterparties p ON p.tenant_id = ${scope.tenantId}
        AND p.company_id = ${scope.companyId} AND p.id = r.counterparty_id
      WHERE r.position <= ${limit}
      ORDER BY r.due_date, r.id`);
    return {
      today,
      currency: scope.baseCurrency,
      totals: DUE_BUCKETS.map((bucket) => {
        const row = rows.find((item) => item.bucket === bucket);
        return {
          bucket,
          count: row?.bucket_count ?? 0,
          total: amountOf(row?.bucket_total ?? null),
        };
      }),
      items: rows.map((row) => ({
        id: row.id,
        bucket: row.bucket,
        counterpartyId: row.counterparty_id,
        counterpartyName: row.name,
        reference: row.reference,
        chequeType: row.cheque_type,
        dueDate: row.due_date,
        daysLate: row.days_late,
        currency: row.currency,
        openAmount: row.open_amount,
      })),
      truncated: rows.some((row) => row.bucket_count > limit),
    };
  }
}
