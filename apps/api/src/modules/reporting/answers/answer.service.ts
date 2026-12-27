import { Injectable } from '@nestjs/common';
import {
  type AnswerCard,
  type AnswerSources,
  canReadReport,
  type DueBucket,
  hasPermission,
  type Locale,
  MAX_REPORT_PERIODS,
  money,
  type RefusalReason,
  REPORT_PERIODS,
  type ReportIntent,
  type ReportIntentOf,
  type ReportIntentType,
  reportPeriods,
  type ReportQuery,
  type ReportType,
  toMoneyString,
} from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import type { CompanyScope } from '../../../common/access/company-scope';
import { AuditService } from '../../../common/audit/audit.service';
import { forbidden, notFound } from '../../../common/errors/app.exception';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { CompanyAccess } from '../../tenant';
import { companyToday, DueService } from '../due.service';
import { ReportService } from '../reports/report.service';
import { type ReportDocument, sumOf } from '../reports/report.table';
import { StatementService } from '../statement.service';
import { ANSWER_TEXT } from './answer.text';
import { DUE_BUCKETS_OF, dueHorizon, dueSides } from './due.sides';
import { SourceReader } from './source.reader';

/** Niyetin dayandığı rapor; izni de o raporun iznidir. */
const REPORT_OF: Record<ReportIntentType, ReportType> = {
  GET_CASH_POSITION: 'CASH_FLOW',
  GET_PERIOD_INCOME_EXPENSE: 'INCOME_EXPENSE',
  GET_UPCOMING_PAYABLES_RECEIVABLES: 'AGING',
  GET_COUNTERPARTY_BALANCE: 'AGING',
  GET_VAT_SUMMARY: 'VAT_PRECHECK',
};
type DueIntent = ReportIntentOf<'GET_UPCOMING_PAYABLES_RECEIVABLES'>;
type CardBody = Omit<AnswerCard, 'intent' | 'title'>;
type Figure = AnswerCard['figures'][number];
const figure = (label: string, amount: string | null | undefined, main = false): Figure => {
  // Rapor biçimi değişirse yanlış sayı göstermek yerine hata verilir.
  if (amount === null || amount === undefined) throw new Error('Raporda beklenen tutar yok');
  return { label, amount, main };
};

/**
 * İzinli niyetleri çalıştırır. Sayıları kendisi hesaplamaz; Raporlar, Vade takibi ve Cari ekstre
 * ekranlarının kullandığı servislerden okur.
 */
@Injectable()
export class AnswerService {
  constructor(
    private readonly access: CompanyAccess,
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly reports: ReportService,
    private readonly due: DueService,
    private readonly statements: StatementService,
    private readonly sourceReader: SourceReader,
  ) {}

  today(scope: CompanyScope): Promise<string> {
    return this.database.withTenantContext(scope, (tx) => companyToday(tx, scope));
  }

  async card(claimed: CompanyScope, intent: ReportIntent, locale: Locale): Promise<AnswerCard> {
    const scope = await this.authorize(claimed, intent);
    return {
      intent,
      title: ANSWER_TEXT[locale].titles[intent.type],
      ...(await this.body(scope, intent, locale)),
    };
  }

  async sources(claimed: CompanyScope, intent: ReportIntent): Promise<AnswerSources> {
    const scope = await this.authorize(claimed, intent);
    return this.sourceReader.read(scope, intent);
  }

  /** Dönemde hareketi olan gelir ve gider hesaplarının kodları. */
  async activeAccounts(
    claimed: CompanyScope,
    intent: ReportIntentOf<'GET_PERIOD_INCOME_EXPENSE'>,
  ): Promise<Set<string>> {
    const scope = await this.authorize(claimed, intent);
    const { sections } = await this.incomeReport(scope, intent, 'tr');
    return new Set(
      sections[0]?.rows.flatMap(({ style, cells }) =>
        style === 'item' && cells[0] ? [cells[0]] : [],
      ),
    );
  }

  /** Reddedilen soru denetim izine nedeniyle yazılır; soru metni yazılmaz. */
  recordRefusal(scope: CompanyScope, reason: RefusalReason): Promise<void> {
    return this.database.withTenantContext(scope, (tx) =>
      this.audit.record(tx, {
        action: 'assistant.refused',
        entityType: 'company',
        entityId: scope.companyId,
        actorUserId: scope.userId,
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        after: { reason },
      }),
    );
  }

  /** Guard'dan bağımsız ikinci denetim: üyelik, şirket ve rol o anda veritabanından okunur. */
  private async authorize(claimed: CompanyScope, intent: ReportIntent): Promise<CompanyScope> {
    const scope = await this.access.verify(claimed);
    if (
      !scope.role ||
      !hasPermission(scope.role, 'assistant.query') ||
      !canReadReport(scope.role, REPORT_OF[intent.type])
    ) {
      throw forbidden();
    }
    return scope;
  }

