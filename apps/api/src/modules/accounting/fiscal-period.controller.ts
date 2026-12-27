import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ChangePeriodInput,
  changePeriodSchema,
  type FiscalPeriod,
  fiscalPeriodQuerySchema,
  type FiscalPeriodStatus,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FiscalPeriodService } from './fiscal-period.service';

type Periods = Promise<{ data: FiscalPeriod[] }>;
const changeBody = new ZodPipe(changePeriodSchema);

@ApiTags('fiscal-periods')
@Controller('companies/:companyId/fiscal-periods')
export class FiscalPeriodController {
  constructor(
    private readonly periods: FiscalPeriodService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('company.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(fiscalPeriodQuerySchema)) query: { year: number },
  ): Periods {
    return this.periods.list(scope, query.year);
  }

  @Post('soft-close')
  @RequirePermission('period.soft_close')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  softClose(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(changeBody) body: ChangePeriodInput,
  ): Periods {
    return this.change(request, scope, body, 'SOFT_CLOSED');
  }

  @Post('reopen')
  @RequirePermission('period.soft_close')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  reopen(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(changeBody) body: ChangePeriodInput,
  ): Periods {
    return this.change(request, scope, body, 'OPEN');
  }

  @Post('lock')
  @RequirePermission('period.lock')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  lock(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(changeBody) body: ChangePeriodInput,
  ): Periods {
    return this.change(request, scope, body, 'LOCKED');
  }

  private change(
    request: AppRequest,
    scope: CompanyScope,
    body: ChangePeriodInput,
    status: FiscalPeriodStatus,
  ): Periods {
    return this.idempotency.execute(request, scope, (tx) =>
      this.periods.change(tx, scope, body, status),
    );
  }
}
