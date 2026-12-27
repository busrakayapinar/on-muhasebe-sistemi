import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type CreateTransferInput,
  createTransferSchema,
  type CreateTreasuryAccountInput,
  createTreasuryAccountSchema,
  type JournalEntry,
  type TreasuryAccount,
  type UpdateTreasuryAccountInput,
  updateTreasuryAccountSchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { JournalReader } from '../accounting';
import { TreasuryService } from './treasury.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('treasury')
@Controller('companies/:companyId')
export class TreasuryController {
  constructor(
    private readonly treasury: TreasuryService,
    private readonly journal: JournalReader,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Az sayıda satır olduğu ve toplamlar birlikte gösterildiği için sayfalanmaz. */
  @Get('treasury-accounts')
  @RequirePermission('company.read')
  list(@CurrentCompany() scope: CompanyScope): Promise<{ data: TreasuryAccount[] }> {
    return this.treasury.list(scope);
  }

  @Post('treasury-accounts')
  @RequirePermission('treasury.manage')
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createTreasuryAccountSchema)) body: CreateTreasuryAccountInput,
  ): Promise<TreasuryAccount> {
    return this.idempotency.execute(request, scope, (tx) => this.treasury.create(tx, scope, body));
  }

  @Patch('treasury-accounts/:id')
  @RequirePermission('treasury.manage')
  @IdempotencyHeader()
  update(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(updateTreasuryAccountSchema)) body: UpdateTreasuryAccountInput,
  ): Promise<TreasuryAccount> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.treasury.update(tx, scope, id, body),
    );
  }

  @Post('treasury-transfers')
  @RequirePermission('treasury.transact')
  @IdempotencyHeader()
  transfer(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createTransferSchema)) body: CreateTransferInput,
  ): Promise<JournalEntry> {
    return this.idempotency.execute(request, scope, async (tx, key) =>
      this.journal.find(tx, scope, await this.treasury.transfer(tx, scope, key, body)),
    );
  }
}
