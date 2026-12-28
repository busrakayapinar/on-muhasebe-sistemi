import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { Env } from '../../config/env';
import * as schema from './schema';
import { type DbContext, setContext, type TenantScope, type Transaction } from './tenant-context';

/**
 * Havuz bilerek dışa açılmaz (ADR-002). Her sorgu `withTenantContext` veya kimlik akışları
 * için `withContext` içinden, RLS bağlamı kurulmuş bir transaction ile geçer.
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;
  private readonly db: NodePgDatabase<typeof schema>;

  constructor(config: ConfigService<Env, true>) {
    this.pool = new Pool({
      connectionString: config.get('DATABASE_URL', { infer: true }),
      max: config.get('DATABASE_POOL_SIZE', { infer: true }),
      connectionTimeoutMillis: 2000,
      query_timeout: 10_000,
      // Kısa sorgularda JIT derlemesi sorgunun kendisinden uzun sürüyor (yaşlandırma: 2,3 sn'nin 1,9'u).
      options: '-c jit=off',
    });
    // Dinleyici olmazsa boştaki bağlantının kopması süreci çökertir.
    this.pool.on('error', (err) => this.logger.error({ err }, 'Veritabanı bağlantısı koptu'));
    this.db = drizzle(this.pool, { schema });
  }

  /** Tenant verisine erişmenin tek yolu. Kimlikler sunucuda doğrulanmış olmalıdır. */
  withTenantContext<T>(scope: TenantScope, run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.withContext(scope, run);
  }

  /** Rapor için salt okunur tek an: birden çok sorgu, araya giren fişten etkilenmez. */
  withReadSnapshot<T>(scope: TenantScope, run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction(
      async (tx) => {
        await setContext(tx, scope);
        return run(tx);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  /** Tenant seçilmeden önceki akışlar (giriş, oturum, davet) için. */
  withContext<T>(context: DbContext, run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await setContext(tx, context);
      return run(tx);
    });
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
