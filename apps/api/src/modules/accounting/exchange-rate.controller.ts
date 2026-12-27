import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  type ExchangeRate,
  type ExchangeRateList,
  exchangeRateQuerySchema,
  type ImportedRates,
  importExchangeRatesSchema,
  type SetExchangeRateInput,
  setExchangeRateSchema,
} from '@on-muhasebe/shared';
import { type AppRequest, RequirePermission } from '../../common/access/access.decorator';
import { type CompanyScope, CurrentCompany } from '../../common/access/company-scope';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ExchangeRateService } from './exchange-rate.service';
import { TcmbClient } from './tcmb.client';

@ApiTags('exchange-rates')
@Controller('companies/:companyId/exchange-rates')
export class ExchangeRateController {
  constructor(
    private readonly rates: ExchangeRateService,
    private readonly tcmb: TcmbClient,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get()
  @RequirePermission('company.read')
  list(
    @CurrentCompany() scope: CompanyScope,
    @Query(new ZodPipe(exchangeRateQuerySchema)) query: { page: number; pageSize: number },
  ): Promise<ExchangeRateList> {
    return this.rates.list(scope, query);
  }

  @Post()
  @RequirePermission('tax.manage')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  set(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(setExchangeRateSchema)) body: SetExchangeRateInput,
  ): Promise<ExchangeRate> {
    return this.idempotency.execute(request, scope, (tx) => this.rates.setManual(tx, scope, body));
  }

  @Post('tcmb-import')
  @RequirePermission('tax.manage')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async importTcmb(
    @Req() request: AppRequest,
    @CurrentCompany() scope: CompanyScope,
    @Body(new ZodPipe(importExchangeRatesSchema)) body: { date: string },
  ): Promise<ImportedRates> {
    this.rates.assertImportable(scope, body.date);
    // Dış istek, veritabanı bağlantısını bekletmemek için transaction dışında yapılır.
    const bulletin = await this.tcmb.fetchBulletin(body.date);
    return this.idempotency.execute(request, scope, (tx) =>
      this.rates.importBulletin(tx, scope, bulletin),
    );
  }
}
