import { Injectable } from '@nestjs/common';
import { canReadReport, type Report, type ReportQuery, type ReportType } from '@on-muhasebe/shared';
import { and, count, eq, lte, type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../../common/access/company-scope';
import { forbidden, notFound } from '../../../common/errors/app.exception';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { companies, journalEntries } from '../../../infrastructure/database/schema';
import { aging } from './aging.report';
import { cashFlow } from './cash-flow.report';
import { incomeExpense } from './income-expense.report';
import { ledgerDraft } from './ledger-draft.report';
import type { ReportBuilder } from './report.context';
import type { ReportDocument } from './report.table';
import { REPORT_TEXT } from './report.text';
import { spending } from './spending.report';
import { vatPrecheck } from './vat.report';

const PREVIEW_ROWS = 200;
const BUILDERS: Record<ReportType, ReportBuilder> = {
  INCOME_EXPENSE: incomeExpense,
  CASH_FLOW: cashFlow,
  AGING: aging,
  SPENDING: spending,
  VAT_PRECHECK: vatPrecheck,
  LEDGER_DRAFT: ledgerDraft,
};

/** Türün istediği izni uç değil servis denetler: tür, isteğin içindedir. */
export function assertReadable(scope: CompanyScope, type: ReportType): void {
  if (!scope.role || !canReadReport(scope.role, type)) throw forbidden();
}

@Injectable()
export class ReportService {
  constructor(private readonly database: DatabaseService) {}

  /** Ekran görünümü: uzun bölümün ilk satırları ve bütün satırları kapsayan toplamı. */
  async preview(scope: CompanyScope, query: ReportQuery): Promise<Report> {
    const document = await this.read(scope, query);
    return {
      ...document,
      truncated: document.sections.some(({ rows }) => rows.length > PREVIEW_ROWS),
      sections: document.sections.map((section) => ({
        ...section,
        rows: section.rows
          .filter((_, index, all) => index < PREVIEW_ROWS || index === all.length - 1)
          .map(({ style, cells }) => ({ style, cells })),
      })),
    };
  }

  /** Kısaltılmamış rapor; izin burada yeniden denetlenir. */
  async read(scope: CompanyScope, query: ReportQuery): Promise<ReportDocument> {
    assertReadable(scope, query.type);
    return this.build(scope, query);
  }

  /** Bütün sorgular aynı veri anını görür; `dataCutoffAt` o andır. */
  build(scope: CompanyScope, query: ReportQuery): Promise<ReportDocument> {
    const text = REPORT_TEXT[query.locale];
    return this.database.withReadSnapshot(scope, async (tx) => {
      const [company] = await tx
        .select({ name: companies.legalName, now: sql<string>`now()::text` })
        .from(companies)
        .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)));
      if (!company) throw notFound();
      const from: SQL | undefined =
        query.type === 'AGING'
          ? undefined
          : sql`${journalEntries.transactionDate} >= ${query.dateFrom}::date`;
      const [drafts] = await tx
        .select({ value: count() })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.tenantId, scope.tenantId),
            eq(journalEntries.companyId, scope.companyId),
            eq(journalEntries.status, 'DRAFT'),
            from,
            lte(journalEntries.transactionDate, query.dateTo),
          ),
        );
      return {
        type: query.type,
        title: text.titles[query.type],
        companyName: company.name,
        dateFrom: query.dateFrom,
        dateTo: query.dateTo,
        currency: scope.baseCurrency,
        filters: { groupBy: query.type === 'INCOME_EXPENSE' ? query.groupBy : null },
        dataCutoffAt: new Date(company.now).toISOString(),
        draftCount: drafts?.value ?? 0,
        notes: text.notes[query.type],
        sections: await BUILDERS[query.type]({ tx, scope, query, text }),
        truncated: false,
      };
    });
  }
}
