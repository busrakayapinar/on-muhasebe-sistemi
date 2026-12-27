import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type SetTaxRateInput,
  setTaxRateSchema,
  type TaxRate,
  taxRateQuerySchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { TaxRateService } from './tax-rate.service';

@ApiTags('tax-rates')
@Controller('companies/:companyId/tax-rates')
export class TaxRateController {
  constructor(
    private readonly taxRates: TaxRateService,
    private readonly idempotency: IdempotencyService,
  ) {}

  /** Oran sayısı azdır; seçim listelerinde tamamı gerektiği için sayfalanmaz. */
  @Get()
  @RequirePermission('company.read')
  async list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(taxRateQuerySchema)) query: { date?: string },
  ): Promise<{ data: TaxRate[] }> {
    return { data: await this.taxRates.list(scope, query.date) };
  }

  @Post()
  @RequirePermission('tax.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  set(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(setTaxRateSchema)) body: SetTaxRateInput,
  ): Promise<TaxRate> {
    return this.idempotency.execute(request, scope, (tx) => this.taxRates.set(tx, scope, body));
  }
}
