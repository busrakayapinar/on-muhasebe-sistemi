import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable } from '@nestjs/common';
import { auditLogs } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { sanitize } from '../logging/sanitize';

export interface AuditStore {
  ipHash: string;
  recorded: boolean;
}

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | undefined;
  actorUserId?: string | undefined;
  tenantId?: string | undefined;
  companyId?: string | undefined;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  /** Yalnızca guard'lar verir; diğer kayıtlarda interceptor'dan gelir. */
  ipHash?: string;
}

export const auditStorage = new AsyncLocalStorage<AuditStore>();

@Injectable()
export class AuditService {
  /** Kayıt, anlattığı değişiklikle aynı transaction'da yazılır: biri yoksa diğeri de yoktur. */
  async record(tx: Transaction, entry: AuditEntry): Promise<void> {
    const store = auditStorage.getStore();
    await tx.insert(auditLogs).values({
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      actorUserId: entry.actorUserId,
      tenantId: entry.tenantId,
      companyId: entry.companyId,
      beforeJson: sanitize(entry.before),
      afterJson: sanitize(entry.after),
      ipHash: entry.ipHash ?? store?.ipHash,
    });
    this.markHandled();
  }

  /** Tekrar oynatılan yanıt yeni bir değişiklik yapmaz; ilk kaydı zaten vardır. */
  markHandled(): void {
    const store = auditStorage.getStore();
    if (store) store.recorded = true;
  }
}
