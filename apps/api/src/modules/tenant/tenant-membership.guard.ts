import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { TenantFeature } from '@on-muhasebe/shared';
import {
  ACCESS_RULE,
  type AccessRule,
  type AppRequest,
  REQUIRED_FEATURE,
} from '../../common/access/access.decorator';
import { AppException, unauthenticated } from '../../common/errors/app.exception';
import { SessionService } from '../auth';
import { CompanyAccess } from './company-access';

/** Oturumdaki aktif tenant'a üyeliği her istekte veritabanından doğrular. */
@Injectable()
export class TenantMembershipGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: CompanyAccess,
    private readonly sessions: SessionService,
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
    const support = await this.sessions.support(request.auth);
    if (support) {
      await this.sessions.touchPlatform(request.auth);
      request.tenant = {
        userId,
        tenantId: support.tenantId,
        // RLS bağlamı baştan tek şirkete kilitlidir.
        companyId: support.companyId,
        role: 'READ_ONLY_AUDITOR',
        breakGlassId: support.id,
      };
      return true;
    }
    const tenant = tenantId ? await this.access.membership(userId, tenantId) : null;
    if (!tenant) {
      throw new AppException(403, 'TENANT_REQUIRED', 'Önce çalışacağınız hesabı seçin.');
    }
    const feature = this.reflector.getAllAndOverride<TenantFeature | undefined>(REQUIRED_FEATURE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (feature && tenant.disabledFeatures?.includes(feature)) {
      throw new AppException(403, 'FEATURE_DISABLED', 'Bu bölüm hesabınız için henüz açılmadı.');
    }
    request.tenant = tenant;
    return true;
  }
}
