/**
 * Doğrulanmış bir hesabı platform yöneticisi yapar: `pnpm admin:grant kisi@ornek.com`.
 * Uygulamanın veritabanı rolü bunu yapamaz; komut tablo sahibi rolle çalışır. RLS tablo
 * sahibine de uygulandığından önce ilgili kullanıcının bağlamı kurulur.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const envFile = join(import.meta.dirname, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  process.stderr.write('Kullanım: pnpm admin:grant <e-posta>\n');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query(`SELECT set_config('app.lookup_email', $1, true)`, [email]);
  const { rows } = await client.query(
    'SELECT id FROM users WHERE email = $1 AND email_verified_at IS NOT NULL',
    [email],
  );
  if (!rows[0]) throw new Error('Doğrulanmış hesap bulunamadı.');
  const { id } = rows[0];
  await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [id]);
  await client.query('UPDATE users SET is_platform_admin = true WHERE id = $1', [id]);
  await client.query(
    `INSERT INTO audit_logs (action, entity_type, entity_id) VALUES ('platform_admin.granted', 'user', $1)`,
    [id],
  );
  await client.query('COMMIT');
  process.stdout.write('Hesap platform yöneticisi yapıldı. Sonraki istekte MFA zorunlu olur.\n');
} catch (error) {
  await client.query('ROLLBACK');
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await client.end();
}
