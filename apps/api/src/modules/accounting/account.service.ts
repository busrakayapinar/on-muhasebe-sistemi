import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { type Account, canHaveSubAccounts, type CreateSubAccountInput } from '@on-muhasebe/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AppException } from '../../common/errors/app.exception';
import { AuditService } from '../../common/audit/audit.service';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { accounts, bankRules, journalLines } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { DEFAULT_ACCOUNTS } from './default-accounts';
import { accountMissing, invalidField } from './journal.errors';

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
    await this.lock(tx, scope);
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

  /**
   * Kullanıcının kendi alt hesabı. Alt hesabı olan hesaba doğrudan kayıt yapılamadığından, kaydı
   * veya kuralı olan hesap ilk kez bölünemez: taslakları ve ters kayıtları çalışmaz olurdu.
   */
  async split(
    tx: Transaction,
    scope: CompanyScope,
    { parentId, name }: CreateSubAccountInput,
  ): Promise<Account> {
    await this.lock(tx, scope);
    const own = and(eq(accounts.tenantId, scope.tenantId), eq(accounts.companyId, scope.companyId));
    // Yeni fiş satırı bu satırı paylaşımlı kilitler; kilit alındıktan sonra hesaba kayıt giremez.
    const [parent] = await tx
      .select()
      .from(accounts)
      .where(and(own, eq(accounts.id, parentId)))
      .for('update');
    if (!parent) throw invalidField('parentId', 'NOT_FOUND', 'Hesap bulunamadı.');
    if (!parent.isActive || !canHaveSubAccounts(parent)) {
      throw invalidField('parentId', 'NOT_ALLOWED', 'Bu hesabın altına hesap açılamaz.');
    }
    const [child] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(own, eq(accounts.parentId, parent.id)))
      .limit(1);
    if (!child && (await this.isUsed(tx, scope, parent.id))) {
      throw new AppException(
        409,
        'ACCOUNT_IN_USE',
        `${parent.code} hesabında kayıt veya banka kuralı var; altına hesap açılamaz.`,
      );
    }
    const { id } = await this.createSubAccount(tx, scope, parent.code, name);
    await this.audit.record(tx, {
      action: 'account.created',
      entityType: 'account',
      entityId: id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: { parentCode: parent.code, name },
    });
    const created = (await this.find(tx, scope)).find((account) => account.id === id);
    if (!created) throw new Error('Alt hesap okunamadı');
    return created;
  }

  private async isUsed(tx: Transaction, scope: CompanyScope, id: string): Promise<boolean> {
    for (const table of [journalLines, bankRules]) {
      const [row] = await tx
        .select({ id: table.id })
        .from(table)
        .where(
          and(
            eq(table.tenantId, scope.tenantId),
            eq(table.companyId, scope.companyId),
            eq(table.accountId, id),
          ),
        )
        .limit(1);
      if (row) return true;
    }
    return false;
  }

  /** Üst hesabın altına sıradaki alt hesabı açar: 102 → 102.01, 102.02 … */
  async createSubAccount(
    tx: Transaction,
    scope: CompanyScope,
    parentCode: string,
    name: string,
  ): Promise<{ id: string; code: string }> {
    await this.lock(tx, scope);
    const own = and(eq(accounts.tenantId, scope.tenantId), eq(accounts.companyId, scope.companyId));
    const [parent] = await tx
      .select()
      .from(accounts)
      .where(and(own, eq(accounts.code, parentCode)));
    if (!parent) throw accountMissing(parentCode);
    const children = await tx
      .select({ code: accounts.code })
      .from(accounts)
      .where(and(own, eq(accounts.parentId, parent.id)));
    const last = Math.max(0, ...children.map(({ code }) => Number(code.split('.').at(-1))));
    const code = `${parentCode}.${String(last + 1).padStart(2, '0')}`;
    const [row] = await tx
      .insert(accounts)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        code,
        name,
        type: parent.type,
        parentId: parent.id,
      })
      .returning({ id: accounts.id, code: accounts.code });
    if (!row) throw new Error('Alt hesap açılamadı');
    return row;
  }

  /** Bağlı olduğu kasa/banka kaydıyla aynı adı ve durumu taşır. */
  async updateSubAccount(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    values: { name: string; isActive: boolean },
  ): Promise<void> {
    await tx
      .update(accounts)
      .set({ ...values, version: sql`${accounts.version} + 1` })
      .where(
        and(
          eq(accounts.tenantId, scope.tenantId),
          eq(accounts.companyId, scope.companyId),
          eq(accounts.id, id),
        ),
      );
  }

  private async lock(tx: Transaction, scope: CompanyScope): Promise<void> {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`accounts:${scope.companyId}`}, 0))`,
    );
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
