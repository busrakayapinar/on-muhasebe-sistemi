import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingProviders } from './billing.provider';
import { BillingService } from './billing.service';
import { UsageQuotaGuard } from './quota.guard';
import { QuotaService } from './quota.service';
import { WebhookService } from './webhook.service';

@Module({
  controllers: [BillingController],
  providers: [BillingProviders, BillingService, QuotaService, UsageQuotaGuard, WebhookService],
  exports: [QuotaService, UsageQuotaGuard],
})
export class BillingModule {}
