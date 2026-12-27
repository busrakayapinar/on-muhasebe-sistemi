import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, type TenantRole, uuidSchema } from '@on-muhasebe/shared';
import { and, eq } from 'drizzle-orm';
import {
  ACCESS_RULE,
  type AccessRule,
  type AppRequest,
  type TenantContext,
} from '../../common/access/access.decorator';
import { forbidden, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { companies, companyPermissions } from '../../infrastructure/database/schema';

/**
 * URL'deki `companyId` için rolü çözer (RBAC_MATRIX Bölüm 4). Kullanıcının göremediği şirket
 * 404, görünen şirkette yetersiz izin 403 alır.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (rule.level !== 'tenant') return true;

    const request = context.switchToHttp().getRequest<AppRequest>();
    if (!request.tenant) throw forbidden();
    const companyId = request.params.companyId;
    if (companyId !== undefined) {
      if (typeof companyId !== 'string' || !uuidSchema.safeParse(companyId).success) {
        throw notFound();
      }
      const company = await this.findCompany(request.tenant, companyId);
      if (!company?.role) throw notFound();
      request.tenant = { ...request.tenant, companyId, ...company };
    }
    const { role } = request.tenant;
    if (rule.permission && !(role && hasPermission(role, rule.permission))) throw forbidden();
    return true;
  }

  private async findCompany(tenant: TenantContext, companyId: string) {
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
    if (!row) return null;
    const role = tenant.role ?? (row.permissionSet as TenantRole | null);
    return { role, baseCurrency: row.baseCurrency };
  }
}
