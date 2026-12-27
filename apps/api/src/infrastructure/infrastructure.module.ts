import { Global, Module } from '@nestjs/common';
import { AuditService } from '../common/audit/audit.service';
import { SecretsService } from '../common/crypto/secrets.service';
import { CursorService } from '../common/cursor/cursor.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { DatabaseService } from './database/database.service';
import { MailService } from './mail/mail.service';
import { MetricsService } from './redis/metrics.service';
import { RateLimiter } from './redis/rate-limiter.service';
import { RedisService } from './redis/redis.service';
import { StorageService } from './storage/storage.service';

const services = [
  DatabaseService,
  RedisService,
  RateLimiter,
  MetricsService,
  MailService,
  SecretsService,
  CursorService,
  AuditService,
  IdempotencyService,
  StorageService,
];

@Global()
@Module({ providers: services, exports: services })
export class InfrastructureModule {}
