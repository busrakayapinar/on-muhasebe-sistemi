import { Injectable } from '@nestjs/common';
import type { TenantRole } from '@on-muhasebe/shared';
import { and, eq } from 'drizzle-orm';
import type { TenantContext } from '../../common/access/access.decorator';
import type { CompanyScope } from '../../common/access/company-scope';
import { notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  companyPermissions,
  roles,
  tenantMemberships,
  tenants,
} from '../../infrastructure/database/schema';

/** Üyelik ve şirket rolünün veritabanındaki tek okunuşu; guard'lar ve servisler aynı kuralı kullanır. */
@Injectable()
export class CompanyAccess {
  constructor(private readonly database: DatabaseService) {}

  /** Etkin üyelik yoksa `null`; şirket rolü olan üyede `role` boştur. */
  async membership(userId: string, tenantId: string): Promise<TenantContext | null> {
    const [row] = await this.database.withTenantContext({ userId, tenantId }, (tx) =>
      tx
        .select({ role: roles.code, disabledFeatures: tenants.disabledFeatures })
        .from(tenantMemberships)
        .innerJoin(tenants, eq(tenants.id, tenantMemberships.tenantId))
        .leftJoin(roles, eq(roles.id, tenantMemberships.roleId))
        .where(
          and(
            eq(tenantMemberships.tenantId, tenantId),
            eq(tenantMemberships.userId, userId),
            eq(tenantMemberships.status, 'ACTIVE'),
            eq(tenants.status, 'ACTIVE'),
          ),
        ),
    );
    if (!row) return null;
    return {
      userId,
      tenantId,
      role: row.role === 'TENANT_OWNER' ? 'TENANT_OWNER' : null,
      disabledFeatures: row.disabledFeatures,
    };
  }

  async company(tenant: TenantContext, companyId: string): Promise<CompanyScope | null> {
    const [row] = await this.database.withTenantContext({ ...tenant, companyId }, (tx) =>
      tx
        .select({
          permissionSet: companyPermissions.permissionSet,
          baseCurrency: companies.baseCurrency,
        })
        .from(companies)
        .leftJoin(
          companyPermissions,
          and(
            eq(companyPermissions.tenantId, companies.tenantId),
            eq(companyPermissions.companyId, companies.id),
            eq(companyPermissions.userId, tenant.userId),
          ),
        )
        .where(and(eq(companies.tenantId, tenant.tenantId), eq(companies.id, companyId))),
    );
    const role = tenant.role ?? (row?.permissionSet as TenantRole | null | undefined);
    if (!row || !role) return null;
    return { ...tenant, companyId, role, baseCurrency: row.baseCurrency };
  }

  /** Verilen kapsama güvenmez; rolü ve üyeliği o anda yeniden okur. */
  async verify(scope: CompanyScope): Promise<CompanyScope> {
    const tenant = await this.membership(scope.userId, scope.tenantId);
    const company = tenant && (await this.company(tenant, scope.companyId));
    if (!company) throw notFound();
    return company;
  }
}
