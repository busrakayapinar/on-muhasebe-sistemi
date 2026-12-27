import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type Counterparty,
  type CounterpartyList,
  type CreateCounterpartyInput,
  createCounterpartySchema,
  type SearchCounterpartiesInput,
  searchCounterpartiesSchema,
  type UpdateCounterpartyInput,
  updateCounterpartySchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { AuditExempt } from '../../common/audit/audit-log.interceptor';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { UuidParamPipe } from '../../common/validation/uuid-param.pipe';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CounterpartyService } from './counterparty.service';

const IdempotencyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });

@ApiTags('counterparties')
@Controller('companies/:companyId/counterparties')
export class CounterpartyController {
  constructor(
    private readonly counterparties: CounterpartyService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Yalnızca okur. Aranan metin VKN olabileceği için URL yerine gövdede taşınır. */
  @Post('search')
  @RequirePermission('company.read')
  @AuditExempt()
  @HttpCode(200)
  search(
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(searchCounterpartiesSchema)) body: SearchCounterpartiesInput,
  ): Promise<CounterpartyList> {
    return this.counterparties.search(scope, body);
  }

  @Get(':id')
  @RequirePermission('company.read')
  get(
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<Counterparty> {
    return this.counterparties.get(scope, id);
  }

  @Post()
  @RequirePermission('counterparty.manage')
  @IdempotencyHeader()
  create(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(createCounterpartySchema)) body: CreateCounterpartyInput,
  ): Promise<Counterparty> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.counterparties.create(tx, scope, body),
    );
  }

  @Patch(':id')
  @RequirePermission('counterparty.manage')
  @IdempotencyHeader()
  update(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
    @Body(new ZodPipe(updateCounterpartySchema)) body: UpdateCounterpartyInput,
  ): Promise<Counterparty> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.counterparties.update(tx, scope, id, body),
    );
  }

  @Delete(':id')
  @RequirePermission('counterparty.manage')
  @HttpCode(204)
  @IdempotencyHeader()
  remove(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Param('id', UuidParamPipe) id: string,
  ): Promise<void> {
    return this.idempotency.execute(request, scope, (tx) =>
      this.counterparties.remove(tx, scope, id),
    );
  }
}
