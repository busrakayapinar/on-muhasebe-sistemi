import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  blankReviewFields,
  type ContentUrl,
  type Currency,
  type DocumentFileType,
  MAX_DOCUMENT_BYTES,
  type RequestUploadInput,
  type UploadTicket,
} from '@on-muhasebe/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { documentFiles, ocrExtractions } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { QuotaService } from '../billing';
import { detectFileType } from './file-type';
import { OcrQueue } from './ocr.queue';
import { displayStatus } from './ocr.status';

const UPLOADS_PER_WINDOW = 100;
const UPLOAD_WINDOW_SECONDS = 15 * 60;

const EXTENSIONS: Record<DocumentFileType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

type FileRow = typeof documentFiles.$inferSelect;
export interface CheckedFile {
  id: string;
  s3Key: string;
  sha256: string;
}

const fileInvalid = (issue: string, message: string) =>
  new AppException(422, 'FILE_INVALID', message, [{ field: 'file', issue }]);

/** Yükleme: imzalı adres → içerik denetimi → kalıcı yola taşıma → OCR kuyruğu (ADR-009). */
@Injectable()
export class DocumentFileService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly limiter: RateLimiter,
    private readonly queue: OcrQueue,
    private readonly quota: QuotaService,
  ) {}

  async assertAllowed(scope: CompanyScope, { sizeBytes }: RequestUploadInput): Promise<void> {
    if (sizeBytes > MAX_DOCUMENT_BYTES) {
      throw new AppException(413, 'FILE_TOO_LARGE', 'Belge 15 MB sınırını aşıyor.', [
        { field: 'sizeBytes', issue: 'TOO_LARGE' },
      ]);
    }
    await this.limiter.consume({
      name: 'document-upload',
      subject: scope.companyId,
      max: UPLOADS_PER_WINDOW,
      windowSeconds: UPLOAD_WINDOW_SECONDS,
    });
  }

  async register(
    tx: Transaction,
    scope: CompanyScope,
    { fileName, mimeType, sizeBytes }: RequestUploadInput,
  ): Promise<{ id: string }> {
    const [row] = await tx
      .insert(documentFiles)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        originalName: fileName,
        mimeType,
        sizeBytes,
        uploadedBy: scope.userId,
      })
      .returning({ id: documentFiles.id });
    if (!row) throw new Error('Belge kaydı oluşturulamadı');
    // Dosya adı kişisel veri taşıyabilir; denetim izine yazılmaz.
    await this.record(tx, scope, 'document_file.upload_requested', row.id, { mimeType, sizeBytes });
    return row;
  }

  async ticket(
    scope: CompanyScope,
    id: string,
    { mimeType, sizeBytes }: RequestUploadInput,
  ): Promise<UploadTicket> {
    return {
      id,
      uploadUrl: await this.storage.uploadUrl(this.uploadKey(scope, id), mimeType, sizeBytes),
    };
  }

  /**
   * Yüklenen nesneyi indirip denetler ve kalıcı yola kendisi yazar. İmzalı adres bir süre daha
   * geçerlidir; kalıcı kopya ayrı yolda olduğu için denetlenen içerik sonradan değiştirilemez.
   * Daha önce denetlenmiş dosyada `null` döner.
   */
  async inspect(scope: CompanyScope, id: string): Promise<CheckedFile | null> {
    const file = await this.database.withTenantContext(scope, (tx) => this.find(tx, scope, id));
    if (file.scanStatus === 'VERIFIED') {
      this.audit.markHandled();
      return null;
    }
    if (file.scanStatus === 'REJECTED') {
      throw fileInvalid('REJECTED', 'Bu dosya kabul edilmedi. Belgeyi yeniden yükleyin.');
    }
    const uploadKey = this.uploadKey(scope, id);
    const content = await this.storage.read(uploadKey);
    if (!content) throw fileInvalid('NOT_UPLOADED', 'Dosya henüz yüklenmemiş.');
    if (content.length !== file.sizeBytes || detectFileType(content) !== file.mimeType) {
      await this.reject(scope, id);
      await this.storage.discard(uploadKey);
      throw fileInvalid(
        'TYPE_MISMATCH',
        'Dosyanın içeriği PDF, JPG, PNG veya WEBP değil ya da uzantısıyla uyuşmuyor.',
      );
    }
    const sha256 = createHash('sha256').update(content).digest('hex');
    // Özet yolun parçasıdır: eş zamanlı iki bildirim farklı içeriği aynı yola yazamaz.
    const s3Key = `${this.prefix(scope)}/documents/${id}/${sha256}.${EXTENSIONS[file.mimeType]}`;
    await this.storage.write(s3Key, file.mimeType, content);
    return { id, s3Key, sha256 };
  }

  /** Denetlenen dosyayı inceleme kuyruğuna ekler. Eş zamanlı ikinci bildirim yeni iş açmaz. */
  async accept(
    tx: Transaction,
    scope: CompanyScope,
    { id, s3Key, sha256 }: CheckedFile,
  ): Promise<{ extractionId: string | null }> {
    const [file] = await tx
      .update(documentFiles)
      .set({ s3Key, sha256Hash: sha256, scanStatus: 'VERIFIED' })
      .where(this.pending(scope, id))
      .returning({ id: documentFiles.id, sizeBytes: documentFiles.sizeBytes });
    if (!file) {
      this.audit.markHandled();
      return { extractionId: null };
    }
    await this.quota.consumeDocument(tx, scope.tenantId, file.sizeBytes);
    const [row] = await tx
      .insert(ocrExtractions)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        documentFileId: id,
        status: 'QUEUED',
        normalizedFieldsJson: blankReviewFields(scope.baseCurrency as Currency),
      })
      .returning({ id: ocrExtractions.id });
    if (!row) throw new Error('OCR kaydı oluşturulamadı');
    await this.record(tx, scope, 'document_file.verified', id, { sha256 });
    return { extractionId: row.id };
  }

  /** E-posta eki gibi sunucuya doğrudan gelen içeriği kalıcı yola yazar. */
  async store(
    scope: CompanyScope,
    content: Buffer,
    mimeType: DocumentFileType,
  ): Promise<CheckedFile> {
    const id = randomUUID();
    const sha256 = createHash('sha256').update(content).digest('hex');
    const s3Key = `${this.prefix(scope)}/documents/${id}/${sha256}.${EXTENSIONS[mimeType]}`;
    await this.storage.write(s3Key, mimeType, content);
    return { id, s3Key, sha256 };
  }

  /** Saklanan içeriği belge olarak kaydeder; kota ve inceleme adımları yüklemeyle aynıdır. */
  async acceptStored(
    tx: Transaction,
    scope: CompanyScope,
    file: CheckedFile,
    { fileName, mimeType, sizeBytes }: RequestUploadInput,
  ): Promise<{ extractionId: string | null }> {
    await tx.insert(documentFiles).values({
      id: file.id,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      originalName: fileName,
      mimeType,
      sizeBytes,
      uploadedBy: scope.userId,
    });
    return this.accept(tx, scope, file);
  }

  /** Kaydedilemeyen içerik depoda kalmasın. */
  async discardStored({ s3Key }: CheckedFile): Promise<void> {
    await this.storage.discard(s3Key);
  }

  /** Geçici nesne ancak kayıt tamamlanınca silinir; arada çökme olursa bildirim yinelenebilir. */
  async discardUpload(scope: CompanyScope, id: string): Promise<void> {
    await this.storage.discard(this.uploadKey(scope, id));
  }

  async requeue(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
  ): Promise<{ extractionId: string }> {
    const [row] = await tx
      .select({ extraction: ocrExtractions, status: displayStatus })
      .from(ocrExtractions)
      .where(and(this.ownExtraction(scope), eq(ocrExtractions.documentFileId, id)))
      .for('update');
    if (!row) throw notFound();
    if (row.status !== 'MANUAL') {
      throw new AppException(409, 'OCR_STATE_INVALID', 'Bu belge şu anda yeniden okunamaz.');
    }
    const attempt = row.extraction.attempt + 1;
    await tx
      .update(ocrExtractions)
      .set({
        status: 'QUEUED',
        failureCode: null,
        queuedAt: sql`now()`,
        attempt,
        version: row.extraction.version + 1,
      })
      .where(and(this.ownExtraction(scope), eq(ocrExtractions.id, row.extraction.id)));
    await this.record(tx, scope, 'ocr.retried', id, { attempt });
    return { extractionId: row.extraction.id };
  }

  /**
   * Transaction bittikten sonra çağrılır; işi alan worker kaydı mutlaka bulur. Tekrar oynatılan
   * istek aynı iş kimliğini taşıdığı için bekleyen belge ikinci kez okunmaz.
   */
  async enqueue(scope: CompanyScope, extractionId: string): Promise<void> {
    const mine = and(this.ownExtraction(scope), eq(ocrExtractions.id, extractionId));
    const [row] = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select({ attempt: ocrExtractions.attempt, status: displayStatus, file: documentFiles })
        .from(ocrExtractions)
        .innerJoin(documentFiles, eq(documentFiles.id, ocrExtractions.documentFileId))
        .where(mine),
    );
    if (!row?.file.s3Key || row.status !== 'QUEUED') return;
    const added = await this.queue.add({
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      userId: scope.userId,
      extractionId,
      attempt: row.attempt,
      s3Key: row.file.s3Key,
      mimeType: row.file.mimeType,
    });
    if (added) return;
    await this.database.withTenantContext(scope, async (tx) => {
      await tx
        .update(ocrExtractions)
        .set({ status: 'MANUAL', failureCode: 'QUEUE_UNAVAILABLE' })
        .where(and(mine, eq(ocrExtractions.status, 'QUEUED')));
      await this.record(tx, scope, 'ocr.failed', row.file.id, { failureCode: 'QUEUE_UNAVAILABLE' });
    });
  }

  async contentUrl(scope: CompanyScope, id: string): Promise<ContentUrl> {
    const file = await this.database.withTenantContext(scope, (tx) => this.find(tx, scope, id));
    if (file.scanStatus !== 'VERIFIED' || !file.s3Key) throw notFound();
    return { url: await this.storage.viewUrl(file.s3Key, file.mimeType) };
  }

  private async reject(scope: CompanyScope, id: string): Promise<void> {
    await this.database.withTenantContext(scope, async (tx) => {
      await tx.update(documentFiles).set({ scanStatus: 'REJECTED' }).where(this.pending(scope, id));
      await this.record(tx, scope, 'document_file.rejected', id, {});
    });
  }

  private async find(tx: Transaction, scope: CompanyScope, id: string): Promise<FileRow> {
    const [row] = await tx
      .select()
      .from(documentFiles)
      .where(and(this.own(scope), eq(documentFiles.id, id)));
    if (!row) throw notFound();
    return row;
  }

  private prefix({ tenantId, companyId }: CompanyScope): string {
    return `tenants/${tenantId}/companies/${companyId}`;
  }

  private uploadKey(scope: CompanyScope, id: string): string {
    return `${this.prefix(scope)}/uploads/${id}`;
  }

  private own(scope: CompanyScope) {
    return and(
      eq(documentFiles.tenantId, scope.tenantId),
      eq(documentFiles.companyId, scope.companyId),
    );
  }

  private pending(scope: CompanyScope, id: string) {
    return and(this.own(scope), eq(documentFiles.id, id), eq(documentFiles.scanStatus, 'PENDING'));
  }

  private ownExtraction(scope: CompanyScope) {
    return and(
      eq(ocrExtractions.tenantId, scope.tenantId),
      eq(ocrExtractions.companyId, scope.companyId),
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
