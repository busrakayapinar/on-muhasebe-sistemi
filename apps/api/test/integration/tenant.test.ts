import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Company, LEGAL_VERSION } from '@on-muhasebe/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  addMember,
  Browser,
  createApp,
  createCompany,
  createOwner,
  expectStatus,
  lastToken,
  newEmail,
  PASSWORD,
  query,
  sent,
  type TestUser,
} from './harness';

let app: NestExpressApplication;
let a: TestUser;
let first: Company;
let second: Company;

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  a = await createOwner(app);
  first = await createCompany(a.browser, 'Birinci');
  second = await createCompany(a.browser, 'İkinci');
});

const tenantOf = async (browser: Browser): Promise<string> =>
  (await browser.get('/auth/me')).body.activeTenantId;
const names = async (browser: Browser) =>
  (await browser.get('/companies').then(expectStatus(200))).body.data.map(
    (company: Company) => company.legalName,
  );
const update = { legalName: 'Ele geçirildi', taxOffice: null, taxNumber: null, version: 1 };

/** Şirket kapsamlı her uç; hedef kimlikler var olan kayıtlardır. */
const companyRoutes = (companyId: string, userId: string) =>
  [
    ['get', `/companies/${companyId}`, undefined],
    ['patch', `/companies/${companyId}`, update],
    ['get', `/companies/${companyId}/members`, undefined],
    ['patch', `/companies/${companyId}/members/${userId}`, { role: 'ACCOUNTANT' }],
    ['delete', `/companies/${companyId}/members/${userId}`, undefined],
    ['get', `/companies/${companyId}/invitations`, undefined],
    ['post', `/companies/${companyId}/invitations`, { email: newEmail(), role: 'ACCOUNTANT' }],
    ['delete', `/companies/${companyId}/invitations/${randomUUID()}`, undefined],
  ] as const;

describe('izolasyon', () => {
  it('tenant A → B: B şirketinin hiçbir ucu görünmez', async () => {
    const b = await createOwner(app);
    const company = await createCompany(b.browser, 'B şirketi');
    const member = await addMember(app, b.browser, company.id, 'ACCOUNTANT');
    for (const [method, path, body] of companyRoutes(company.id, member.id)) {
      const response = await a.browser.send(method, path, body);
      expect([method, path, response.status, response.body.code]).toEqual([
        method,
        path,
        404,
        'NOT_FOUND',
      ]);
    }
    expect(await names(a.browser)).toEqual(['Birinci', 'İkinci']);
    expect(await names(b.browser)).toEqual(['B şirketi']);
  });

  it('şirket A → B: atanmadığı şirket aynı tenant içinde de görünmez', async () => {
    const admin = await addMember(app, a.browser, first.id, 'COMPANY_ADMIN');
    const target = await addMember(app, a.browser, second.id, 'ACCOUNTANT');
    expect(await names(admin.browser)).toEqual(['Birinci']);
    for (const [method, path, body] of companyRoutes(second.id, target.id)) {
      expect((await admin.browser.send(method, path, body)).status).toBe(404);
    }
    await a.browser.get(`/companies/${second.id}`).then(expectStatus(200));
  });

  it('üyesi olmadığı tenant seçilemez', async () => {
    const b = await createOwner(app);
    const tenantId = await tenantOf(b.browser);
    await a.browser.post('/auth/active-tenant', { tenantId }).then(expectStatus(404));
    expect(await tenantOf(a.browser)).not.toBe(tenantId);
  });

  it('birden çok tenant üyesi yalnızca seçtiği tenant’ı görür', async () => {
    const b = await createOwner(app);
    const company = await createCompany(b.browser, 'B şirketi');
    await b.browser
      .post(`/companies/${company.id}/invitations`, { email: a.email, role: 'ACCOUNTANT' })
      .then(expectStatus(201));
    await new Browser(app)
      .post('/auth/invitations/accept', { token: lastToken(a.email), password: PASSWORD })
      .then(expectStatus(204));
    expect(await names(a.browser)).toEqual(['Birinci', 'İkinci']);
    const tenantId = await tenantOf(b.browser);
    await a.browser.post('/auth/active-tenant', { tenantId }).then(expectStatus(204));
    expect(await names(a.browser)).toEqual(['B şirketi']);
    await a.browser.get(`/companies/${first.id}`).then(expectStatus(404));
    await a.browser.get('/members').then(expectStatus(403));
  });
});

