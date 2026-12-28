import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ApproveReviewInput,
  approveReviewSchema,
  type ContentUrl,
  type DocumentFile,
  type DocumentFileList,
  type DocumentFileQuery,
  documentFileQuerySchema,
  type RequestUploadInput,
  requestUploadSchema,
  type SaveReviewInput,
  saveReviewSchema,
  type UploadTicket,
} from '@on-muhasebe/shared';
import {
  type AppRequest,
  RequireFeature,
  RequirePermission,
} from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { RequireQuota, UsageQuotaGuard } from '../billing';
import { DocumentFileService } from './document-file.service';
import { DocumentReviewService } from './document-review.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

/** Belge yükleme ve OCR inceleme kuyruğu. Onaya kadar deftere hiçbir kayıt yazılmaz (ADR-009). */
@ApiTags('document-files')
@Controller('companies/:companyId/document-files')
@RequireFeature('documentFiles')
export class DocumentFileController {
  constructor(
    private readonly files: DocumentFileService,
    private readonly reviews: DocumentReviewService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('document.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(documentFileQuerySchema)) query: DocumentFileQuery,
  ): Promise<DocumentFileList> {
    return this.reviews.list(scope, query);
  }

  @Get(':id')
  @RequirePermission('document.read')
  get(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<DocumentFile> {
    return this.reviews.get(scope, id);
  }

  /** Özgün belge için 5 dakikalık adres. */
  @Get(':id/content-url')
  @RequirePermission('document.read')
  contentUrl(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<ContentUrl> {
    return this.files.contentUrl(scope, id);
  }

  /** Dosyanın doğrudan depoya yükleneceği 5 dakikalık adresi verir. */
  @Post()
  @RequirePermission('document.upload')
  @RequireQuota('ocr', 'storage')
  @UseGuards(UsageQuotaGuard)
  @IdempotencyHeader()
  async requestUpload(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(requestUploadSchema)) body: RequestUploadInput,
  ): Promise<UploadTicket> {
    await this.files.assertAllowed(scope, body);
    const { id } = await this.idempotency.execute(request, scope, (tx) =>
      this.files.register(tx, scope, body),
    );
    // İmzalı adres, tekrar yanıtı için saklanan kayda girmesin diye dışarıda üretilir.
    return this.files.ticket(scope, id, body);
  }

  /** Yükleme bitti: içerik denetlenir ve belge OCR kuyruğuna girer. */
  @Post(':id/complete')
  @RequirePermission('document.upload')
  @HttpCode(202)
  @IdempotencyHeader()
  async complete(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<{ id: string }> {
    const checked = await this.files.inspect(scope, id);
    if (checked) {
      const { extractionId } = await this.idempotency.execute(request, scope, (tx) =>
        this.files.accept(tx, scope, checked),
      );
      if (extractionId) await this.files.enqueue(scope, extractionId);
      await this.files.discardUpload(scope, id);
    }
    return { id };
  }

  /** Worker'a ulaşamamış veya okunamamış belgeyi yeniden kuyruğa koyar. */
  @Post(':id/retry')
  @RequirePermission('ocr.review')
  @HttpCode(202)
  @IdempotencyHeader()
  async retry(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<{ id: string }> {
    const { extractionId } = await this.idempotency.execute(request, scope, (tx) =>
      this.files.requeue(tx, scope, id),
    );
    await this.files.enqueue(scope, extractionId);
    return { id };
  }

  @Patch(':id/review')
  @RequirePermission('ocr.review')
  @IdempotencyHeader()
  save(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(saveReviewSchema)) body: SaveReviewInput,
  ): Promise<DocumentFile> {
    return this.idempotency.execute(request, scope, async (tx) => {
      await this.reviews.save(tx, scope, id, body);
      return this.reviews.find(tx, scope, id);
    });
  }

  /** "Onayla ve Kaydet": gider belgesini ve yevmiye fişini oluşturan tek yol. */
  @Post(':id/approve')
  @RequirePermission('ocr.approve')
  @HttpCode(200)
  @IdempotencyHeader()
  approve(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(approveReviewSchema)) body: ApproveReviewInput,
  ): Promise<DocumentFile> {
    return this.idempotency.execute(request, scope, async (tx, key) => {
      await this.reviews.approve(tx, scope, key, id, body);
      return this.reviews.find(tx, scope, id);
    });
  }

  /** Belgeyi kuyruktan çıkarır; dosya ve kaydı silinmez. */
  @Post(':id/discard')
  @RequirePermission('ocr.review')
  @HttpCode(200)
  @IdempotencyHeader()
  discard(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<DocumentFile> {
    return this.idempotency.execute(request, scope, async (tx) => {
      await this.reviews.discard(tx, scope, id);
      return this.reviews.find(tx, scope, id);
    });
  }
}
