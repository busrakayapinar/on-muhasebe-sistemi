import { BILLING_PROVIDERS, EINVOICE_PROVIDERS, TENANT_FEATURES } from '@on-muhasebe/shared';
import { z } from 'zod';

/** `.env` dosyasında boş bırakılan satır, hiç yazılmamış sayılır. */
const optional = z.preprocess((value) => value || undefined, z.string().min(1).optional());

const list = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Varsayılan yalnızca bu bilgisayar; dışa açmak bilinçli bir ayar olmalı.
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().url().startsWith('postgresql://'),
  DATABASE_POOL_SIZE: z.coerce.number().int().min(2).max(100).default(10),
  REDIS_URL: z
    .string()
    .url()
    .regex(/^rediss?:\/\//),
  // Yalnızca köken: yol veya sondaki eğik çizgi Origin karşılaştırmasını bozar.
  WEB_ORIGIN: z
    .string()
    .url()
    .refine((value) => new URL(value).origin === value),
  // Tarayıcının da ulaştığı adres: imzalı yükleme ve görüntüleme bağlantıları bununla kurulur.
  S3_ENDPOINT: z
    .string()
    .url()
    .regex(/^https?:\/\//),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  // Yerel ses tanıma servisi. Kimlik doğrulaması yoktur; yalnızca iç ağdan erişilmelidir.
  STT_URL: z
    .string()
    .url()
    .regex(/^https?:\/\//)
    .default('http://127.0.0.1:8001'),
  APP_SECRET_KEY: z.string().min(32),
  SMTP_URL: z
    .string()
    .url()
    .regex(/^smtps?:\/\//),
  // Yalnızca öndeki sunucu istemcinin X-Forwarded-For başlığını EZİYORSA açılır. Aksi hâlde
  // saldırgan sahte IP yazıp giriş deneme sınırını aşar (Next.js başlığı olduğu gibi iletir).
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
  MAIL_FROM: z.string().min(3),
  /** `fake` para hareketi yapmaz; yalnızca yerel geliştirme ve testler içindir. */
  BILLING_PROVIDER: z.enum(BILLING_PROVIDERS).default('disabled'),
  IYZICO_BASE_URL: z
    .string()
    .url()
    .regex(/^https:\/\/[^/]+$/)
    .default('https://sandbox-api.iyzipay.com'),
  IYZICO_API_KEY: optional,
  IYZICO_SECRET_KEY: optional,
  /** Webhook imzasına giren üye iş yeri numarası. */
  IYZICO_MERCHANT_ID: optional,
  /** İkisi de boşsa e-posta ile belge toplama kapalıdır. */
  INBOX_DOMAIN: z.preprocess(
    (value) => value || undefined,
    z
      .string()
      .regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
      .optional(),
  ),
  INBOX_WEBHOOK_SECRET: z.preprocess((value) => value || undefined, z.string().min(32).optional()),
  /** `fake` hiçbir yere belge göndermez; yalnızca yerel geliştirme ve testler içindir. */
  EINVOICE_PROVIDER: z.enum(EINVOICE_PROVIDERS).default('disabled'),
  /** Dakikadaki en çok istek. IP sınırı yalnızca `TRUST_PROXY=true` iken anlamlıdır. */
  API_RATE_LIMIT_USER: z.coerce.number().int().min(10).default(600),
  API_RATE_LIMIT_IP: z.coerce.number().int().min(10).default(3000),
  /** Virgülle ayrılmış adresler. Boşsa kayıt herkese açıktır; doluysa yalnızca bu adresler kaydolur. */
  REGISTRATION_ALLOWLIST: list.pipe(z.array(z.string().email())),
  /** Yeni hesapta kapalı başlayan bölümler (kademeli açılış). */
  NEW_TENANT_DISABLED_FEATURES: list.pipe(z.array(z.enum(TENANT_FEATURES))),
  /** Boşsa hata bildirimi kapalıdır. */
  SENTRY_DSN: z.preprocess((value) => value || undefined, z.string().url().optional()),
});

export type Env = z.infer<typeof envSchema>;

const LOCAL_SECRET_MARKER = 'local-only';

/** Hata yalnızca değişken adını taşır; değer sır olabileceği için yazılmaz. */
export function parseEnv(source: Record<string, unknown>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Eksik veya geçersiz ortam değişkenleri: ${names.join(', ')}`);
  }
  const env = result.data;
  if (env.BILLING_PROVIDER === 'iyzico') {
    const missing = (['IYZICO_API_KEY', 'IYZICO_SECRET_KEY', 'IYZICO_MERCHANT_ID'] as const).filter(
      (name) => !env[name],
    );
    if (missing.length > 0) {
      throw new Error(`Eksik veya geçersiz ortam değişkenleri: ${missing.join(', ')}`);
    }
  }
  if (Boolean(env.INBOX_DOMAIN) !== Boolean(env.INBOX_WEBHOOK_SECRET)) {
    throw new Error('Birlikte verilmeli: INBOX_DOMAIN, INBOX_WEBHOOK_SECRET');
  }
  if (env.NODE_ENV === 'production') {
    if (env.EINVOICE_PROVIDER === 'fake') {
      throw new Error("Sahte e-Fatura sağlayıcısı production'da kullanılamaz: EINVOICE_PROVIDER");
    }
    if (env.BILLING_PROVIDER === 'fake') {
      throw new Error("Sahte ödeme sağlayıcısı production'da kullanılamaz: BILLING_PROVIDER");
    }
    const unsafe = (
      [
        'DATABASE_URL',
        'REDIS_URL',
        'APP_SECRET_KEY',
        'S3_SECRET_ACCESS_KEY',
        'INBOX_WEBHOOK_SECRET',
      ] as const
    ).filter((name) => env[name]?.includes(LOCAL_SECRET_MARKER));
    if (unsafe.length > 0) {
      throw new Error(`Yerel örnek parolalar production'da kullanılamaz: ${unsafe.join(', ')}`);
    }
  }
  return env;
}
