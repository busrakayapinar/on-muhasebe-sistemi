import { Injectable, Logger } from '@nestjs/common';
import { SecretsService } from '../../common/crypto/secrets.service';
import { AppException } from '../../common/errors/app.exception';
import { RedisService } from './redis.service';

export interface RateLimit {
  name: string;
  /** E-posta, IP gibi ayırt edici değerler; Redis'e yalnızca anahtarlı özeti yazılır. */
  subject: string;
  max: number;
  windowSeconds: number;
}

/**
 * Deneme, işlemden ÖNCE sayılır; eşzamanlı istekler sınırı aşamaz. Redis'e ulaşılamazsa
 * istek reddedilir (güvenli taraf).
 */
@Injectable()
export class RateLimiter {
  private readonly logger = new Logger(RateLimiter.name);

  constructor(
    private readonly redis: RedisService,
    private readonly secrets: SecretsService,
  ) {}

  async consume(...limits: RateLimit[]): Promise<void> {
    const results = await this.guarded(() =>
      Promise.all(
        limits.map(async (limit) => ({
          limit,
          ...(await this.redis.increment(this.key(limit), limit.windowSeconds)),
        })),
      ),
    );
    const blocked = results.filter(({ count, limit }) => count > limit.max);
    if (blocked.length === 0) return;
    throw new AppException(
      429,
      'RATE_LIMITED',
      'Çok fazla deneme yapıldı. Lütfen bir süre sonra tekrar deneyin.',
      [],
      Math.max(...blocked.map(({ ttlSeconds }) => ttlSeconds)),
    );
  }

  /** Başarılı işlemden sonra sayacı sıfırlar. */
  async reset(...limits: RateLimit[]): Promise<void> {
    await this.guarded(() => this.redis.remove(limits.map((limit) => this.key(limit))));
  }

  private key({ name, subject }: RateLimit): string {
    return `auth:limit:${name}:${this.secrets.keyedHash(subject)}`;
  }

  private async guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.logger.error({ err }, 'Deneme sınırı kontrol edilemedi');
      throw new AppException(503, 'SERVICE_UNAVAILABLE', 'Hizmet geçici olarak kullanılamıyor.');
    }
  }
}
