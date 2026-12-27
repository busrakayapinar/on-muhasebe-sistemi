import { Module } from '@nestjs/common';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { ExchangeRateController } from './exchange-rate.controller';
import { ExchangeRateService } from './exchange-rate.service';
import { TaxRateController } from './tax-rate.controller';
import { TaxRateService } from './tax-rate.service';
import { TcmbClient } from './tcmb.client';

@Module({
  controllers: [AccountController, ExchangeRateController, TaxRateController],
  providers: [AccountService, ExchangeRateService, TaxRateService, TcmbClient],
  exports: [AccountService],
})
export class AccountingModule {}
