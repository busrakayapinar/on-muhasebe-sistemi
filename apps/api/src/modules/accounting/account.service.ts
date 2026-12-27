import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Account } from '@on-muhasebe/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { accounts } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { DEFAULT_ACCOUNTS } from './default-accounts';

@Injectable()
export class AccountService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(scope: CompanyScope): Promise<Account[]> {
    return this.database.withTenantContext(scope, (tx) => this.find(tx, scope));
  }

  /**
   * Eksik varsayılan hesapları ekler, var olanlara dokunmaz. `tx`, bu şirketin RLS bağlamında
   * olmalıdır. Eklenen hesap sayısını döner.
   */
  async insertDefaults(
    tx: Transaction,
    { tenantId, companyId }: { tenantId: string; companyId: string },
  ): Promise<number> {
    const existing = await tx
      .select({ id: accounts.id, code: accounts.code })
      .from(accounts)
      .where(and(eq(accounts.tenantId, tenantId), eq(accounts.companyId, companyId)));
    const ids = new Map(existing.map(({ id, code }) => [code, id]));
    const missing = DEFAULT_ACCOUNTS.filter(({ code }) => !ids.has(code));
    if (missing.length === 0) return 0;
    for (const { code } of missing) ids.set(code, randomUUID());
    await tx.insert(accounts).values(
      missing.map(({ code, name, type, parentCode }) => ({
        id: ids.get(code),
        tenantId,
        companyId,
        code,
        name,
        type,
        parentId: parentCode === null ? null : ids.get(parentCode),
        isSystem: true,
      })),
    );
    return missing.length;
  }

  /** Hesap planı özelliğinden önce açılmış şirketler için. */
  async loadDefaults(tx: Transaction, scope: CompanyScope): Promise<{ data: Account[] }> {
    // Aynı anda iki istek gelirse ikincisi bekler ve eksik hesap bulmaz.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accounts:${scope.companyId}`}, 0))`,
    );
    const inserted = await this.insertDefaults(tx, scope);
    await this.audit.record(tx, {
      action: 'account.defaults_loaded',
      entityType: 'account',
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: { inserted },
    });
    return { data: await this.find(tx, scope) };
  }

  private find(tx: Transaction, scope: CompanyScope): Promise<Account[]> {
    return (
      tx
        .select({
          id: accounts.id,
          code: accounts.code,
          name: accounts.name,
          type: accounts.type,
          parentId: accounts.parentId,
          isSystem: accounts.isSystem,
          isActive: accounts.isActive,
          version: accounts.version,
        })
        .from(accounts)
        .where(and(eq(accounts.tenantId, scope.tenantId), eq(accounts.companyId, scope.companyId)))
        // Dil kurallarından bağımsız: 10 < 100 < 100.01 < 101
        .orderBy(sql`${accounts.code} COLLATE "C"`)
    );
  }
}
