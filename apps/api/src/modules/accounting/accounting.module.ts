import { Module } from '@nestjs/common';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { ExchangeRateController } from './exchange-rate.controller';
import { ExchangeRateService } from './exchange-rate.service';
import { FiscalPeriodController } from './fiscal-period.controller';
import { FiscalPeriodService } from './fiscal-period.service';
import { JournalController } from './journal.controller';
import { JournalReader } from './journal.reader';
import { LedgerService } from './ledger.service';
import { TaxRateController } from './tax-rate.controller';
import { TaxRateService } from './tax-rate.service';
import { TcmbClient } from './tcmb.client';

@Module({
  controllers: [
    AccountController,
    ExchangeRateController,
    FiscalPeriodController,
    JournalController,
    TaxRateController,
  ],
  providers: [
    AccountService,
    ExchangeRateService,
    FiscalPeriodService,
    JournalReader,
    LedgerService,
    TaxRateService,
    TcmbClient,
  ],
  exports: [AccountService, JournalReader, LedgerService, TaxRateService],
})
export class AccountingModule {}
