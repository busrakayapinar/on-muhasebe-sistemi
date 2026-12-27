import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type CreateAllocationInput,
  createAllocationSchema,
  type CreateDocumentInput,
  createDocumentSchema,
  type CreatePaymentInput,
  createPaymentSchema,
  type DocumentList,
  type DocumentQuery,
  documentQuerySchema,
  type FinancialDocument,
  type JournalEntry,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { JournalReader } from '../accounting';
import { DocumentService } from './document.service';
import { PaymentService } from './payment.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

/** Onay izni olan kullanıcının kaydı hemen onaylanır; diğerlerininki taslak kalır. */
@ApiTags('documents')
@Controller('companies/:companyId')
export class DocumentController {
  constructor(
    private readonly documents: DocumentService,
    private readonly payments: PaymentService,
    private readonly journal: JournalReader,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get('documents')
  @RequirePermission('company.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(documentQuerySchema)) query: DocumentQuery,
  ): Promise<DocumentList> {
    return this.documents.list(scope, query);
  }

  @Get('documents/:id')
  @RequirePermission('company.read')
  get(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<FinancialDocument> {
    return this.documents.get(scope, id);
  }

  @Post('documents')
  @RequirePermission('journal.draft')
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createDocumentSchema)) body: CreateDocumentInput,
  ): Promise<FinancialDocument> {
    return this.idempotency.execute(request, scope, async (tx, key) =>
      this.documents.find(tx, scope, await this.documents.create(tx, scope, key, body)),
    );
  }

  @Post('documents/:id/allocations')
  @RequirePermission('journal.draft')
  @IdempotencyHeader()
  match(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(createAllocationSchema)) body: CreateAllocationInput,
  ): Promise<FinancialDocument> {
    return this.idempotency.execute(request, scope, async (tx) => {
      await this.documents.match(tx, scope, id, body);
      return this.documents.find(tx, scope, id);
    });
  }

  @Delete('documents/:id/allocations/:allocationId')
  @RequirePermission('journal.draft')
  @HttpCode(200)
  @IdempotencyHeader()
  unmatch(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Param('allocationId', UuidParamPipe) allocationId: string,
  ): Promise<FinancialDocument> {
    return this.idempotency.execute(request, scope, async (tx) => {
      await this.documents.unmatch(tx, scope, id, allocationId);
      return this.documents.find(tx, scope, id);
    });
  }

  /** Oluşan yevmiye fişini döner. */
  @Post('payments')
  @RequirePermission('journal.draft')
  @IdempotencyHeader()
  pay(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createPaymentSchema)) body: CreatePaymentInput,
  ): Promise<JournalEntry> {
    return this.idempotency.execute(request, scope, async (tx, key) =>
      this.journal.find(tx, scope, await this.payments.create(tx, scope, key, body)),
    );
  }
}
