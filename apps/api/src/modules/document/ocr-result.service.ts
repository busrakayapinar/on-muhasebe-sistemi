import { Injectable, Logger } from '@nestjs/common';
import { isoDateSchema, type OcrResult, ocrResultSchema } from '@on-muhasebe/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { counterparties, ocrExtractions } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { TaxRateService } from '../accounting';
import { type OcrJobScope, ocrJobScopeSchema } from './ocr.queue';
import { buildSuggestion } from './ocr.suggestion';

const outcomeSchema = ocrJobScopeSchema.extend({
  failureCode: z
    .string()
    .regex(/^[A-Z_]{1,40}$/)
    .nullable(),
  result: z.unknown(),
});

/** OCR sonucunu denetleyip inceleme kuyruğuna yazar. Deftere hiçbir şey yazmaz. */
@Injectable()
export class OcrResultService {
  private readonly logger = new Logger(OcrResultService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly taxes: TaxRateService,
  ) {}

  async apply(data: unknown): Promise<void> {
    const outcome = outcomeSchema.safeParse(data);
    if (!outcome.success) {
      // İçerik loglanmaz; belge süresi dolunca elle inceleme kuyruğunda görünür.
      this.logger.error('OCR sonucu beklenen biçimde değil');
      return;
    }
    const { failureCode, result, ...scope } = outcome.data;
    const parsed = failureCode === null ? ocrResultSchema.safeParse(result) : null;
    await this.database.withTenantContext(scope, async (tx) => {
      const own = and(
        eq(ocrExtractions.tenantId, scope.tenantId),
        eq(ocrExtractions.companyId, scope.companyId),
        eq(ocrExtractions.id, scope.extractionId),
      );
      const [row] = await tx.select().from(ocrExtractions).where(own).for('update');
      // Tekrar gelen, eski denemeye ait veya kullanıcının elle işlediği belgenin sonucu atlanır.
      if (!row || row.status !== 'QUEUED' || row.attempt !== scope.attempt) return;
      const version = row.version + 1;
      if (!parsed?.success) {
        const code = failureCode ?? 'INVALID_RESULT';
        await tx
          .update(ocrExtractions)
          .set({ status: 'MANUAL', failureCode: code, version })
          .where(own);
        await this.record(tx, scope, row.documentFileId, 'ocr.failed', { failureCode: code });
        return;
      }
      const raw = parsed.data;
      const { suggestion, overall, status } = buildSuggestion(raw, {
        currency: row.normalizedFieldsJson.currency,
        rates: await this.taxes.find(tx, scope, this.dateOf(raw)),
        counterpartyId: await this.cardOf(tx, scope, raw),
      });
      await tx
        .update(ocrExtractions)
        .set({
          status,
          rawJson: raw,
          suggestedJson: suggestion,
          normalizedFieldsJson: suggestion.fields,
          overallConfidence: overall.toFixed(4),
          version,
        })
        .where(own);
      await this.record(tx, scope, row.documentFileId, 'ocr.completed', { status });
    });
  }

  private dateOf({ fields }: OcrResult): string {
    const date = isoDateSchema.safeParse(fields.documentDate.value);
    return date.success ? date.data : new Date().toISOString().slice(0, 10);
  }

  private async cardOf(
    tx: Transaction,
    scope: OcrJobScope,
    { fields }: OcrResult,
  ): Promise<string | null> {
    if (!fields.supplierTaxId.value) return null;
    const [card] = await tx
      .select({ id: counterparties.id })
      .from(counterparties)
      .where(
        and(
          eq(counterparties.tenantId, scope.tenantId),
          eq(counterparties.companyId, scope.companyId),
          eq(counterparties.taxNumber, fields.supplierTaxId.value),
          eq(counterparties.isActive, true),
        ),
      )
      .limit(1);
    return card?.id ?? null;
  }

  private record(
    tx: Transaction,
    scope: OcrJobScope,
    fileId: string,
    action: string,
    after: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      action,
      entityType: 'document_file',
      entityId: fileId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after,
    });
  }
}
