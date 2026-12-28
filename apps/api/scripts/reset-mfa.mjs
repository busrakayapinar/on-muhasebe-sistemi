/**
 * MFA'yı sıfırlar: `pnpm admin:reset-mfa kisi@ornek.com --talep NO --dogrulayan AD --onaylayan AD`.
 * Kimlik doğrulama ve onay adımları docs/runbooks/mfa-kurtarma.md içindedir; iki kişi gerektirir.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';

const envFile = join(import.meta.dirname, '../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const text = { type: 'string', default: '' };
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { talep: text, dogrulayan: text, onaylayan: text },
});
const email = positionals[0]?.trim().toLowerCase();
const [ticket, verifier, approver] = [values.talep, values.dogrulayan, values.onaylayan].map(
  (value) => value.trim(),
);
if (!email || !ticket || !verifier || !approver) {
  process.stderr.write(
    'Kullanım: pnpm admin:reset-mfa <e-posta> --talep <no> --dogrulayan <ad> --onaylayan <ad>\n',
  );
  process.exit(1);
}
if (verifier.toLocaleLowerCase('tr') === approver.toLocaleLowerCase('tr')) {
  process.stderr.write('Doğrulayan ve onaylayan farklı kişiler olmalı.\n');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query(`SELECT set_config('app.lookup_email', $1, true)`, [email]);
  const { rows } = await client.query('SELECT id FROM users WHERE email = $1 AND mfa_enabled', [
    email,
  ]);
  if (!rows[0]) throw new Error('MFA kurulu bir hesap bulunamadı.');
  const { id } = rows[0];
  await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [id]);
  await client.query(
    'UPDATE users SET mfa_enabled = false, mfa_secret_enc = NULL, mfa_last_step = NULL WHERE id = $1',
    [id],
  );
  await client.query('DELETE FROM mfa_recovery_codes WHERE user_id = $1', [id]);
  await client.query(
    'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
    [id],
  );
  await client.query(
    `INSERT INTO audit_logs (action, entity_type, entity_id, after_json) VALUES ('mfa.reset', 'user', $1, $2)`,
    [id, JSON.stringify({ ticket, verifier, approver })],
  );
  await client.query('COMMIT');
  process.stdout.write('MFA sıfırlandı, bütün oturumlar kapatıldı.\n');
} catch (error) {
  await client.query('ROLLBACK');
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await client.end();
}
