import { CanActivate, ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { AppException } from '../errors/app.exception';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import type { AppRequest } from './access.decorator';

const WINDOW_SECONDS = 60;

/**
 * Bütün uçların genel sınırı. Giriş ve MFA sınırlarının tersine Redis'e ulaşılamazsa istek geçer:
 * önbellek arızası bütün ürünü durdurmamalı.
 */
@Injectable()
export class ApiLimit {
  private readonly logger = new Logger(ApiLimit.name);

  constructor(private readonly limiter: RateLimiter) {}

  async consume(name: string, subject: string, max: number): Promise<boolean> {
    try {
      await this.limiter.consume({ name, subject, max, windowSeconds: WINDOW_SECONDS });
    } catch (err) {
      if (err instanceof AppException && err.getStatus() === 429) throw err;
      this.logger.warn({ err }, 'Genel istek sınırı uygulanamadı');
    }
    return true;
  }
}

/** Oturum sorgusundan önce çalışır; sahte çerezli yağmur veritabanına ulaşmaz. */
@Injectable()
export class IpRateLimitGuard implements CanActivate {
  constructor(
    private readonly limit: ApiLimit,
    private readonly config: ConfigService<Env, true>,
  ) {}

  canActivate(context: ExecutionContext): Promise<boolean> | boolean {
    // Vekil sunucuya güvenilmiyorsa bütün istekler aynı adresten gelir; ortak sınır herkesi keserdi.
    if (this.config.get('TRUST_PROXY', { infer: true }) !== 'true') return true;
    const { ip = '' } = context.switchToHttp().getRequest<AppRequest>();
    return this.limit.consume('api-ip', ip, this.config.get('API_RATE_LIMIT_IP', { infer: true }));
  }
}

/** AuthGuard'dan sonra çalışır: aynı ofisteki kullanıcılar birbirinin hakkını tüketmez. */
@Injectable()
export class UserRateLimitGuard implements CanActivate {
  constructor(
    private readonly limit: ApiLimit,
    private readonly config: ConfigService<Env, true>,
  ) {}

  canActivate(context: ExecutionContext): Promise<boolean> | boolean {
    const { auth } = context.switchToHttp().getRequest<AppRequest>();
    if (!auth) return true;
    const max = this.config.get('API_RATE_LIMIT_USER', { infer: true });
    return this.limit.consume('api-user', auth.userId, max);
  }
}
