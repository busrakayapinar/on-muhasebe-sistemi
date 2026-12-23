import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq } from 'drizzle-orm';
import {
  ACCESS_RULE,
  type AccessRule,
  type AppRequest,
} from '../../common/access/access.decorator';
import { AppException, unauthenticated } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { roles, tenantMemberships, tenants } from '../../infrastructure/database/schema';

/** Oturumdaki aktif tenant'a üyeliği her istekte veritabanından doğrular. */
@Injectable()
export class TenantMembershipGuard implements CanActivate {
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
    if (!request.auth) throw unauthenticated();
    const { userId, activeTenantId: tenantId } = request.auth;
    const membership = tenantId ? await this.findMembership(userId, tenantId) : undefined;
    if (!tenantId || !membership) {
      throw new AppException(403, 'TENANT_REQUIRED', 'Önce çalışacağınız hesabı seçin.');
    }
    const role = membership.role === 'TENANT_OWNER' ? 'TENANT_OWNER' : null;
    request.tenant = { userId, tenantId, role };
    return true;
  }

  private async findMembership(userId: string, tenantId: string) {
    const [row] = await this.database.withTenantContext({ userId, tenantId }, (tx) =>
      tx
        .select({ role: roles.code })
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
    return row;
  }
}
