import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { notFound } from '../errors/app.exception';
import type { AppRequest, TenantContext } from './access.decorator';

export type CompanyScope = TenantContext & { companyId: string; baseCurrency: string };

export function companyScope(scope: TenantContext | undefined): CompanyScope {
  if (!scope?.companyId || !scope.baseCurrency) throw notFound();
  return { ...scope, companyId: scope.companyId, baseCurrency: scope.baseCurrency };
}

/** URL'deki `companyId` için PermissionGuard'ın doğruladığı kapsam. */
export const CurrentCompany = createParamDecorator((_: unknown, context: ExecutionContext) =>
  companyScope(context.switchToHttp().getRequest<AppRequest>().tenant),
);
