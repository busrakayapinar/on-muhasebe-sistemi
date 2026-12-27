import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { OriginGuard } from './common/access/origin.guard';
import { AuditLogInterceptor } from './common/audit/audit-log.interceptor';
import { createHttpLoggerOptions } from './common/logging/logger.options';
import { type Env, parseEnv } from './config/env';
import { InfrastructureModule } from './infrastructure/infrastructure.module';
import { AccountingModule } from './modules/accounting';
import { AssistantModule } from './modules/assistant';
import { AuthGuard, AuthModule } from './modules/auth';
import { CounterpartyModule } from './modules/counterparty';
import { DocumentModule } from './modules/document';
import { HealthModule } from './modules/health';
import { ReportingModule } from './modules/reporting';
import { PermissionGuard, TenantMembershipGuard, TenantModule } from './modules/tenant';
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
    TenantModule,
    AccountingModule,
    CounterpartyModule,
    TreasuryModule,
    DocumentModule,
    ReportingModule,
    AssistantModule,
    HealthModule,
  ],
  providers: [
    // Sıra önemlidir: köken → oturum/MFA → tenant üyeliği → izin (RBAC_MATRIX Bölüm 4).
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useExisting: TenantMembershipGuard },
    { provide: APP_GUARD, useExisting: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditLogInterceptor },
  ],
})
export class AppModule {}
