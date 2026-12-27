import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ACCESS_RULE,
  type AccessRule,
  type AppRequest,
} from '../../common/access/access.decorator';
import { forbidden } from '../../common/errors/app.exception';
import { SESSION_COOKIE, SessionService } from './session.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.getAllAndOverride<AccessRule | undefined>(ACCESS_RULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Erişim seviyesi bildirilmemiş uç kapalıdır.
    if (!rule) throw forbidden();
    if (rule.level === 'public') return true;

    const request = context.switchToHttp().getRequest<AppRequest>();
    const cookies = request.cookies as Record<string, unknown> | undefined;
    request.auth = await this.sessions.authenticate(cookies?.[SESSION_COOKIE]);
    if (rule.level !== 'session') this.sessions.assertMfa(request.auth);
    if (rule.level === 'platform') await this.sessions.assertPlatform(request.auth);
    return true;
  }
}
