import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool } from 'pg';
import type { Env } from '../../config/env';

/**
 * Havuz bilerek dışa açılmaz (ADR-002). Tenant sorguları Faz 3'te eklenecek
 * `withTenantContext` üzerinden geçecek.
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor(config: ConfigService<Env, true>) {
    this.pool = new Pool({
      connectionString: config.get('DATABASE_URL', { infer: true }),
      connectionTimeoutMillis: 2000,
      query_timeout: 10_000,
    });
    // Dinleyici olmazsa boştaki bağlantının kopması süreci çökertir.
    this.pool.on('error', (err) => this.logger.error({ err }, 'Veritabanı bağlantısı koptu'));
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
