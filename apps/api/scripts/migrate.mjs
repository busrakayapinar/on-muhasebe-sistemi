/**
 * Yayında migration uygular: node scripts/migrate.mjs
 * `drizzle-kit migrate` ile aynı kayıt tablosunu kullanır; üretim görüntüsüne geliştirme aracı girmez.
 */
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await client.connect();
try {
  await migrate(drizzle(client), { migrationsFolder: join(import.meta.dirname, '../drizzle') });
  process.stdout.write('Migration tamam\n');
} finally {
  await client.end();
}
