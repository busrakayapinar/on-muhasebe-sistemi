import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { QuotaMetric } from '@on-muhasebe/shared';
import type { AppRequest } from '../../common/access/access.decorator';
import { forbidden } from '../../common/errors/app.exception';
import { QuotaService } from './quota.service';

const QUOTA = Symbol('quota');
export const RequireQuota = (...metrics: QuotaMetric[]) => SetMetadata(QUOTA, metrics);

/**
 * Hakkı dolan hesabı işin başında uyarır. Kesin denetim yine servistedir (`QuotaService.reserve`);
 * bu guard yalnızca kullanıcının boşuna dosya yüklemesini önler.
 */
@Injectable()
export class UsageQuotaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly quota: QuotaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const metrics = this.reflector.get<QuotaMetric[] | undefined>(QUOTA, context.getHandler());
    const { tenant } = context.switchToHttp().getRequest<AppRequest>();
    if (!metrics || !tenant) throw forbidden();
    await this.quota.precheck(tenant, metrics);
    return true;
  }
}
