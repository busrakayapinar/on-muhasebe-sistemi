import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { LEGAL_VERSION, type TenantFeature } from '@on-muhasebe/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  createApp,
  createPlatformAdmin,
  expectStatus,
  newEmail,
  PASSWORD,
  query,
  sent,
} from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

let app: NestExpressApplication;
let l: Ledger;
beforeAll(async () => {
  app = await createApp();
  l = await createLedger(app);
});
afterAll(() => app.close());

const SQL_PAYLOADS = [
  "' OR '1'='1",
  "'; DROP TABLE counterparties; --",
  "%' UNION SELECT password_hash FROM users --",
  '\\',
  '%_%',
  "$1'); SELECT pg_sleep(5); --",
];
const card = (name: string) => ({
  type: 'CUSTOMER',
  name,
  taxNumber: null,
  email: null,
  phone: null,
  iban: null,
  paymentTermDays: 0,
  riskLimit: null,
  tags: [],
});

describe('SQL enjeksiyonu', () => {
  it('arama metni desen veya SQL olarak yorumlanmaz', async () => {
    await l.browser.post(l.at('/counterparties'), card('Ada Ticaret')).then(expectStatus(201));
    for (const search of SQL_PAYLOADS) {
      const response = await l.browser.post(l.at('/counterparties/search'), { search });
      expect([search, response.status, response.body.data]).toEqual([search, 200, []]);
    }
    expect(
      (await l.browser.post(l.at('/counterparties/search'), { search: 'ada' })).body.data.length,
    ).toBe(1);
  });

  it('sorgu parametresi ve yol parçası şemadan geçer', async () => {
    for (const payload of SQL_PAYLOADS) {
      const value = encodeURIComponent(payload);
      const list = await l.browser.get(l.at(`/cheques?status=${value}`));
      expect([payload, list.status]).toEqual([payload, 400]);
      const item = await l.browser.get(l.at(`/counterparties/${value}`));
      expect([400, 404]).toContain(item.status);
      expect(JSON.stringify(item.body)).not.toMatch(/syntax|postgres|SELECT/i);
    }
  });
});

describe('XSS', () => {
  it('işaretleme metin olarak saklanır; yanıt yalnızca JSON sayılır ve hiçbir şey çalıştıramaz', async () => {
    const name = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const created = await l.browser
      .post(l.at('/counterparties'), card(name))
      .then(expectStatus(201));
    expect(created.body.name).toBe(name);
    expect(created.headers['content-type']).toContain('application/json');
    expect(created.headers['x-content-type-options']).toBe('nosniff');
    expect(created.headers['content-security-policy']).toContain("default-src 'none'");
    expect(created.headers['x-powered-by']).toBeUndefined();
  });

  it('hata yanıtı gönderilen değeri geri yansıtmaz', async () => {
    const response = await l.browser.get(l.at('/cheques?status=<script>alert(1)</script>'));
    expect(response.status).toBe(400);
    expect(response.text).not.toContain('<script>');
  });
});

describe('dosya yolu ve biçimi', () => {
  it.each(['../../etc/passwd.pdf', '..\\..\\windows\\win.ini.pdf', '/etc/shadow.pdf'])(
    '%s adı depodaki yolu etkilemez',
    async (fileName) => {
      const response = await l.browser.post(l.at('/document-files'), {
        fileName,
        mimeType: 'application/pdf',
        sizeBytes: 100,
      });
      if (response.status === 400) return;
      expect(response.status).toBe(201);
      const path = decodeURIComponent(new URL(response.body.uploadUrl).pathname);
      expect(path).toContain(`tenants/${l.tenant}/companies/${l.company.id}/`);
      expect(path.endsWith(response.body.id)).toBe(true);
    },
  );

  it('prototip kirletme ve bilinmeyen alan reddedilir', async () => {
    const body = JSON.parse('{"search":"","__proto__":{"admin":true},"constructor":{"x":1}}');
    const response = await l.browser.post(l.at('/counterparties/search'), body);
    expect(response.status).toBe(400);
    expect(({} as { admin?: boolean }).admin).toBeUndefined();
  });
});

describe('SSRF', () => {
  it('dışarı istek atan dosyalar bellidir; adres yalnızca ayardan veya sabitten gelir', () => {
    const root = join(__dirname, '../../src');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
    );
    const outbound = files
      .filter((file) =>
        /\bfetch\(|https?\.(request|get)\(|import \{[^}]*\b(get|request)\b[^}]*\} from 'node:https?'|new S3Client|createTransport\(|from '(axios|undici|got)'/.test(
          readFileSync(join(root, file), 'utf8'),
        ),
      )
      .map((file) => relative('.', file).replaceAll('\\', '/'))
      .sort();
    // Yeni bir satır eklemeden önce: adres kullanıcı girdisinden gelebiliyor mu?
    expect(outbound).toEqual([
      'infrastructure/error-reporter.ts',
      'infrastructure/mail/mail.service.ts',
      'infrastructure/storage/storage.service.ts',
      'modules/accounting/tcmb.client.ts',
      'modules/assistant/speech.client.ts',
    ]);
  });
});

