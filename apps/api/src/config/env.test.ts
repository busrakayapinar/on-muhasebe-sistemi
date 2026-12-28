import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

const valid = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  WEB_ORIGIN: 'https://app.example.test',
  APP_SECRET_KEY: 'x'.repeat(32),
  S3_ENDPOINT: 'http://localhost:8333',
  S3_BUCKET: 'belgeler',
  S3_ACCESS_KEY_ID: 'a',
  S3_SECRET_ACCESS_KEY: 'b',
  SMTP_URL: 'smtp://localhost:1025',
  MAIL_FROM: 'a@example.test',
};

describe('parseEnv', () => {
  it('geçerli ayarları okur ve varsayılanları ekler', () => {
    expect(parseEnv({ ...valid, API_PORT: '4000' })).toMatchObject({
      API_PORT: 4000,
      LOG_LEVEL: 'info',
    });
  });

  it('hatada değişken adını yazar, değerini yazmaz', () => {
    const run = () => parseEnv({ ...valid, DATABASE_URL: 'mysql://u:cok-gizli@h/db' });
    expect(run).toThrow('DATABASE_URL');
    expect(run).not.toThrow('cok-gizli');
  });

  it('yolu olan web adresini ve kısa anahtarı reddeder', () => {
    expect(() => parseEnv({ ...valid, WEB_ORIGIN: 'https://a.test/' })).toThrow('WEB_ORIGIN');
    expect(() => parseEnv({ ...valid, APP_SECRET_KEY: 'kisa' })).toThrow('APP_SECRET_KEY');
  });

  it("sahte ödeme sağlayıcısı production'da açılmaz; iyzico anahtarsız başlamaz", () => {
    expect(parseEnv({ ...valid, IYZICO_API_KEY: '' }).BILLING_PROVIDER).toBe('disabled');
    const fake = { ...valid, NODE_ENV: 'production', BILLING_PROVIDER: 'fake' };
    expect(() => parseEnv(fake)).toThrow('BILLING_PROVIDER');
    expect(() => parseEnv({ ...valid, BILLING_PROVIDER: 'iyzico', IYZICO_API_KEY: 'a' })).toThrow(
      'IYZICO_SECRET_KEY, IYZICO_MERCHANT_ID',
    );
  });

  it('virgüllü listeleri okur, bilinmeyen bölümü ve bozuk adresi reddeder', () => {
    expect(parseEnv(valid)).toMatchObject({
      REGISTRATION_ALLOWLIST: [],
      NEW_TENANT_DISABLED_FEATURES: [],
    });
    const lists = {
      REGISTRATION_ALLOWLIST: 'a@example.test, b@example.test',
      NEW_TENANT_DISABLED_FEATURES: 'assistant,inbox',
    };
    expect(parseEnv({ ...valid, ...lists })).toMatchObject({
      REGISTRATION_ALLOWLIST: ['a@example.test', 'b@example.test'],
      NEW_TENANT_DISABLED_FEATURES: ['assistant', 'inbox'],
    });
    expect(() => parseEnv({ ...valid, REGISTRATION_ALLOWLIST: 'herkes' })).toThrow('REGISTRATION');
    expect(() => parseEnv({ ...valid, NEW_TENANT_DISABLED_FEATURES: 'journal' })).toThrow('NEW_');
  });

  it("örnek parolayla production'da başlamaz", () => {
    const env = { ...valid, NODE_ENV: 'production', REDIS_URL: 'redis://:local-only-x@h:6379' };
    expect(() => parseEnv(env)).toThrow('REDIS_URL');
  });

  it("gelen e-posta ayarları birlikte verilir; sahte e-Fatura production'da açılmaz", () => {
    const secret = 'y'.repeat(32);
    const inbox = { INBOX_DOMAIN: 'belge.example.test', INBOX_WEBHOOK_SECRET: secret };
    expect(parseEnv({ ...valid, ...inbox })).toMatchObject(inbox);
    expect(() => parseEnv({ ...valid, ...inbox, INBOX_WEBHOOK_SECRET: '' })).toThrow('INBOX');
    const production = { ...valid, NODE_ENV: 'production' };
    expect(() => parseEnv({ ...production, EINVOICE_PROVIDER: 'fake' })).toThrow('EINVOICE');
    expect(() =>
      parseEnv({ ...production, ...inbox, INBOX_WEBHOOK_SECRET: `local-only-${secret}` }),
    ).toThrow('INBOX_WEBHOOK_SECRET');
  });
});
