import { Injectable, Logger } from '@nestjs/common';
import type { Health } from '@on-muhasebe/shared';
import { AppException } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { RedisService } from '../../infrastructure/redis/redis.service';

const TIMEOUT_MS = 3000;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    private readonly storage: StorageService,
  ) {}

  async check(): Promise<Health> {
    const [database, redis, storage] = await Promise.all([
      this.probe('database', () => this.database.ping()),
      this.probe('redis', () => this.redis.ping()),
      this.probe('storage', () => this.storage.ping()),
    ]);
    // Depo arızası API'yi trafikten çıkarmaz; izleme aracı `storage` alanına bakar.
    const down = Object.entries({ database, redis }).filter(([, status]) => status === 'down');
    if (down.length > 0) {
      throw new AppException(
        503,
        'SERVICE_UNAVAILABLE',
        'Hizmet geçici olarak kullanılamıyor.',
        down.map(([field]) => ({ field, issue: 'DOWN' })),
      );
    }
    return { status: 'ok', checks: { database, redis, storage } };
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