describe('genel istek sınırı', () => {
  it('kullanıcı ve adres başına uygulanır, diğer kullanıcıyı etkilemez', async () => {
    const { ApiLimit } = await import('../../src/common/access/rate-limit.guard.js');
    const limit = app.get(ApiLimit, { strict: false });
    const subject = randomUUID();
    for (let index = 0; index < 3; index += 1) await limit.consume('test', subject, 3);
    await expect(limit.consume('test', subject, 3)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    await expect(limit.consume('test', randomUUID(), 3)).resolves.toBe(true);
  });

  it('sınırı dolan kullanıcı 429 alır', async () => {
    const other = await createLedger(app);
    const { ApiLimit } = await import('../../src/common/access/rate-limit.guard.js');
    const limit = app.get(ApiLimit, { strict: false });
    const [user] = await query<{ id: string }>(
      { user: (await other.browser.get('/auth/me')).body.user.id },
      'SELECT id FROM users',
    );
    await Promise.all(
      Array.from({ length: 600 }, () =>
        limit.consume('api-user', user?.id ?? '', 1000).catch(() => undefined),
      ),
    );
    const response = await other.browser.get('/auth/me');
    expect([response.status, response.body.code]).toEqual([429, 'RATE_LIMITED']);
    expect((await l.browser.get('/auth/me')).status).toBe(200);
  });
});

describe('kademeli açılış', () => {
  it('kapatılan bölümün uçları 403 döner, temel muhasebe açık kalır', async () => {
    const tenant = await createLedger(app);
    const admin = await createPlatformAdmin(app);
    const set = (disabledFeatures: TenantFeature[], browser = admin.browser) =>
      browser.send('patch', `/platform/tenants/${tenant.tenant}/features`, { disabledFeatures });
    expect((await set(['assistant'], tenant.browser)).status).toBe(403);
    await set(['assistant', 'documentFiles', 'inbox', 'reconciliation', 'einvoice']).then(
      expectStatus(204),
    );
    for (const path of ['/document-files', '/bank-rules', '/inbox', '/einvoices']) {
      const response = await tenant.browser.get(tenant.at(path));
      expect([path, response.status, response.body.code]).toEqual([path, 403, 'FEATURE_DISABLED']);
    }
    await tenant.browser.get(tenant.at('/journal-entries')).then(expectStatus(200));
    const me = await tenant.browser.get('/auth/me').then(expectStatus(200));
    expect(me.body.tenants[0].disabledFeatures).toContain('assistant');
    await set([]).then(expectStatus(204));
    await tenant.browser.get(tenant.at('/document-files')).then(expectStatus(200));
  });

  it('hesap kendi kapalı bölümünü SQL ile de açamaz', async () => {
    await expect(
      query({ tenant: l.tenant }, `UPDATE tenants SET disabled_features = '{assistant}'`),
    ).rejects.toThrow('platform yöneticisi');
  });
});

describe('yasal metin kabulü', () => {
  it('kayıtta sürümüyle saklanır, kabulsüz kayıt açılmaz, kayıt değiştirilemez', async () => {
    const browser = new Browser(app);
    const email = newEmail();
    const body = { email, password: PASSWORD, fullName: 'Deneme', tenantName: 'Deneme' };
    expect((await browser.post('/auth/register', body)).status).toBe(400);
    expect(sent.filter(({ to }) => to === email)).toEqual([]);

    const user = (await l.browser.get('/auth/me')).body.user.id;
    const rows = await query<{ version: string }>({ user }, 'SELECT * FROM legal_acceptances');
    expect(rows.map(({ version }) => version)).toEqual([LEGAL_VERSION]);
    await expect(query({ user }, 'DELETE FROM legal_acceptances')).rejects.toThrow(
      'permission denied',
    );
  });
});

describe('şema güvenceleri', () => {
  it('kayan noktalı sütun yoktur; para ve kur NUMERIC saklanır', async () => {
    const rows = await query(
      {},
      `SELECT table_name, column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND data_type IN ('real', 'double precision', 'money')`,
    );
    expect(rows).toEqual([]);
    const scales = await query<{ size: string }>(
      {},
      `SELECT DISTINCT numeric_precision || ',' || numeric_scale AS size FROM information_schema.columns
       WHERE table_schema = 'public' AND data_type = 'numeric' ORDER BY 1`,
    );
    // Tutar 19,4 · kur 19,8 · OCR güven puanı 5,4 · vergi oranı 7,4
    expect(scales.map(({ size }) => size)).toEqual(['19,4', '19,8', '5,4', '7,4']);
  });
});
