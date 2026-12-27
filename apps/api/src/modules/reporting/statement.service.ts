import { Injectable } from '@nestjs/common';
import {
  type EntrySourceType,
  type ExportFormat,
  money,
  type Statement,
  type StatementExportQuery,
  type StatementQuery,
  type StatementRow,
  toMoneyString,
} from '@on-muhasebe/shared';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { CursorService } from '../../common/cursor/cursor.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { companies, counterparties } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { amountOf } from './reporting.sql';
import { statementPdf } from './statement.pdf';
import { statementXlsx } from './statement.xlsx';

const MAX_EXPORT_ROWS = 5000;
const CONTENT_TYPES: Record<ExportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** `type` olmalı: Drizzle, dizinlenebilir satır türü ister. */
type SqlRow = {
  opening: string;
  debit_total: string;
  credit_total: string;
  id: string | null;
  entry_id: string;
  transaction_date: string;
  fiscal_year: number;
  entry_no: number;
  line_no: number;
  source_type: EntrySourceType;
  document_no: string | null;
  description: string;
  currency: string;
  amount: string;
  base_debit: string;
  base_credit: string;
  balance: string;
};
interface Range {
  dateFrom: string;
  dateTo: string;
}

/** Cari ekstre: yalnızca onaylı fişler, ana para biriminde, işlem tarihi ve fiş numarası sırasıyla. */
@Injectable()
export class StatementService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly cursors: CursorService,
  ) {}

  async get(scope: CompanyScope, cardId: string, query: StatementQuery): Promise<Statement> {
    const filter = ['statement', scope.companyId, cardId, query.dateFrom, query.dateTo];
    const [date, year, entryNo, lineNo] = this.cursors.decode(query.cursor, filter);
    const after =
      date && year && entryNo && lineNo
        ? sql`WHERE (transaction_date, fiscal_year, entry_no, line_no)
              > (${date}::date, ${year}::int, ${entryNo}::int, ${lineNo}::int)`
        : sql``;
    return this.database.withTenantContext(scope, async (tx) => {
      const card = await this.card(tx, scope, cardId);
      const { summary, rows } = await this.read(tx, scope, cardId, query, after, query.limit + 1);
      const { data, page } = this.cursors.page(rows, query.limit, filter, (last) => [
        last.transaction_date,
        String(last.fiscal_year),
        String(last.entry_no),
        String(last.line_no),
      ]);
      return { ...card, ...summary, data: data.map(toRow), page };
    });
  }

  /** Dosya saklanmaz; istek anında üretilir ve dışa aktarma denetim kaydına yazılır. */
  async export(
    scope: CompanyScope,
    cardId: string,
    { format, locale, ...range }: StatementExportQuery,
  ): Promise<{ body: Buffer; contentType: string; fileName: string }> {
    const { statement, companyName } = await this.database.withTenantContext(scope, async (tx) => {
      const card = await this.card(tx, scope, cardId);
      const { summary, rows } = await this.read(
        tx,
        scope,
        cardId,
        range,
        sql``,
        MAX_EXPORT_ROWS + 1,
      );
      if (rows.length > MAX_EXPORT_ROWS) {
        throw new AppException(
          422,
          'EXPORT_TOO_LARGE',
          `Bir dosyaya en fazla ${MAX_EXPORT_ROWS} satır sığar. Tarih aralığını daraltın.`,
          [{ field: 'dateFrom', issue: 'TOO_MANY_ROWS' }],
        );
      }
      const [company] = await tx
        .select({ legalName: companies.legalName })
        .from(companies)
        .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)));
      await this.audit.record(tx, {
        action: 'report.exported',
        entityType: 'counterparty',
        entityId: cardId,
        actorUserId: scope.userId,
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        after: { report: 'STATEMENT', format, ...range, rows: rows.length },
      });
      return {
        statement: { ...card, ...summary, data: rows.map(toRow) },
        companyName: company?.legalName ?? '',
      };
    });
    const build = format === 'pdf' ? statementPdf : statementXlsx;
    return {
      body: await build(statement, companyName, locale),
      contentType: CONTENT_TYPES[format],
      // Cari adı dosya adına yazılmaz; indirme geçmişinde kişisel veri kalmasın.
      fileName: `cari-ekstre_${range.dateFrom}_${range.dateTo}.${format}`,
    };
  }

  private async card(tx: Transaction, scope: CompanyScope, id: string) {
    const [row] = await tx
      .select({ name: counterparties.name })
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
          eq(counterparties.id, id),
        ),
      );
    if (!row) throw notFound();
    return { counterpartyId: id, counterpartyName: row.name, currency: scope.baseCurrency };
  }

  /** Toplamlar ve sayfa tek sorguda okunur; araya giren fiş ikisini birbirinden ayıramaz. */
  private async read(
    tx: Transaction,
    scope: CompanyScope,
    cardId: string,
    { dateFrom, dateTo }: Range,
    after: SQL,
    limit: number,
  ) {
    const { rows } = await tx.execute<SqlRow>(sql`
      WITH movements AS (
        SELECT l.id, e.id AS entry_id, e.transaction_date, e.fiscal_year::int, e.entry_no,
          l.line_no::int, e.source_type, d.document_no,
          coalesce(l.description, e.description) AS description, l.currency,
          l.debit + l.credit AS amount, l.base_debit, l.base_credit,
          sum(l.base_debit - l.base_credit) OVER (
            ORDER BY e.transaction_date, e.fiscal_year, e.entry_no, l.line_no) AS balance
        FROM journal_lines l
        JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.company_id = l.company_id
          AND e.id = l.journal_entry_id
        LEFT JOIN financial_documents d ON d.tenant_id = e.tenant_id
          AND d.company_id = e.company_id
          AND d.journal_entry_id = coalesce(e.reversal_of_id, e.id)
        WHERE l.tenant_id = ${scope.tenantId} AND l.company_id = ${scope.companyId}
          AND l.counterparty_id = ${cardId} AND e.status = 'POSTED'
          AND e.transaction_date <= ${dateTo}
      ), totals AS (
        SELECT
          sum(base_debit - base_credit) FILTER (WHERE transaction_date < ${dateFrom}) AS opening,
          sum(base_debit) FILTER (WHERE transaction_date >= ${dateFrom}) AS debit_total,
          sum(base_credit) FILTER (WHERE transaction_date >= ${dateFrom}) AS credit_total
        FROM movements
      ), page AS (
        SELECT * FROM (SELECT * FROM movements WHERE transaction_date >= ${dateFrom}) m
        ${after}
        ORDER BY transaction_date, fiscal_year, entry_no, line_no
        LIMIT ${limit}
      )
      SELECT t.*, p.*, p.transaction_date::text AS transaction_date
      FROM totals t LEFT JOIN page p ON true
      ORDER BY p.transaction_date, p.fiscal_year, p.entry_no, p.line_no`);
    const [first] = rows;
    const opening = amountOf(first?.opening ?? null);
    const totalDebit = amountOf(first?.debit_total ?? null);
    const totalCredit = amountOf(first?.credit_total ?? null);
    return {
      summary: {
        dateFrom,
        dateTo,
        openingBalance: opening,
        totalDebit,
        totalCredit,
        closingBalance: closing(opening, totalDebit, totalCredit),
      },
      rows: rows.filter(({ id }) => id !== null),
    };
  }
}

const closing = (opening: string, debit: string, credit: string) =>
  toMoneyString(money(opening).plus(debit).minus(credit));

const toRow = (row: SqlRow): StatementRow => ({
  lineId: row.id as string,
  journalEntryId: row.entry_id,
  transactionDate: row.transaction_date,
  entryNo: `${row.fiscal_year}/${row.entry_no}`,
  sourceType: row.source_type,
  documentNo: row.document_no,
  description: row.description,
  currency: row.currency,
  amount: toMoneyString(row.amount),
  debit: toMoneyString(row.base_debit),
  credit: toMoneyString(row.base_credit),
  balance: toMoneyString(row.balance),
});
