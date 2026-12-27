import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, uuidSchema } from '@on-muhasebe/shared';
import {
  ACCESS_RULE,
  type AccessRule,
  type AppRequest,
} from '../../common/access/access.decorator';
import { forbidden, notFound } from '../../common/errors/app.exception';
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
      const company = await this.access.company(request.tenant, companyId);
      if (!company) throw notFound();
      request.tenant = company;
    }
    const { role } = request.tenant;
    if (rule.permission && !(role && hasPermission(role, rule.permission))) throw forbidden();
    return true;
  }
}
