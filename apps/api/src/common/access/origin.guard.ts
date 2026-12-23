import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { forbidden } from '../errors/app.exception';
import type { AppRequest } from './access.decorator';

export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** CSRF: durum değiştiren istek yalnızca kendi web adresimizden gelebilir. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Env, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AppRequest>();
    if (SAFE_METHODS.has(request.method)) return true;
    if (request.headers.origin === this.config.get('WEB_ORIGIN', { infer: true })) return true;
    throw forbidden();
  }
}
