import { Injectable } from '@nestjs/common';
import {
  assignableRoles,
  type CompanyMember,
  type CompanyRole,
  type TenantMemberList,
} from '@on-muhasebe/shared';
import { and, asc, count, eq, isNull } from 'drizzle-orm';
import type { TenantContext } from '../../common/access/access.decorator';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, forbidden, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companyPermissions,
  invitations,
  roles,
  tenantMemberships,
  tenants,
  users,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { QuotaService } from '../billing';

@Injectable()
export class MemberService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly quota: QuotaService,
  ) {}

  async listTenant(scope: TenantContext): Promise<TenantMemberList['data']> {
    const rows = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select({
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          role: roles.code,
          status: tenantMemberships.status,
        })
        .from(tenantMemberships)
        .innerJoin(users, eq(users.id, tenantMemberships.userId))
        .leftJoin(roles, eq(roles.id, tenantMemberships.roleId))
        .where(eq(tenantMemberships.tenantId, scope.tenantId))
        .orderBy(asc(users.fullName)),
    );
    return rows.map(({ role, ...row }) => ({ ...row, isOwner: role === 'TENANT_OWNER' }));
  }

  async listCompany(scope: CompanyScope): Promise<CompanyMember[]> {
    const rows = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select({
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          role: companyPermissions.permissionSet,
        })
        .from(companyPermissions)
        .innerJoin(users, eq(users.id, companyPermissions.userId))
        .innerJoin(
          tenantMemberships,
          and(
            eq(tenantMemberships.tenantId, companyPermissions.tenantId),
            eq(tenantMemberships.userId, companyPermissions.userId),
            eq(tenantMemberships.status, 'ACTIVE'),
          ),
        )
        .where(
          and(
            eq(companyPermissions.tenantId, scope.tenantId),
            eq(companyPermissions.companyId, scope.companyId),
          ),
        )
        .orderBy(asc(users.fullName)),
    );
    return rows as CompanyMember[];
  }

  async changeRole(
    tx: Transaction,
    scope: CompanyScope,
    userId: string,
    role: CompanyRole,
  ): Promise<void> {
    const before = await this.manageableRole(tx, scope, userId);
    if (!canAssign(scope, role)) throw forbidden();
    await tx
      .update(companyPermissions)
      .set({ permissionSet: role })
      .where(this.permissionOf(scope, userId));
    await this.revokeInvitationsBy(tx, scope, userId);
    await this.audit.record(tx, {
      ...this.entry(scope, userId),
      action: 'member.role_changed',
      before: { role: before },
      after: { role },
    });
  }

  async removeFromCompany(tx: Transaction, scope: CompanyScope, userId: string): Promise<void> {
    const before = await this.manageableRole(tx, scope, userId);
    await tx.delete(companyPermissions).where(this.permissionOf(scope, userId));
    await this.revokeInvitationsBy(tx, scope, userId);
    await this.audit.record(tx, {
      ...this.entry(scope, userId),
      action: 'member.removed',
      before: { role: before },
    });
  }

  async changeStatus(
    tx: Transaction,
    scope: TenantContext,
    userId: string,
    status: 'ACTIVE' | 'DISABLED',
  ): Promise<void> {
    // Eşzamanlı iki istek son sahipleri birlikte kaldıramasın diye tenant satırı kilitlenir.
    await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, scope.tenantId))
      .for('update');
    const [member] = await tx
      .select({ status: tenantMemberships.status })
      .from(tenantMemberships)
      .where(
        and(eq(tenantMemberships.tenantId, scope.tenantId), eq(tenantMemberships.userId, userId)),
      );
    if (status === 'ACTIVE' && member?.status === 'DISABLED') {
      await this.quota.reserve(tx, scope.tenantId, { user: 1 });
    }
    const updated = await tx
      .update(tenantMemberships)
      .set({ status })
      .where(
        and(eq(tenantMemberships.tenantId, scope.tenantId), eq(tenantMemberships.userId, userId)),
      )
      .returning({ id: tenantMemberships.id });
    if (updated.length === 0) throw notFound();
    const [owners] = await tx
      .select({ total: count() })
      .from(tenantMemberships)
      .innerJoin(roles, eq(roles.id, tenantMemberships.roleId))
      .where(
        and(
          eq(tenantMemberships.tenantId, scope.tenantId),
          eq(tenantMemberships.status, 'ACTIVE'),
          eq(roles.code, 'TENANT_OWNER'),
        ),
      );
    if (!owners?.total) {
      throw new AppException(409, 'LAST_OWNER', 'Hesabın son sahibi kaldırılamaz.');
    }
    if (status === 'DISABLED') await this.revokeInvitationsBy(tx, scope, userId);
    await this.audit.record(tx, {
      ...this.entry(scope, userId),
      action: 'member.status_changed',
      after: { status },
    });
  }

  /** Kimse kendi rolünü değiştiremez; CompanyAdmin başka bir CompanyAdmin'e dokunamaz. */
  private async manageableRole(
    tx: Transaction,
    scope: CompanyScope,
    userId: string,
  ): Promise<CompanyRole> {
    const [row] = await tx
      .select({ role: companyPermissions.permissionSet })
      .from(companyPermissions)
      .where(this.permissionOf(scope, userId))
      .for('update');
    if (!row) throw notFound();
    const role = row.role as CompanyRole;
    if (userId === scope.userId || !canAssign(scope, role)) throw forbidden();
    return role;
  }

  /** Yetkisi değişen kişinin bekleyen davetleri, eski yetkisiyle üye ekleyemesin. */
  private async revokeInvitationsBy(tx: Transaction, scope: TenantContext, userId: string) {
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invitations.tenantId, scope.tenantId),
          scope.companyId ? eq(invitations.companyId, scope.companyId) : undefined,
          eq(invitations.invitedBy, userId),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      );
  }

  private permissionOf(scope: CompanyScope, userId: string) {
    return and(
      eq(companyPermissions.tenantId, scope.tenantId),
      eq(companyPermissions.companyId, scope.companyId),
      eq(companyPermissions.userId, userId),
    );
  }

  private entry(scope: TenantContext, userId: string) {
    return {
      entityType: 'user',
      entityId: userId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
    };
  }
}

export function canAssign(scope: TenantContext, role: CompanyRole): boolean {
  return scope.role !== null && assignableRoles(scope.role).includes(role);
}
