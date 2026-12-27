import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Env } from '../../config/env';

// Süre yalnızca ilk denemede başlar; sonraki denemeler kilidi uzatmaz.
const INCREMENT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}`;

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly client: Redis;

  constructor(config: ConfigService<Env, true>) {
    this.client = new Redis(config.get('REDIS_URL', { infer: true }), {
      connectTimeout: 2000,
      commandTimeout: 2000,
      maxRetriesPerRequest: 1,
    });
    this.client.on('error', (err) => this.logger.error({ err }, 'Redis bağlantı hatası'));
  }

  async ping(): Promise<void> {
    await this.client.ping();
  }

  async increment(
    key: string,
    windowSeconds: number,
  ): Promise<{ count: number; ttlSeconds: number }> {
    const reply = await this.client.eval(INCREMENT, 1, key, windowSeconds);
    const [count, ttlSeconds] = reply as [number, number];
    return { count, ttlSeconds };
  }

  /** Sayaçların toplamı; olmayan anahtar sıfırdır. */
  async sum(keys: string[]): Promise<number> {
    const values = await this.client.mget(keys);
    return values.reduce((total, value) => total + Number(value ?? 0), 0);
  }

  /** Önbellek işi durdurmaz: Redis yanıt vermezse değer yok sayılır, çağıran veritabanından okur. */
  async cached(key: string): Promise<string | null> {
    return this.client.get(key).catch(() => null);
  }

  async cache(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.client.set(key, value, 'EX', ttlSeconds).catch(() => undefined);
  }

  async remove(keys: string[]): Promise<void> {
    if (keys.length > 0) await this.client.del(...keys);
  }

  onApplicationShutdown(): void {
    this.client.disconnect();
  }
}
