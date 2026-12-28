import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { MfaState, Permission, TenantFeature, TenantRole } from '@on-muhasebe/shared';
import type { Request } from 'express';
import type { TenantScope } from '../../infrastructure/database/tenant-context';

/**
 * Her uç erişim seviyesini açıkça bildirir; bildirmeyen uç reddedilir.
 * - public: oturum gerekmez
 * - session: parola doğru, MFA adımı eksik olabilir
 * - user: oturum ve gerekiyorsa MFA tamam
 * - tenant: ayrıca aktif tenant üyeliği var
 * - platform: platform yöneticisi, panel için ayrıca doğrulanmış ve 15 dakikadır boşta değil
 */
export type AccessLevel = 'public' | 'session' | 'user' | 'tenant' | 'platform';
export interface AccessRule {
  level: AccessLevel;
  permission?: Permission;
}

export const ACCESS_RULE = Symbol('access-rule');
const access = (rule: AccessRule) => SetMetadata(ACCESS_RULE, rule);

export const Public = () => access({ level: 'public' });
export const PartialSession = () => access({ level: 'session' });
export const SignedIn = () => access({ level: 'user' });
export const PlatformAdmin = () => access({ level: 'platform' });
export const TenantMember = () => access({ level: 'tenant' });
export const RequirePermission = (permission: Permission) =>
  access({ level: 'tenant', permission });

export const REQUIRED_FEATURE = Symbol('required-feature');
/** Bölüm, hesap için kapatılmışsa uç 403 döner (ADR-014). */
export const RequireFeature = (feature: TenantFeature) => SetMetadata(REQUIRED_FEATURE, feature);

export interface AuthContext {
  sessionId: string;
  userId: string;
  mfaState: MfaState;
  mfaEnabled: boolean;
  activeTenantId: string | null;
  isPlatformAdmin: boolean;
  platformSeenAt: Date | null;
  breakGlassId: string | null;
}

export interface TenantContext extends TenantScope {
  /** Tenant düzeyinde yalnızca sahip rol taşır; şirket yolunda o şirketteki roldür. */
  role: TenantRole | null;
  /** Üyelik değil, onaylı destek erişimi: salt okunur, tek şirket ve her istek kaydedilir. */
  breakGlassId?: string;
  /** Yalnızca şirket yolunda dolu. */
  baseCurrency?: string;
  disabledFeatures?: TenantFeature[];
}

export interface AppRequest extends Request {
  auth?: AuthContext;
  tenant?: TenantContext;
}

function required<T>(value: T | undefined): T {
  // Guard çalışmadıysa bu bir programlama hatasıdır; istek devam etmemeli.
  if (value === undefined) throw new Error('Erişim bağlamı kurulmamış');
  return value;
}

export const Auth = createParamDecorator((_: unknown, context: ExecutionContext) =>
  required(context.switchToHttp().getRequest<AppRequest>().auth),
);
export const Tenant = createParamDecorator((_: unknown, context: ExecutionContext) =>
  required(context.switchToHttp().getRequest<AppRequest>().tenant),
);