describe('yetki', () => {
  it.each(['ACCOUNTANT', 'FINANCE_STAFF', 'READ_ONLY_AUDITOR'] as const)(
    '%s şirketi görür ama yönetemez',
    async (role) => {
      const member = await addMember(app, a.browser, first.id, role);
      const [read, ...others] = companyRoutes(first.id, a.id);
      await member.browser.get(read[1]).then(expectStatus(200));
      for (const [method, path, body] of others) {
        const response = await member.browser.send(method, path, body);
        expect([path, response.status]).toEqual([path, 403]);
      }
      await member.browser
        .post('/companies', { legalName: 'Yeni', taxOffice: null, taxNumber: null })
        .then(expectStatus(403));
      await member.browser.get('/members').then(expectStatus(403));
    },
  );

  it('CompanyAdmin başka CompanyAdmin atayamaz, ona dokunamaz, kendi rolünü değiştiremez', async () => {
    const admin = await addMember(app, a.browser, first.id, 'COMPANY_ADMIN');
    const peer = await addMember(app, a.browser, first.id, 'COMPANY_ADMIN');
    const staff = await addMember(app, admin.browser, first.id, 'FINANCE_STAFF');
    const member = (id: string) => `/companies/${first.id}/members/${id}`;
    await admin.browser
      .post(`/companies/${first.id}/invitations`, { email: newEmail(), role: 'COMPANY_ADMIN' })
      .then(expectStatus(403));
    await admin.browser
      .send('patch', member(staff.id), { role: 'COMPANY_ADMIN' })
      .then(expectStatus(403));
    await admin.browser
      .send('patch', member(peer.id), { role: 'ACCOUNTANT' })
      .then(expectStatus(403));
    await admin.browser.send('delete', member(admin.id)).then(expectStatus(403));
    await admin.browser
      .send('patch', member(staff.id), { role: 'ACCOUNTANT' })
      .then(expectStatus(204));
    await admin.browser
      .post('/members/owner-invitations', { email: newEmail() })
      .then(expectStatus(403));
  });

  it('şirketten çıkarılan ve üyeliği kapatılan kişi erişimini anında kaybeder', async () => {
    const removed = await addMember(app, a.browser, first.id, 'ACCOUNTANT');
    await a.browser
      .send('delete', `/companies/${first.id}/members/${removed.id}`)
      .then(expectStatus(204));
    await removed.browser.get(`/companies/${first.id}`).then(expectStatus(404));

    const disabled = await addMember(app, a.browser, first.id, 'ACCOUNTANT');
    await a.browser
      .send('patch', `/members/${disabled.id}`, { status: 'DISABLED' })
      .then(expectStatus(204));
    const denied = await disabled.browser.get('/companies');
    expect([denied.status, denied.body.code]).toEqual([403, 'TENANT_REQUIRED']);
  });

  it('son sahip kaldırılamaz; ikinci sahip varsa kaldırılabilir', async () => {
    const disable = (id: string) =>
      a.browser.send('patch', `/members/${id}`, { status: 'DISABLED' });
    const last = await disable(a.id);
    expect([last.status, last.body.code]).toEqual([409, 'LAST_OWNER']);

    const email = newEmail();
    await a.browser.post('/members/owner-invitations', { email }).then(expectStatus(201));
    const partner = new Browser(app);
    await partner
      .post('/auth/invitations/accept', {
        token: lastToken(email),
        password: PASSWORD,
        fullName: 'Ortak',
        legalVersion: LEGAL_VERSION,
      })
      .then(expectStatus(204));
    // Davetle gelen sahip için de MFA zorunludur.
    const login = await partner.post('/auth/login', { email, password: PASSWORD });
    expect(login.body).toEqual({ mfaState: 'SETUP_REQUIRED' });
    await disable(a.id).then(expectStatus(204));
  });
});

describe('davet', () => {
  const invite = (browser: Browser, email: string, role = 'ACCOUNTANT') =>
    browser.post(`/companies/${first.id}/invitations`, { email, role });

  it('var olan hesapta hesabın parolasını ister, bağlantı tek kullanımlıktır', async () => {
    const b = await createOwner(app);
    await invite(a.browser, b.email).then(expectStatus(201));
    const token = lastToken(b.email);
    const visitor = new Browser(app);
    const preview = await visitor.post('/auth/invitations/preview', { token });
    expect(preview.body).toMatchObject({ companyName: 'Birinci', accountExists: true });
    await visitor
      .post('/auth/invitations/accept', { token, password: 'yanlis-parola' })
      .then(expectStatus(401));
    await visitor
      .post('/auth/invitations/accept', { token, password: PASSWORD })
      .then(expectStatus(204));
    await visitor
      .post('/auth/invitations/accept', { token, password: PASSWORD })
      .then(expectStatus(400));
  });

  it('yeni davet eskisini geçersiz kılar; geri çekilen davet çalışmaz', async () => {
    const email = newEmail();
    await invite(a.browser, email);
    const old = lastToken(email);
    const current = await invite(a.browser, email).then(expectStatus(201));
    const visitor = new Browser(app);
    await visitor.post('/auth/invitations/preview', { token: old }).then(expectStatus(400));
    const token = lastToken(email);
    await visitor.post('/auth/invitations/preview', { token }).then(expectStatus(200));
    await a.browser
      .send('delete', `/companies/${first.id}/invitations/${current.body.id}`)
      .then(expectStatus(204));
    await visitor.post('/auth/invitations/preview', { token }).then(expectStatus(400));
  });

  it('yetkisi alınan yöneticinin bekleyen daveti geçersiz olur', async () => {
    const admin = await addMember(app, a.browser, first.id, 'COMPANY_ADMIN');
    const email = newEmail();
    await invite(admin.browser, email).then(expectStatus(201));
    await a.browser
      .send('delete', `/companies/${first.id}/members/${admin.id}`)
      .then(expectStatus(204));
    await new Browser(app)
      .post('/auth/invitations/preview', { token: lastToken(email) })
      .then(expectStatus(400));
  });

  it('üyenin rolü davetle değiştirilemez, kapatılmış üyelik davetle açılamaz', async () => {
    const admin = await addMember(app, a.browser, first.id, 'COMPANY_ADMIN');
    const peer = await addMember(app, a.browser, first.id, 'COMPANY_ADMIN');
    const again = await invite(admin.browser, peer.email, 'READ_ONLY_AUDITOR');
    expect(again.body.code).toBe('ALREADY_MEMBER');
    await a.browser.send('patch', `/members/${peer.id}`, { status: 'DISABLED' });
    expect((await invite(admin.browser, peer.email)).body.code).toBe('MEMBER_DISABLED');
  });
});

