import { Injectable, Logger } from '@nestjs/common';
import type { Health } from '@on-muhasebe/shared';
import { AppException } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { RedisService } from '../../infrastructure/redis/redis.service';

const TIMEOUT_MS = 3000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<Health> {
    const [database, redis] = await Promise.all([
      this.probe('database', () => this.database.ping()),
      this.probe('redis', () => this.redis.ping()),
    ]);
    const checks = { database, redis };
    const down = Object.entries(checks).filter(([, status]) => status === 'down');
    if (down.length > 0) {
      throw new AppException(
        503,
        'SERVICE_UNAVAILABLE',
        'Hizmet geçici olarak kullanılamıyor.',
        down.map(([field]) => ({ field, issue: 'DOWN' })),
      );
    }
    return { status: 'ok', checks };
  }

  private async probe(name: string, ping: () => Promise<void>): Promise<'up' | 'down'> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Zaman aşımı')), TIMEOUT_MS);
    });
    try {
      await Promise.race([ping(), timeout]);
      return 'up';
    } catch (err) {
      this.logger.warn({ err, dependency: name }, 'Sağlık kontrolü başarısız');
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}
