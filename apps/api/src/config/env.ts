import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Varsayılan yalnızca bu bilgisayar; dışa açmak bilinçli bir ayar olmalı.
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().url().startsWith('postgresql://'),
  REDIS_URL: z
    .string()
    .url()
    .regex(/^rediss?:\/\//),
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
  if (env.NODE_ENV === 'production') {
    const unsafe = (['DATABASE_URL', 'REDIS_URL'] as const).filter((name) =>
      env[name].includes(LOCAL_SECRET_MARKER),
    );
    if (unsafe.length > 0) {
      throw new Error(`Yerel örnek parolalar production'da kullanılamaz: ${unsafe.join(', ')}`);
    }
  }
  return env;
}
