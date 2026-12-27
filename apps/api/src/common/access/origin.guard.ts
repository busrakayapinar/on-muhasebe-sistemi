import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Env } from '../../config/env';
import { forbidden } from '../errors/app.exception';
import type { AppRequest } from './access.decorator';

export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const ANY_ORIGIN = Symbol('any-origin');
/** Yalnızca oturum çerezi kullanmayan uçlar için (imzalı webhook, ödeme formu dönüşü). */
export const AnyOrigin = () => SetMetadata(ANY_ORIGIN, true);

/** CSRF: durum değiştiren istek yalnızca kendi web adresimizden gelebilir. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AppRequest>();
    if (SAFE_METHODS.has(request.method)) return true;
    if (this.reflector.get<boolean | undefined>(ANY_ORIGIN, context.getHandler())) return true;
    if (request.headers.origin === this.config.get('WEB_ORIGIN', { infer: true })) return true;
    throw forbidden();
  }
}
