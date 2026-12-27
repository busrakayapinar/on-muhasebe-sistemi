import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type ContentUrl,
  type ReportExportInput,
  type ReportExportList,
  type ReportExportStatus,
  type ReportFormat,
} from '@on-muhasebe/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../../common/access/company-scope';
import { AuditService } from '../../../common/audit/audit.service';
import { AppException, notFound } from '../../../common/errors/app.exception';
import { DatabaseService } from '../../../infrastructure/database/database.service';
import { companies, reportSnapshots } from '../../../infrastructure/database/schema';
import type { Transaction } from '../../../infrastructure/database/tenant-context';
import { RateLimiter } from '../../../infrastructure/redis/rate-limiter.service';
import { StorageService } from '../../../infrastructure/storage/storage.service';
import { reportCsv, reportXml } from './report.data';
import { ReportExportQueue, reportJobSchema } from './report-export.queue';
import { reportPdf } from './report.pdf';
import { assertReadable, ReportService } from './report.service';
import { reportXlsx } from './report.xlsx';

const LIST_LIMIT = 20;
/** Bu sürede bitmeyen iş kaybolmuş sayılır; durum okurken hesaplanır (OCR ile aynı kural). */
const TIMEOUT_MINUTES = 10;
const CONTENT_TYPES: Record<ReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  xml: 'application/xml',
};
const timedOut = sql`(${reportSnapshots.status} = 'QUEUED' AND ${reportSnapshots.createdAt} < now() - make_interval(mins => ${TIMEOUT_MINUTES}::int))`;

type Owner = Pick<CompanyScope, 'tenantId' | 'companyId' | 'userId'>;

