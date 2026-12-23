/** Test veritabanını sıfırdan kurar ve migration'ları uygular. Geliştirme verisine dokunmaz. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const root = join(import.meta.dirname, '..');
if (existsSync(join(root, '.env'))) process.loadEnvFile(join(root, '.env'));

const migrationUrl = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
migrationUrl.pathname = '/on_muhasebe_test';

const env = { ...process.env, MIGRATION_DATABASE_URL: migrationUrl.href };
if (process.platform === 'win32') {
  // Docker Desktop kendini her zaman PATH'e eklemez.
  const pathKey = Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  env[pathKey] += `${delimiter}C:\\Program Files\\Docker\\Docker\\resources\\bin`;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit', ...options });
  if (result.status !== 0) {
    process.stderr.write(`${result.error?.message ?? 'Test veritabanı hazırlanamadı.'}\n`);
    process.exit(1);
  }
}

const script = '/docker-entrypoint-initdb.d/02-test-db.sh';
run('docker', ['compose', 'exec', '-T', 'postgres', 'sh', script]);
// Sabit komut; Windows'ta pnpm bir .cmd dosyası olduğu için kabuk gerekir.
run('pnpm --filter @on-muhasebe/api db:migrate', [], { shell: true });