describe('tekrarlanan ve çakışan istek', () => {
  const body = { legalName: 'Tek Şirket', taxOffice: null, taxNumber: null };

  it('aynı anahtar ikinci şirketi oluşturmaz, davet e-postasını yinelemez', async () => {
    const headers = { 'Idempotency-Key': randomUUID() };
    const one = await a.browser.post('/companies', body, headers).then(expectStatus(201));
    const two = await a.browser.post('/companies', body, headers).then(expectStatus(201));
    expect(two.body).toEqual(one.body);
    expect(two.headers['idempotency-replayed']).toBe('true');
    expect((await names(a.browser)).filter((name: string) => name === 'Tek Şirket')).toHaveLength(
      1,
    );
    const reused = await a.browser.post('/companies', { ...body, legalName: 'Başka' }, headers);
    expect([reused.status, reused.body.code]).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);

    const email = newEmail();
    const invitation = { email, role: 'ACCOUNTANT' };
    const key = { 'Idempotency-Key': randomUUID() };
    await a.browser.post(`/companies/${first.id}/invitations`, invitation, key);
    await a.browser.post(`/companies/${first.id}/invitations`, invitation, key);
    expect(sent.filter(({ to }) => to === email)).toHaveLength(1);
  });

  it('çift tıklama tek kayıt üretir', async () => {
    const headers = { 'Idempotency-Key': randomUUID() };
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => a.browser.post('/companies', body, headers)),
    );
    expect(responses.every(({ status }) => status === 201 || status === 409)).toBe(true);
    expect((await names(a.browser)).filter((name: string) => name === 'Tek Şirket')).toHaveLength(
      1,
    );
  });

  it('başarısız işlem anahtarı tüketmez; anahtarsız istek reddedilir', async () => {
    const headers = { 'Idempotency-Key': randomUUID() };
    const taxed = { ...body, taxNumber: '1234567890' };
    await a.browser.post('/companies', taxed).then(expectStatus(201));
    const duplicate = await a.browser.post('/companies', taxed, headers);
    expect([duplicate.status, duplicate.body.code]).toEqual([409, 'COMPANY_ALREADY_EXISTS']);
    const records = await query(
      { user: a.id, tenant: await tenantOf(a.browser) },
      'SELECT 1 FROM idempotency_records WHERE key = $1',
      [headers['Idempotency-Key']],
    );
    expect(records).toEqual([]);
    const missing = await a.browser.post('/companies', body, { 'Idempotency-Key': '' });
    expect(missing.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('eski sürümle güncelleme reddedilir', async () => {
    const path = `/companies/${first.id}`;
    const updated = await a.browser.send('patch', path, update).then(expectStatus(200));
    expect(updated.body.version).toBe(2);
    const stale = await a.browser.send('patch', path, update);
    expect([stale.status, stale.body.code]).toEqual([409, 'VERSION_CONFLICT']);
  });
});

it('kritik işlemler denetim izine yazılır; vergi numarası ve e-posta maskelenir', async () => {
  const member = await addMember(app, a.browser, first.id, 'ACCOUNTANT');
  await a.browser.send('patch', `/companies/${first.id}/members/${member.id}`, {
    role: 'FINANCE_STAFF',
  });
  await a.browser.send('patch', `/companies/${first.id}`, { ...update, taxNumber: '4840847211' });
  const rows = await query<{ action: string; before_json: unknown; after_json: unknown }>(
    { user: a.id, tenant: await tenantOf(a.browser) },
    'SELECT * FROM audit_logs WHERE tenant_id IS NOT NULL',
  );
  expect(new Set(rows.map((row) => row.action))).toEqual(
    new Set([
      'auth.registered',
      'company.created',
      'company.updated',
      'invitation.created',
      'invitation.accepted',
      'member.role_changed',
    ]),
  );
  const change = rows.find((row) => row.action === 'member.role_changed');
  expect(change).toMatchObject({
    before_json: { role: 'ACCOUNTANT' },
    after_json: { role: 'FINANCE_STAFF' },
  });
  const text = JSON.stringify(rows);
  expect(text).not.toContain('9876543210');
  expect(text).not.toContain(member.email);
});
