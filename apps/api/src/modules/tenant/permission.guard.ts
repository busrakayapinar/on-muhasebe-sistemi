import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, supportCan, uuidSchema } from '@on-muhasebe/shared';
import {
  ACCESS_RULE,
  type AccessRule,
  type AppRequest,
  type TenantContext,
} from '../../common/access/access.decorator';
import { SAFE_METHODS } from '../../common/access/origin.guard';
import { AuditService } from '../../common/audit/audit.service';
import { SecretsService } from '../../common/crypto/secrets.service';
import { forbidden, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { CompanyAccess } from './company-access';

/**
 * URL'deki `companyId` için rolü çözer (RBAC_MATRIX Bölüm 4). Kullanıcının göremediği şirket
 * 404, görünen şirkette yetersiz izin 403 alır.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: CompanyAccess,
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly secrets: SecretsService,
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
      const { breakGlassId, companyId: allowed } = request.tenant;
      if (breakGlassId && companyId !== allowed) throw notFound();
      const company = await this.access.company(request.tenant, companyId);
      if (!company) throw notFound();
      request.tenant = company;
    }
    const { role } = request.tenant;
    if (rule.permission && !(role && hasPermission(role, rule.permission))) throw forbidden();
    const { tenant } = request;
    if (tenant.breakGlassId) {
      const allowed = rule.permission
        ? supportCan(rule.permission)
        : SAFE_METHODS.has(request.method);
      if (!allowed) throw forbidden();
      await this.recordSupport(request, tenant, tenant.breakGlassId);
    }
    return true;
  }

  /** Kayıt yanıttan önce yazılır; yazılamazsa veri de gösterilmez. */
  private async recordSupport(request: AppRequest, tenant: TenantContext, breakGlassId: string) {
    const { userId, tenantId, companyId } = tenant;
    await this.database.withTenantContext(tenant, (tx) =>
      this.audit.record(tx, {
        action: 'support.data_viewed',
        entityType: 'break_glass',
        entityId: breakGlassId,
        actorUserId: userId,
        tenantId,
        companyId,
        // Sorgu dizesi yazılmaz; yol yalnızca kayıt kimliklerini taşır.
        after: { path: request.path.replace(/^\/api\/v1/, '') },
        ipHash: this.secrets.keyedHash(request.ip ?? ''),
      }),
    );
  }
}
