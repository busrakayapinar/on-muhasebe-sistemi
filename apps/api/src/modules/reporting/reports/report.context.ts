import type { ReportQuery } from '@on-muhasebe/shared';
import { type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../../common/access/company-scope';
import type { Transaction } from '../../../infrastructure/database/tenant-context';
import type { ReportSection } from './report.table';
import type { ReportText } from './report.text';

export interface ReportContext {
  tx: Transaction;
  scope: CompanyScope;
  query: ReportQuery;
  text: ReportText;
}
export type ReportBuilder = (context: ReportContext) => Promise<ReportSection[]>;

export interface RangeContext {
  scope: CompanyScope;
  query: { dateFrom: string; dateTo: string };
}

/** Onaylı fiş satırları: `e` fiş, `l` satır, `a` hesap. Her sorgu şirket kapsamını burada alır. */
export const postedLines = ({ scope }: Pick<ReportContext, 'scope'>): SQL => sql`journal_entries e
  JOIN journal_lines l ON l.tenant_id = e.tenant_id AND l.company_id = e.company_id
    AND l.journal_entry_id = e.id
  JOIN accounts a ON a.tenant_id = l.tenant_id AND a.company_id = l.company_id AND a.id = l.account_id
  WHERE e.tenant_id = ${scope.tenantId} AND e.company_id = ${scope.companyId}
    AND e.status = 'POSTED'`;

export const inRange = ({ query }: RangeContext): SQL =>
  sql`e.transaction_date BETWEEN ${query.dateFrom}::date AND ${query.dateTo}::date`;