/** Rapor dosyaları kuyrukta üretilir ve özel depoda saklanır (ADR-010). */
@Injectable()
export class ReportExportService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly limiter: RateLimiter,
    private readonly queue: ReportExportQueue,
    private readonly reports: ReportService,
  ) {}

  async assertAllowed(scope: CompanyScope, { type }: ReportExportInput): Promise<void> {
    assertReadable(scope, type);
    await this.limiter.consume({
      name: 'report-export',
      subject: scope.companyId,
      max: 60,
      windowSeconds: 15 * 60,
    });
  }

  async register(
    tx: Transaction,
    scope: CompanyScope,
    { type, format, ...filters }: ReportExportInput,
  ): Promise<{ id: string }> {
    const [row] = await tx
      .insert(reportSnapshots)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        reportType: type,
        format,
        filtersJson: filters,
        generatedBy: scope.userId,
      })
      .returning({ id: reportSnapshots.id });
    if (!row) throw new Error('Rapor kaydı oluşturulamadı');
    await this.record(tx, scope, 'report.export_requested', row.id, {
      report: type,
      format,
      ...filters,
    });
    return row;
  }

  /** Transaction bittikten sonra çağrılır; worker kaydı mutlaka bulur. */
  async enqueue(scope: CompanyScope, id: string): Promise<void> {
    const { tenantId, companyId, userId } = scope;
    if (await this.queue.add({ tenantId, companyId, userId, snapshotId: id })) return;
    await this.fail(scope, id, 'QUEUE_UNAVAILABLE');
  }

  /** Kuyruk işi. Geçici hata yeniden denenir; son denemede kayıt "üretilemedi" olur. */
  async generate(data: unknown, lastAttempt: boolean): Promise<void> {
    const { snapshotId, ...owner } = reportJobSchema.parse(data);
    const found = await this.database.withTenantContext(owner, async (tx) => {
      const [row] = await tx.select().from(reportSnapshots).where(this.own(owner, snapshotId));
      const [company] = await tx
        .select({ baseCurrency: companies.baseCurrency })
        .from(companies)
        .where(and(eq(companies.tenantId, owner.tenantId), eq(companies.id, owner.companyId)));
      return row && company ? { row, ...company } : null;
    });
    if (found?.row.status !== 'QUEUED') return;
    const { row, baseCurrency } = found;
    try {
      const report = await this.reports.build(
        { ...owner, role: null, baseCurrency },
        { type: row.reportType, ...row.filtersJson },
      );
      const { locale } = row.filtersJson;
      const render = { pdf: reportPdf, xlsx: reportXlsx, csv: reportCsv, xml: reportXml };
      const body = await render[row.format](report, locale);
      const hash = createHash('sha256').update(body).digest('hex');
      // Özet yolun parçasıdır: yinelenen iş, kayda geçen dosyanın üzerine yazamaz.
      const key = `tenants/${owner.tenantId}/companies/${owner.companyId}/reports/${snapshotId}/${hash}.${row.format}`;
      await this.storage.write(key, CONTENT_TYPES[row.format], body);
      await this.database.withTenantContext(owner, async (tx) => {
        const updated = await tx
          .update(reportSnapshots)
          .set({
            status: 'READY',
            dataCutoffAt: new Date(report.dataCutoffAt),
            fileS3Key: key,
            sha256Hash: hash,
          })
          .where(and(this.own(owner, snapshotId), eq(reportSnapshots.status, 'QUEUED')))
          .returning({ id: reportSnapshots.id });
        if (updated.length === 0) return;
        await this.record(tx, owner, 'report.generated', snapshotId, {
          report: row.reportType,
          format: row.format,
          sha256: hash,
        });
      });
    } catch (error) {
      if (error instanceof AppException && error.getStatus() < 500) {
        await this.fail(owner, snapshotId, 'TOO_LARGE');
        return;
      }
      if (lastAttempt) await this.fail(owner, snapshotId, 'GENERATION_FAILED');
      throw error;
    }
  }

  list(scope: CompanyScope): Promise<ReportExportList> {
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await tx
        .select({
          row: reportSnapshots,
          status: sql<ReportExportStatus>`CASE WHEN ${timedOut} THEN 'FAILED' ELSE ${reportSnapshots.status} END`,
          failureCode: sql<
            string | null
          >`CASE WHEN ${timedOut} THEN 'TIMED_OUT' ELSE ${reportSnapshots.failureCode} END`,
        })
        .from(reportSnapshots)
        .where(
          and(
            eq(reportSnapshots.tenantId, scope.tenantId),
            eq(reportSnapshots.companyId, scope.companyId),
          ),
        )
        .orderBy(desc(reportSnapshots.createdAt), desc(reportSnapshots.id))
        .limit(LIST_LIMIT);
      return {
        data: rows.map(({ row, status, failureCode }) => ({
          id: row.id,
          type: row.reportType,
          format: row.format,
          dateFrom: row.filtersJson.dateFrom,
          dateTo: row.filtersJson.dateTo,
          status,
          failureCode,
          dataCutoffAt: row.dataCutoffAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    });
  }

  /** Adres ancak denetim kaydı yazıldıktan sonra verilir. */
  async download(scope: CompanyScope, id: string): Promise<ContentUrl> {
    const row = await this.database.withTenantContext(scope, async (tx) => {
      const [found] = await tx.select().from(reportSnapshots).where(this.own(scope, id));
      if (!found?.fileS3Key) throw notFound();
      assertReadable(scope, found.reportType);
      await this.record(tx, scope, 'report.downloaded', id, {
        report: found.reportType,
        format: found.format,
      });
      return { ...found, key: found.fileS3Key };
    });
    const { dateFrom, dateTo } = row.filtersJson;
    const name = `${row.reportType.toLowerCase().replaceAll('_', '-')}_${dateFrom}_${dateTo}.${row.format}`;
    return { url: await this.storage.downloadUrl(row.key, name) };
  }

  private async fail(owner: Owner, id: string, failureCode: string): Promise<void> {
    await this.database.withTenantContext(owner, async (tx) => {
      const updated = await tx
        .update(reportSnapshots)
        .set({ status: 'FAILED', failureCode })
        .where(and(this.own(owner, id), eq(reportSnapshots.status, 'QUEUED')))
        .returning({ id: reportSnapshots.id });
      if (updated.length > 0) await this.record(tx, owner, 'report.failed', id, { failureCode });
    });
  }

  private own(owner: Owner, id: string) {
    return and(
      eq(reportSnapshots.tenantId, owner.tenantId),
      eq(reportSnapshots.companyId, owner.companyId),
      eq(reportSnapshots.id, id),
    );
  }

  private record(
    tx: Transaction,
    owner: Owner,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'report_snapshot',
      entityId,
      actorUserId: owner.userId,
      tenantId: owner.tenantId,
      companyId: owner.companyId,
      after,
    });
  }
}
