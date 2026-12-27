import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { idempotencyRecords } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import type { AppRequest, TenantContext } from '../access/access.decorator';
import { AuditService } from '../audit/audit.service';
import { sha256 } from '../crypto/tokens';
import { AppException } from '../errors/app.exception';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TTL_MS = 24 * 60 * 60 * 1000;

/**
 * API_CONVENTIONS Bölüm 5. Anahtar, iş verisiyle aynı transaction'da saklanır; işlem geri
 * alınırsa anahtar da geri alınır. Yetki, guard'larda her tekrar için yeniden doğrulanmıştır.
 */
@Injectable()
export class IdempotencyService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /**
   * `run` yalnızca ilk istekte çalışır. Dönen değer yoksa yanıt 204'tür. `key`, süresiz koruma
   * isteyen kayıtlar (yevmiye fişi) içindir.
   */
  async execute<T extends object | void>(
    request: AppRequest,
    scope: TenantContext,
    run: (tx: Transaction, key: string) => Promise<T>,
  ): Promise<T> {
    const response = request.res as Response;
    const key = request.header('idempotency-key')?.toLowerCase();
    if (!key || !UUID_V4.test(key)) {
      throw new AppException(
        400,
        'IDEMPOTENCY_KEY_REQUIRED',
        'İstek kimliği eksik veya geçersiz. Sayfayı yenileyip tekrar deneyin.',
      );
    }
    const requestHash = sha256(
      `${request.method}\n${request.path}\n${JSON.stringify(request.body ?? null)}`,
    );
    const { tenantId, userId } = scope;

    return this.database.withTenantContext(scope, async (tx) => {
      const { rows } = await tx.execute<{ locked: boolean }>(
        sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`${tenantId}:${userId}:${key}`}, 0)) AS locked`,
      );
      if (!rows[0]?.locked) {
        throw new AppException(409, 'IDEMPOTENCY_IN_PROGRESS', 'Aynı istek hâlâ işleniyor.');
      }
      const own = and(
        eq(idempotencyRecords.tenantId, tenantId),
        eq(idempotencyRecords.userId, userId),
        eq(idempotencyRecords.key, key),
      );
      const [existing] = await tx.select().from(idempotencyRecords).where(own);
      if (existing && existing.expiresAt > new Date()) {
        if (existing.requestHash !== requestHash) {
          throw new AppException(
            422,
            'IDEMPOTENCY_KEY_REUSED',
            'Bu istek kimliği başka bir işlemde kullanılmış.',
          );
        }
        this.audit.markHandled();
        response.setHeader('Idempotency-Replayed', 'true');
        return (existing.responseJson ?? undefined) as T;
      }
      if (existing) await tx.delete(idempotencyRecords).where(own);

      const result = await run(tx, key);
      await tx.insert(idempotencyRecords).values({
        tenantId,
        userId,
        key,
        requestHash,
        status: 'COMPLETED',
        responseCode: response.statusCode,
        responseJson: result ?? null,
        expiresAt: new Date(Date.now() + TTL_MS),
      });
      return result;
    });
  }
}