  private body(scope: CompanyScope, intent: ReportIntent, locale: Locale): Promise<CardBody> {
    switch (intent.type) {
      case 'GET_CASH_POSITION':
        return this.cash(scope, intent, locale);
      case 'GET_PERIOD_INCOME_EXPENSE':
        return this.incomeExpense(scope, intent, locale);
      case 'GET_UPCOMING_PAYABLES_RECEIVABLES':
        return this.upcoming(scope, intent, locale);
      case 'GET_COUNTERPARTY_BALANCE':
        return this.counterparty(scope, intent, locale);
      case 'GET_VAT_SUMMARY':
        return this.vat(scope, intent, locale);
    }
  }

  private async cash(
    scope: CompanyScope,
    { date }: ReportIntentOf<'GET_CASH_POSITION'>,
    locale: Locale,
  ): Promise<CardBody> {
    const text = ANSWER_TEXT[locale];
    const report = await this.report(scope, 'CASH_FLOW', { dateFrom: date, dateTo: date }, locale);
    const rows = report.sections[1]?.rows ?? [];
    const closing = report.sections[0]?.rows.at(-1)?.cells;
    return {
      ...fromReport(report),
      dateFrom: null,
      // Rapor yalnızca o günün taslaklarını sayar; bakiye ise önceki bütün günleri kapsar.
      draftCount: (await this.context(scope, date)).draftCount,
      filters: [{ label: text.accounts, value: text.allAccounts }],
      figures: [
        figure(closing?.[0] ?? '', closing?.[1], true),
        ...rows
          .filter(({ style }) => style === 'item')
          .map(({ cells }) => figure(cells[0] ?? '', cells.at(-1))),
      ],
    };
  }

  private async incomeExpense(
    scope: CompanyScope,
    intent: ReportIntentOf<'GET_PERIOD_INCOME_EXPENSE'>,
    locale: Locale,
  ): Promise<CardBody> {
    const text = ANSWER_TEXT[locale];
    const { accountCode, direction } = intent;
    const report = await this.incomeReport(scope, intent, locale);
    const [table] = report.sections;
    if (!table) throw new Error('Raporda bölüm yok');
    // Tek dönemde "Toplam" sütunu yoktur; o dönemin sütunu zaten toplamdır.
    const total = table.columns.findIndex(({ key }) => key === 'total');
    const index = total === -1 ? 2 : total;
    const filters = [{ label: text.kind, value: text.income[direction] }];
    const base = { ...fromReport(report), dateFrom: intent.dateFrom };
    if (accountCode !== null) {
      const name = await this.accountName(scope, accountCode);
      const amounts = table.rows
        .filter(
          ({ style, cells }) =>
            style === 'item' &&
            (cells[0] === accountCode || cells[0]?.startsWith(`${accountCode}.`)),
        )
        .map(({ cells }) => cells[index]);
      const value = `${accountCode} ${name}`;
      return {
        ...base,
        filters: [...filters, { label: text.category, value }],
        figures: [figure(name, sumOf(amounts), true)],
      };
    }
    const [income, expense, net] = table.rows.filter(({ style }) => style === 'total');
    const show = (row: typeof income, main: boolean) =>
      figure(row?.cells[1] ?? '', row?.cells[index], main);
    return {
      ...base,
      filters: [...filters, { label: text.category, value: text.allCategories }],
      figures:
        direction === 'INCOME'
          ? [show(income, true)]
          : direction === 'EXPENSE'
            ? [show(expense, true)]
            : [show(net, true), show(income, false), show(expense, false)],
    };
  }

  private async upcoming(
    scope: CompanyScope,
    intent: DueIntent,
    locale: Locale,
  ): Promise<CardBody> {
    const text = ANSWER_TEXT[locale];
    const due = await this.due.get(scope, dueHorizon(intent));
    const totalOf = (bucket: DueBucket) =>
      due.totals.find((item) => item.bucket === bucket)?.total ?? '0';
    const figures = dueSides(intent).flatMap((side) => {
      const buckets = DUE_BUCKETS_OF[side];
      const label = side === 'RECEIVABLE' ? text.receivableTotal : text.payableTotal;
      return [
        figure(label, sumOf(buckets.map(totalOf)), true),
        ...buckets.map((bucket) => figure(text.buckets[bucket], toMoneyString(totalOf(bucket)))),
      ];
    });
    return {
      ...(await this.context(scope, due.today)),
      filters: [
        { label: text.kind, value: text.due[intent.direction] },
        {
          label: text.horizon,
          value: intent.days === null ? text.defaultHorizon : text.days(intent.days),
        },
      ],
      figures,
      definitions: [text.dueDefinition],
    };
  }

