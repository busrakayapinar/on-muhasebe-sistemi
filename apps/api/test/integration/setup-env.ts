import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const envFile = resolve(__dirname, '../../../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** Uygulamayla aynı sınırlı rol (app_user), ama ayrı test veritabanı ve Redis bölümü. */
const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
databaseUrl.pathname = '/on_muhasebe_test';
const migrationUrl = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
migrationUrl.pathname = '/on_muhasebe_test';
const redisUrl = new URL(process.env.REDIS_URL ?? '');
redisUrl.pathname = '/1';

process.env.DATABASE_URL = databaseUrl.href;
process.env.MIGRATION_DATABASE_URL = migrationUrl.href;
process.env.REDIS_URL = redisUrl.href;
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
// Testler her tarayıcıya ayrı IP verebilsin diye.
process.env.TRUST_PROXY = 'true';
process.env.BILLING_PROVIDER = 'fake';
process.env.INBOX_DOMAIN = 'belge.example.test';
process.env.INBOX_WEBHOOK_SECRET = 'uydurma-'.repeat(5);
process.env.EINVOICE_PROVIDER = 'fake';
process.env.WEB_ORIGIN = 'http://localhost:3000';
