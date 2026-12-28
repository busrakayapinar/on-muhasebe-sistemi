import { randomInt, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { type Company, type CompanyRole, LEGAL_VERSION } from '@on-muhasebe/shared';
import { Client as PgClient } from 'pg';
import request, { type Response } from 'supertest';
import { configureApp } from '../../src/configure-app';
import { type Mail, MailService } from '../../src/infrastructure/mail/mail.service';
import { currentStep, totpAt } from '../../src/modules/auth/totp';

const ORIGIN = 'http://localhost:3000';
/** Yalnızca testlerin kendi oluşturduğu hesaplar için uydurma değer. */
export const PASSWORD = 'deneme '.repeat(3);

export const sent: Mail[] = [];
export function lastToken(email: string): string {
  const mail = sent.filter(({ to, text }) => to === email && text.includes('#')).at(-1);
  const token = mail?.text.match(/#([\w-]{43})/)?.[1];
  if (!token) throw new Error('E-postada bağlantı yok');
  return token;
}

export async function createApp(): Promise<NestExpressApplication> {
  // Ayarlar modül yüklenirken okunur; setup-env önce çalışmış olmalı.
  const { AppModule } = await import('../../src/app.module.js');
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue({ send: (mail: Mail) => sent.push(mail) })
    .compile();
  const app = module.createNestApplication<NestExpressApplication>();
  configureApp(app, { docs: false });
  await app.init();
  return app;
}

type Method = 'get' | 'post' | 'patch' | 'delete';

/** Tarayıcı gibi davranır: cookie saklar, Origin ve istek kimliği gönderir. */
export class Browser {
  cookie = '';
  /** Deneme sınırları testler arasında karışmasın diye her tarayıcı ayrı IP'dedir. */
  ip = `10.${randomInt(255)}.${randomInt(255)}.${randomInt(255)}`;

  constructor(private readonly app: NestExpressApplication) {}

  async send(
    method: Method,
    path: string,
    body?: object,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    const agent = request(this.app.getHttpServer());
    const call = agent[method](`/api/v1${path}`).set({
      Origin: ORIGIN,
      'X-Forwarded-For': this.ip,
      'Idempotency-Key': randomUUID(),
      ...(this.cookie ? { Cookie: this.cookie } : {}),
      ...headers,
    });
    const response = await (body ? call.send(body) : call);
    const cookies = response.headers['set-cookie'] as unknown as string[] | undefined;
    if (cookies?.[0]) this.cookie = cookies[0].split(';')[0] ?? '';
    return response;
  }

  get = (path: string) => this.send('get', path);
  post = (path: string, body?: object, headers?: Record<string, string>) =>
    this.send('post', path, body, headers);
}

export const newEmail = () => `${randomUUID()}@example.test`;

export interface TestUser {
  browser: Browser;
  email: string;
  id: string;
  secret: string;
  recoveryCodes: string[];
}

/** Kayıt + e-posta doğrulama; MFA henüz kurulmamıştır. */
export async function registerOwner(app: NestExpressApplication) {
  const browser = new Browser(app);
  const email = newEmail();
  await browser
    .post('/auth/register', {
      email,
      password: PASSWORD,
      fullName: 'Deneme Kişi',
      tenantName: 'Işık Ofis',
      legalVersion: LEGAL_VERSION,
    })
    .then(expectStatus(202));
  await browser
    .post('/auth/verify-email', { token: lastToken(email), password: PASSWORD })
    .then(expectStatus(200));
  return { browser, email };
}

/** İstek yoldayken 30 saniyelik dilim değişirse önceki dilimin kodu geçersiz kalır. */
async function awayFromStepEnd(marginMs = 3_000): Promise<void> {
  const left = 30_000 - (Date.now() % 30_000);
  if (left < marginMs) await new Promise((resolve) => setTimeout(resolve, left));
}

export async function enrollMfa(browser: Browser) {
  const setup = await browser.post('/auth/mfa/setup').then(expectStatus(200));
  const secret: string = setup.body.secret;
  await awayFromStepEnd();
  // Bir önceki dilimin kodu; şimdiki dilim sonraki adımda kullanılabilsin.
  const enabled = await browser
    .post('/auth/mfa/enable', { code: totpAt(secret, currentStep() - 1) })
    .then(expectStatus(200));
  return { secret, recoveryCodes: enabled.body.recoveryCodes as string[] };
}

export async function createOwner(app: NestExpressApplication): Promise<TestUser> {
  const { browser, email } = await registerOwner(app);
  const mfa = await enrollMfa(browser);
  const me = await browser.get('/auth/me').then(expectStatus(200));
  return { browser, email, id: me.body.user.id, ...mfa };
}

export async function createCompany(browser: Browser, legalName = 'Deneme Ltd'): Promise<Company> {
  const response = await browser
    .post('/companies', { legalName, taxOffice: null, taxNumber: null })
    .then(expectStatus(201));
  return response.body as Company;
}

/** Davet eder, kabul ettirir ve giriş yaptırır. */
export async function addMember(
  app: NestExpressApplication,
  owner: Browser,
  companyId: string,
  role: CompanyRole,
) {
  const email = newEmail();
  await owner.post(`/companies/${companyId}/invitations`, { email, role }).then(expectStatus(201));
  const browser = new Browser(app);
  await browser
    .post('/auth/invitations/accept', {
      token: lastToken(email),
      password: PASSWORD,
      fullName: 'Davetli Kişi',
      legalVersion: LEGAL_VERSION,
    })
    .then(expectStatus(204));
  await browser.post('/auth/login', { email, password: PASSWORD }).then(expectStatus(200));
  const me = await browser.get('/auth/me').then(expectStatus(200));
  return { browser, email, id: me.body.user.id as string };
}

export function expectStatus(status: number) {
  return (response: Response): Response => {
    if (response.status !== status) {
      throw new Error(
        `Beklenen ${status}, gelen ${response.status}: ${JSON.stringify(response.body)}`,
      );
    }
    return response;
  };
}

/** Uygulama rolüyle, verilen kapsamda doğrudan SQL okur. */
export async function query<T>(
  context: { user?: string; tenant?: string; company?: string },
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const client = new PgClient({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(
      `SELECT set_config('app.current_user_id', $1, false), set_config('app.current_tenant_id', $2, false),
              set_config('app.current_company_id', $3, false)`,
      [context.user ?? '', context.tenant ?? '', context.company ?? ''],
    );
    return (await client.query(sql, params)).rows as T[];
  } finally {
    await client.end();
  }
}

/** Tablo sahibi rolüyle, tek transaction içinde; uygulamanın yapamadığı hazırlıklar için. */
export async function asOwnerRole(
  context: { user?: string; tenant?: string },
  statements: [sql: string, params?: unknown[]][],
): Promise<void> {
  const client = new PgClient({ connectionString: process.env.MIGRATION_DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.current_user_id', $1, true), set_config('app.current_tenant_id', $2, true)`,
      [context.user ?? '', context.tenant ?? ''],
    );
    for (const [sql, params] of statements) await client.query(sql, params);
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
}

/** Paneli açılmış platform yöneticisi. */
export async function createPlatformAdmin(app: NestExpressApplication): Promise<TestUser> {
  const user = await createOwner(app);
  await asOwnerRole({ user: user.id }, [
    ['UPDATE users SET is_platform_admin = true WHERE id = $1', [user.id]],
  ]);
  await openPlatform(user);
  return user;
}

export const openPlatform = (user: TestUser, step = currentStep()) =>
  user.browser
    .post('/platform/session', { code: totpAt(user.secret, step) })
    .then(expectStatus(204));

/** Denemesi bitmiş hesap: Starter sınırları (1 şirket, 2 kullanıcı, 50 belge, 1 GB). */
export const endTrial = (tenant: string) =>
  query(
    { tenant },
    `UPDATE subscriptions SET period_start = now() - interval '31 days', period_end = now() - interval '1 day'`,
  );

/** Planlar fiyatsız kurulur; satın almayı deneyen her dosya fiyatı kendisi girer. */
export const openPlansForSale = () =>
  asOwnerRole({}, [
    ['ALTER TABLE plans NO FORCE ROW LEVEL SECURITY'],
    [`UPDATE plans SET monthly_price = 750 WHERE code = 'PRO'`],
    [`UPDATE plans SET monthly_price = 2500 WHERE code = 'ACCOUNTANT_OFFICE'`],
    ['ALTER TABLE plans FORCE ROW LEVEL SECURITY'],
  ]);