  private async counterparty(
    scope: CompanyScope,
    { counterpartyId, date }: ReportIntentOf<'GET_COUNTERPARTY_BALANCE'>,
    locale: Locale,
  ): Promise<CardBody> {
    const text = ANSWER_TEXT[locale];
    const { counterpartyName, closingBalance } = await this.statements.get(scope, counterpartyId, {
      dateFrom: date,
      dateTo: date,
      limit: 1,
    });
    const balance = money(closingBalance);
    const label = balance.isZero()
      ? text.noBalance
      : balance.isPositive()
        ? text.owedToUs
        : text.weOwe;
    return {
      ...(await this.context(scope, date)),
      filters: [{ label: text.card, value: counterpartyName }],
      figures: [figure(label, toMoneyString(balance.abs()), true)],
      definitions: [text.cardDefinition],
    };
  }

  private async vat(
    scope: CompanyScope,
    { dateFrom, dateTo }: ReportIntentOf<'GET_VAT_SUMMARY'>,
    locale: Locale,
  ): Promise<CardBody> {
    const report = await this.report(scope, 'VAT_PRECHECK', { dateFrom, dateTo }, locale);
    const rows = report.sections[0]?.rows ?? [];
    const base = fromReport(report);
    return {
      ...base,
      dateFrom,
      filters: [],
      figures: [...rows]
        .reverse()
        .sort((a, b) => Number(b.style === 'total') - Number(a.style === 'total'))
        .map(({ style, cells }) => figure(cells[0] ?? '', cells[1], style === 'total')),
      definitions: [...base.definitions, ANSWER_TEXT[locale].vatSources],
    };
  }

  /** Aralığı 12 sütuna sığdıran en ince bölüm; toplamı değiştirmez. */
  private incomeReport(
    scope: CompanyScope,
    { dateFrom, dateTo }: { dateFrom: string; dateTo: string },
    locale: Locale,
  ): Promise<ReportDocument> {
    const groupBy =
      REPORT_PERIODS.find(
        (period) => reportPeriods(dateFrom, dateTo, period).length <= MAX_REPORT_PERIODS,
      ) ?? 'YEAR';
    return this.report(scope, 'INCOME_EXPENSE', { dateFrom, dateTo, groupBy }, locale);
  }

  private report(
    scope: CompanyScope,
    type: ReportType,
    query: Pick<ReportQuery, 'dateFrom' | 'dateTo'> & Partial<Pick<ReportQuery, 'groupBy'>>,
    locale: Locale,
  ): Promise<ReportDocument> {
    return this.reports.read(scope, { type, groupBy: 'MONTH', ...query, locale });
  }

  private async accountName(scope: CompanyScope, code: string): Promise<string> {
    const { rows } = await this.database.withTenantContext(scope, (tx) =>
      tx.execute<{ name: string }>(sql`
        SELECT name FROM accounts
        WHERE tenant_id = ${scope.tenantId} AND company_id = ${scope.companyId}
          AND code = ${code} AND type IN ('REVENUE', 'EXPENSE')`),
    );
    if (!rows[0]) throw notFound();
    return rows[0].name;
  }

  /** Rapor servisinden geçmeyen yanıtların ortak bilgileri. */
  private async context(scope: CompanyScope, dateTo: string) {
    const { rows } = await this.database.withTenantContext(scope, (tx) =>
      tx.execute<{ name: string; now: string; drafts: number }>(sql`
        SELECT c.legal_name AS name, now()::text AS now,
          (SELECT count(*)::int FROM journal_entries e
           WHERE e.tenant_id = c.tenant_id AND e.company_id = c.id AND e.status = 'DRAFT'
             AND e.transaction_date <= ${dateTo}::date) AS drafts
        FROM companies c WHERE c.tenant_id = ${scope.tenantId} AND c.id = ${scope.companyId}`),
    );
    const [row] = rows;
    if (!row) throw notFound();
    return {
      companyName: row.name,
      currency: scope.baseCurrency,
      dateFrom: null,
      dateTo,
      dataCutoffAt: new Date(row.now).toISOString(),
      draftCount: row.drafts,
    };
  }
}

const fromReport = (report: ReportDocument) => ({
  companyName: report.companyName,
  currency: report.currency,
  dateTo: report.dateTo,
  definitions: [...report.notes],
  dataCutoffAt: report.dataCutoffAt,
  draftCount: report.draftCount,
});
