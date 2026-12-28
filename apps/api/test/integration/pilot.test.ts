import type { NestExpressApplication } from '@nestjs/platform-express';
import { LEGAL_VERSION, type TenantFeature } from '@on-muhasebe/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Browser, createApp, enrollMfa, expectStatus, lastToken, PASSWORD, sent } from './harness';

const INVITED = `davetli-${Date.now()}@example.test`;
let app: NestExpressApplication;

beforeAll(async () => {
  process.env.REGISTRATION_ALLOWLIST = INVITED;
  process.env.NEW_TENANT_DISABLED_FEATURES = 'assistant,inbox';
  app = await createApp();
});
afterAll(async () => {
  delete process.env.REGISTRATION_ALLOWLIST;
  delete process.env.NEW_TENANT_DISABLED_FEATURES;
  await app.close();
});

const register = (browser: Browser, email: string) =>
  browser.post('/auth/register', {
    email,
    password: PASSWORD,
    fullName: 'Pilot Kişi',
    tenantName: 'Pilot Ofis',
    legalVersion: LEGAL_VERSION,
  });

it('listede olmayan adres kaydolamaz; yanıttan listede olup olmadığı anlaşılmaz', async () => {
  const stranger = `yabanci-${Date.now()}@example.test`;
  const refused = await register(new Browser(app), stranger);
  const accepted = await register(new Browser(app), INVITED);
  expect([refused.status, refused.text]).toEqual([accepted.status, accepted.text]);
  const mails = sent.filter(({ to }) => to === stranger);
  expect(mails.map(({ subject }) => subject)).toEqual(['Kayıtlar henüz açık değil']);
  const login = await new Browser(app).post('/auth/login', { email: stranger, password: PASSWORD });
  expect(login.body.code).toBe('INVALID_CREDENTIALS');
});

it('yeni hesap, ayarda yazan bölümler kapalı başlar', async () => {
  const browser = new Browser(app);
  await browser
    .post('/auth/verify-email', { token: lastToken(INVITED), password: PASSWORD })
    .then(expectStatus(200));
  await enrollMfa(browser);
  const me = await browser.get('/auth/me').then(expectStatus(200));
  expect(me.body.tenants[0].disabledFeatures).toEqual([
    'assistant',
    'inbox',
  ] satisfies TenantFeature[]);
});
