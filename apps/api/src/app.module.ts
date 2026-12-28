import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { OriginGuard } from './common/access/origin.guard';
import { ApiLimit, IpRateLimitGuard, UserRateLimitGuard } from './common/access/rate-limit.guard';
import { AuditLogInterceptor } from './common/audit/audit-log.interceptor';
import { createHttpLoggerOptions } from './common/logging/logger.options';
import { type Env, parseEnv } from './config/env';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { AccountingModule } from './modules/accounting';
import { AssistantModule } from './modules/assistant';
import { AuthGuard, AuthModule } from './modules/auth';
import { BillingModule } from './modules/billing';
import { CounterpartyModule } from './modules/counterparty';
import { DocumentModule } from './modules/document';
import { EInvoiceModule } from './modules/einvoice';
import { HealthModule } from './modules/health';
import { InboxModule } from './modules/inbox';
import { ReconciliationModule } from './modules/reconciliation';
import { ReportingModule } from './modules/reporting';
import { PlatformModule } from './modules/platform';
import { PermissionGuard, TenantMembershipGuard, TenantModule } from './modules/tenant';
import { TenantExportModule } from './modules/tenant-export';
import { TreasuryModule } from './modules/treasury';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolve(__dirname, '../../../.env'),
      validate: parseEnv,
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        pinoHttp: createHttpLoggerOptions(config.get('LOG_LEVEL', { infer: true })),
      }),
    }),
    InfrastructureModule,
    AuthModule,
    BillingModule,
    TenantModule,
    AccountingModule,
    CounterpartyModule,
    TreasuryModule,
    DocumentModule,
    ReconciliationModule,
    InboxModule,
    EInvoiceModule,
    ReportingModule,
    AssistantModule,
    TenantExportModule,
    PlatformModule,
    HealthModule,
  ],
  providers: [
    ApiLimit,
    // Sıra önemlidir: IP sınırı → köken → oturum/MFA → kullanıcı sınırı → tenant üyeliği → izin (RBAC_MATRIX Bölüm 4).
    { provide: APP_GUARD, useClass: IpRateLimitGuard },
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useClass: UserRateLimitGuard },
    { provide: APP_GUARD, useExisting: TenantMembershipGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditLogInterceptor },
  ],
})
export class AppModule {}
