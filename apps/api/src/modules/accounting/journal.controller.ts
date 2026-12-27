import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type CreateJournalEntryInput,
  createJournalEntrySchema,
  type JournalEntry,
  type JournalEntryList,
  type JournalEntryQuery,
  journalEntryQuerySchema,
  type PostJournalEntryInput,
  postJournalEntrySchema,
  type ReverseJournalEntryInput,
  reverseJournalEntrySchema,
  type UpdateJournalEntryInput,
  updateJournalEntrySchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { JournalReader } from './journal.reader';
import { LedgerService } from './ledger.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('journal-entries')
@Controller('companies/:companyId/journal-entries')
export class JournalController {
  constructor(
    private readonly ledger: LedgerService,
    private readonly reader: JournalReader,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('company.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(journalEntryQuerySchema)) query: JournalEntryQuery,
  ): Promise<JournalEntryList> {
    return this.reader.list(scope, query);
  }

  @Get(':id')
  @RequirePermission('company.read')
  get(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<JournalEntry> {
    return this.reader.get(scope, id);
  }

  /** Her zaman taslak oluşturur; onay ayrı bir istektir. */
  @Post()
  @RequirePermission('journal.draft')
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createJournalEntrySchema)) body: CreateJournalEntryInput,
  ): Promise<JournalEntry> {
    return this.idempotency.execute(request, scope, async (tx, key) => {
      const { id } = await this.ledger.createManual(tx, scope, key, body);
      return this.reader.find(tx, scope, id);
    });
  }

  @Patch(':id')
  @RequirePermission('journal.draft')
  @IdempotencyHeader()
  update(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(updateJournalEntrySchema)) body: UpdateJournalEntryInput,
  ): Promise<JournalEntry> {
    return this.idempotency.execute(request, scope, async (tx) => {
      await this.ledger.updateDraft(tx, scope, id, body);
      return this.reader.find(tx, scope, id);
    });
  }

  @Delete(':id')
  @RequirePermission('journal.draft')
  @HttpCode(204)
  @IdempotencyHeader()
  remove(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) => this.ledger.deleteDraft(tx, scope, id));
  }

  @Post(':id/post')
  @RequirePermission('journal.post')
  @HttpCode(200)
  @IdempotencyHeader()
  post(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(postJournalEntrySchema)) body: PostJournalEntryInput,
  ): Promise<JournalEntry> {
    return this.idempotency.execute(request, scope, async (tx) => {
      await this.ledger.post(tx, scope, id, body);
      return this.reader.find(tx, scope, id);
    });
  }

  /** Oluşan ters kaydı döner. */
  @Post(':id/reverse')
  @RequirePermission('journal.reverse')
  @HttpCode(201)
  @IdempotencyHeader()
  reverse(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(reverseJournalEntrySchema)) body: ReverseJournalEntryInput,
  ): Promise<JournalEntry> {
    return this.idempotency.execute(request, scope, async (tx, key) => {
      const reversal = await this.ledger.createReversalEntry(tx, scope, key, id, body);
      return this.reader.find(tx, scope, reversal.id);
    });
  }
}
