import { Injectable } from '@nestjs/common';
import {
  type ApproveReviewInput,
  createDocumentSchema,
  type DocumentFile,
  type DocumentFileList,
  type DocumentFileQuery,
  type DocumentFileSummary,
  type Duplicate,
  MIN_CONFIDENCE,
  type OcrStatus,
  type OcrWarning,
  positiveAmountSchema,
  reviewChanges,
  type ReviewFields,
  reviewToDocument,
  sameAmount,
  type SaveReviewInput,
  totalsAgree,
  uuidSchema,
} from '@on-muhasebe/shared';
import { and, desc, eq, lt, ne, notInArray, or, type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { CursorService } from '../../common/cursor/cursor.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  counterparties,
  documentFiles,
  documentStates,
  financialDocuments,
  ocrExtractions,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { invalidField } from '../accounting';
import { DocumentService } from './document.service';
import { displayStatus } from './ocr.status';

type FileRow = typeof documentFiles.$inferSelect;
type ExtractionRow = typeof ocrExtractions.$inferSelect;
interface Row {
  file: FileRow;
  extraction: ExtractionRow;
  status: OcrStatus;
}

const CLOSED: OcrStatus[] = ['APPROVED', 'DISCARDED'];
const MAX_DUPLICATES = 5;

/** İnceleme kuyruğu. OCR çıktısı taslaktır; gider belgesini yalnızca `approve` oluşturur. */
@Injectable()
export class DocumentReviewService {
  constructor(
    private readonly database: DatabaseService,
    private readonly cursors: CursorService,
    private readonly audit: AuditService,
    private readonly documents: DocumentService,
  ) {}

  async list(scope: CompanyScope, query: DocumentFileQuery): Promise<DocumentFileList> {
    const filter = ['document-files', scope.companyId, query.state];
    const [at, id] = this.cursors.decode(query.cursor, filter);
    const before =
      at && id ? sql`'epoch'::timestamptz + ${at}::bigint * interval '1 microsecond'` : undefined;
    const where = and(
      query.state === 'PENDING'
        ? notInArray(ocrExtractions.status, CLOSED)
        : eq(ocrExtractions.status, query.state),
      before && id
        ? or(
            lt(ocrExtractions.createdAt, before),
            and(eq(ocrExtractions.createdAt, before), lt(ocrExtractions.id, id)),
          )
        : undefined,
    );
    return this.database.withTenantContext(scope, async (tx) => {
      const rows = await this.select(tx, scope, where)
        .orderBy(desc(ocrExtractions.createdAt), desc(ocrExtractions.id))
        .limit(query.limit + 1);
      const { data, page } = this.cursors.page(rows, query.limit, filter, (last) => [
        last.position,
        last.extraction.id,
      ]);
      return { data: data.map(toSummary), page };
    });
  }

  get(scope: CompanyScope, id: string): Promise<DocumentFile> {
    return this.database.withTenantContext(scope, (tx) => this.find(tx, scope, id));
  }

  async find(tx: Transaction, scope: CompanyScope, id: string): Promise<DocumentFile> {
    const [row] = await this.select(tx, scope, eq(documentFiles.id, id));
    if (!row) throw notFound();
    const { extraction } = row;
    const fields = extraction.normalizedFieldsJson;
    const open = !CLOSED.includes(row.status);
    return {
      ...toSummary(row),
      fields,
      suggested: extraction.suggestedJson?.fields ?? null,
      confidences: extraction.suggestedJson?.confidences ?? {},
      warnings: open ? await this.warnings(tx, scope, extraction) : [],
      duplicates: open ? await this.duplicates(tx, scope, row.file, fields) : [],
      corrections: extraction.correctionsJson,
      documentId: extraction.financialDocumentId,
    };
  }

  /** Düzeltmeleri kim ve ne zaman bilgisiyle ekler; kesin kayıt oluşturmaz. */
  async save(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    { version, fields }: SaveReviewInput,
  ): Promise<void> {
    const { extraction, status } = await this.lockOpen(tx, scope, id, version);
    await this.write(tx, scope, id, extraction, fields, {
      status: status === 'READY' ? 'READY' : 'NEEDS_REVIEW',
    });
  }

  async approve(
    tx: Transaction,
    scope: CompanyScope,
    key: string,
    id: string,
    input: ApproveReviewInput,
  ): Promise<void> {
    // Aynı şirketin eş zamanlı onayları sıraya girer; iki kopya aynı anda denetimi geçemez.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ocr-approve:${scope.companyId}`}, 0))`,
    );
    const { extraction, file } = await this.lockOpen(tx, scope, id, input.version);
    const { fields } = input;
    if (fields.withholding) {
      throw new AppException(
        422,
        'WITHHOLDING_NOT_SUPPORTED',
        'Tevkifatlı belge henüz kaydedilemiyor.',
        [{ field: 'withholding', issue: 'NOT_SUPPORTED' }],
      );
    }
    const document = createDocumentSchema.safeParse(reviewToDocument(fields, input.overrideReason));
    if (!document.success) {
      throw new AppException(
        400,
        'VALIDATION_FAILED',
        'Gönderilen bilgiler geçersiz.',
        document.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          issue: issue.code.toUpperCase(),
        })),
      );
    }
    if (!positiveAmountSchema.safeParse(fields.payableTotal).success) {
      throw invalidField('payableTotal', 'REQUIRED', 'Belgede yazan toplamı girin.');
    }
    const duplicates = await this.duplicates(tx, scope, file, fields);
    if (duplicates.length > 0 && !input.acceptDuplicate) {
      throw new AppException(
        409,
        'DUPLICATE_SUSPECTED',
        'Bu belge daha önce yüklenmiş veya kaydedilmiş görünüyor.',
      );
    }

    const documentId = await this.documents.create(tx, scope, key, document.data);
    const { payableTotal } = await this.documents.find(tx, scope, documentId);
    const differs = !sameAmount(fields.payableTotal, payableTotal);
    if (differs && !input.acceptDifference) {
      // Hata transaction'ı geri alır; oluşturulan belge kalmaz.
      throw new AppException(
        422,
        'OCR_TOTAL_MISMATCH',
        'Hesaplanan toplam, belgede yazan toplamdan farklı.',
        [
          {
            field: 'payableTotal',
            issue: 'MISMATCH',
            meta: { printed: fields.payableTotal, calculated: payableTotal },
          },
        ],
      );
    }
    await this.write(tx, scope, id, extraction, fields, {
      status: 'APPROVED',
      financialDocumentId: documentId,
      duplicateOfDocumentId: duplicates.find(({ kind }) => kind === 'DOCUMENT')?.id ?? null,
    });
    await this.record(tx, scope, 'ocr.approved', id, {
      documentId,
      acceptedDuplicate: duplicates.length > 0,
      acceptedDifference: differs,
    });
  }

  async discard(tx: Transaction, scope: CompanyScope, id: string): Promise<void> {
    const { extraction } = await this.lockOpen(tx, scope, id);
    await tx
      .update(ocrExtractions)
      .set({
        status: 'DISCARDED',
        reviewedBy: scope.userId,
        reviewedAt: new Date(),
        version: extraction.version + 1,
      })
      .where(this.ownExtraction(scope, extraction.id));
    await this.record(tx, scope, 'ocr.discarded', id, {});
  }

  // --- Yardımcılar ---

  private async write(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    extraction: ExtractionRow,
    fields: ReviewFields,
    change: Partial<typeof ocrExtractions.$inferInsert>,
  ): Promise<void> {
    const at = new Date();
    const changes = reviewChanges(extraction.normalizedFieldsJson, fields);
    await tx
      .update(ocrExtractions)
      .set({
        ...change,
        normalizedFieldsJson: fields,
        correctionsJson: [
          ...extraction.correctionsJson,
          ...(changes.length > 0 ? [{ at: at.toISOString(), by: scope.userId, changes }] : []),
        ],
        reviewedBy: scope.userId,
        reviewedAt: at,
        version: extraction.version + 1,
      })
      .where(this.ownExtraction(scope, extraction.id));
    // Değerler belge içeriğidir; denetim izine yalnızca alan adları yazılır.
    await this.record(tx, scope, 'ocr.reviewed', id, {
      changedFields: changes.map(({ field }) => field),
    });
  }

  private async lockOpen(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    version?: number,
  ): Promise<Row> {
    const [row] = await this.select(tx, scope, eq(documentFiles.id, id)).for('update', {
      of: ocrExtractions,
    });
    if (!row) throw notFound();
    if (CLOSED.includes(row.status) || row.status === 'QUEUED') {
      throw new AppException(
        409,
        'OCR_STATE_INVALID',
        row.status === 'QUEUED'
          ? 'Belge hâlâ okunuyor. Biraz sonra tekrar deneyin.'
          : 'Bu belgenin incelemesi tamamlanmış.',
      );
    }
    if (version !== undefined && row.extraction.version !== version) {
      throw new AppException(
        409,
        'VERSION_CONFLICT',
        'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
      );
    }
    return row;
  }

  private async warnings(
    tx: Transaction,
    scope: CompanyScope,
    { rawJson, suggestedJson, normalizedFieldsJson: fields }: ExtractionRow,
  ): Promise<OcrWarning[]> {
    const warnings: OcrWarning[] = [];
    if (rawJson && suggestedJson) {
      const { netTotal, vatTotal, payableTotal } = rawJson.fields;
      if (Object.values(suggestedJson.confidences).some((value) => value < MIN_CONFIDENCE)) {
        warnings.push('LOW_CONFIDENCE');
      }
      if (!totalsAgree(netTotal.value, vatTotal.value, payableTotal.value)) {
        warnings.push('TOTAL_MISMATCH');
      }
    }
    if (fields.withholding) warnings.push('WITHHOLDING');
    if (fields.supplierTaxId) {
      const [company] = await tx
        .select({ taxNumber: companies.taxNumber })
        .from(companies)
        .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)));
      if (company?.taxNumber === fields.supplierTaxId) warnings.push('OWN_DOCUMENT');
    }
    return warnings;
  }

  /**
   * Yalnızca aynı şirkette aranır; başka mükellefin belgesi gösterilmez. Aynı dosya (SHA-256),
   * aynı satıcı, belge no ve toplamla bekleyen başka dosya ve kayıtlı belge bildirilir.
   */
  private async duplicates(
    tx: Transaction,
    scope: CompanyScope,
    file: FileRow,
    fields: ReviewFields,
  ): Promise<Duplicate[]> {
    const { supplierTaxId, documentNo, payableTotal, counterpartyId, documentType } = fields;
    const total = positiveAmountSchema.safeParse(payableTotal).success ? payableTotal : null;
    const json = ocrExtractions.normalizedFieldsJson;
    const files = await tx
      .select({
        id: documentFiles.id,
        label: documentFiles.originalName,
        at: documentFiles.createdAt,
      })
      .from(documentFiles)
      .innerJoin(ocrExtractions, eq(ocrExtractions.documentFileId, documentFiles.id))
      .leftJoin(documentStates, eq(documentStates.documentId, ocrExtractions.financialDocumentId))
      .where(
        and(
          this.own(scope),
          ne(documentFiles.id, file.id),
          ne(ocrExtractions.status, 'DISCARDED'),
          // Ters kaydı alınan belge yeniden yüklenebilir.
          sql`${documentStates.status} IS DISTINCT FROM 'REVERSED'`,
          or(
            eq(documentFiles.sha256Hash, file.sha256Hash ?? ''),
            supplierTaxId && documentNo && total
              ? and(
                  notInArray(ocrExtractions.status, CLOSED),
                  sql`${json} ->> 'supplierTaxId' = ${supplierTaxId}`,
                  sql`upper(${json} ->> 'documentNo') = upper(${documentNo})`,
                  // Yarım kalan incelemede tutar sayı olmayabilir; CASE çevirme hatasını önler.
                  sql`CASE WHEN ${json} ->> 'payableTotal' ~ '^[0-9]{1,15}([.][0-9]{1,4})?$'
                    THEN (${json} ->> 'payableTotal')::numeric = ${total}::numeric ELSE false END`,
                )
              : undefined,
          ),
        ),
      )
      .orderBy(desc(documentFiles.createdAt))
      .limit(MAX_DUPLICATES);

    const suppliers = [
      ...(supplierTaxId ? [eq(counterparties.taxNumber, supplierTaxId)] : []),
      ...(uuidSchema.safeParse(counterpartyId).success
        ? [eq(counterparties.id, counterpartyId)]
        : []),
    ];
    // Fiş numaraları her gün baştan başlar; fişte toplam da aynı olmalıdır.
    const comparable = documentNo && suppliers.length > 0 && (documentType === 'INVOICE' || total);
    const known = comparable
      ? await tx
          .select({
            id: financialDocuments.id,
            label: financialDocuments.documentNo,
            date: financialDocuments.documentDate,
          })
          .from(financialDocuments)
          .innerJoin(counterparties, eq(counterparties.id, financialDocuments.counterpartyId))
          .innerJoin(documentStates, eq(documentStates.documentId, financialDocuments.id))
          .where(
            and(
              eq(financialDocuments.tenantId, scope.tenantId),
              eq(financialDocuments.companyId, scope.companyId),
              eq(financialDocuments.direction, 'INCOMING'),
              sql`upper(${financialDocuments.documentNo}) = upper(${documentNo})`,
              or(...suppliers),
              ne(documentStates.status, 'REVERSED'),
              documentType === 'RECEIPT' && total
                ? eq(financialDocuments.payableTotal, total)
                : undefined,
            ),
          )
          .limit(MAX_DUPLICATES)
      : [];
    return [
      ...known.map(({ id, label, date }) => ({
        kind: 'DOCUMENT' as const,
        id,
        label: label ?? '',
        date,
      })),
      ...files.map(({ id, label, at }) => ({
        kind: 'FILE' as const,
        id,
        label,
        date: at.toISOString().slice(0, 10),
      })),
    ];
  }

  private select(tx: Transaction, scope: CompanyScope, where: SQL | undefined) {
    return tx
      .select({
        file: documentFiles,
        extraction: ocrExtractions,
        status: displayStatus,
        // PostgreSQL zamanı mikrosaniye taşır; imleç aynı hassasiyette olmalıdır.
        position: sql<string>`(extract(epoch FROM ${ocrExtractions.createdAt}) * 1000000)::bigint::text`,
      })
      .from(ocrExtractions)
      .innerJoin(
        documentFiles,
        and(
          eq(documentFiles.tenantId, ocrExtractions.tenantId),
          eq(documentFiles.companyId, ocrExtractions.companyId),
          eq(documentFiles.id, ocrExtractions.documentFileId),
        ),
      )
      .where(and(this.own(scope), where))
      .$dynamic();
  }

  private own(scope: CompanyScope) {
    return and(
      eq(documentFiles.tenantId, scope.tenantId),
      eq(documentFiles.companyId, scope.companyId),
    );
  }

  private ownExtraction(scope: CompanyScope, id: string) {
    return and(
      eq(ocrExtractions.tenantId, scope.tenantId),
      eq(ocrExtractions.companyId, scope.companyId),
      eq(ocrExtractions.id, id),
    );
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    after: Record<string, unknown>,
  ) {
    return this.audit.record(tx, {
      action,
      entityType: 'document_file',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after,
    });
  }
}

const toSummary = ({ file, extraction, status }: Row): DocumentFileSummary => {
  const { supplierName, documentNo, documentDate, payableTotal, currency } =
    extraction.normalizedFieldsJson;
  return {
    id: file.id,
    fileName: file.originalName,
    mimeType: file.mimeType,
    uploadedAt: file.createdAt.toISOString(),
    status,
    supplierName,
    documentNo,
    documentDate,
    payableTotal,
    currency,
    version: extraction.version,
  };
};
