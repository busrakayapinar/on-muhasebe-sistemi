import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type BillingOverview, LEGAL_VERSION, type Usage } from '@on-muhasebe/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import { BillingProviders } from '../../src/modules/billing/billing.provider';
import type { BillingEvent } from '../../src/modules/billing/providers/provider';
import {
  addMember,
  asOwnerRole,
  type Browser,
  createApp,
  createCompany,
  createOwner,
  endTrial,
  expectStatus,
  lastToken,
  newEmail,
  PASSWORD,
  query,
} from './harness';

const DAY_MS = 24 * 60 * 60 * 1000;
const code = (response: Response) => [response.status, response.body.code];
const statuses = (responses: Response[]) => responses.map(({ status }) => status).sort();

let app: NestExpressApplication;
let owner: Browser;
let tenant: string;
const stored: string[] = [];

beforeAll(async () => {
  app = await createApp();
  await asOwnerRole({}, [
    ['ALTER TABLE plans NO FORCE ROW LEVEL SECURITY'],
    [`UPDATE plans SET monthly_price = 750 WHERE code = 'PRO'`],
    [`UPDATE plans SET monthly_price = 2500 WHERE code = 'ACCOUNTANT_OFFICE'`],
    ['ALTER TABLE plans FORCE ROW LEVEL SECURITY'],
  ]);
});
afterAll(async () => {
  const storage = app.get(StorageService, { strict: false });
  await Promise.all(stored.map((key) => storage.discard(key)));
  await app.close();
});
beforeEach(async () => {
  owner = (await createOwner(app)).browser;
  tenant = (await owner.get('/auth/me')).body.activeTenantId;
});

const overview = async () =>
  (await owner.get('/billing').then(expectStatus(200))).body as BillingOverview;
const usageOf = async (metric: Usage['metric']) =>
  (await overview()).usage.find((item) => item.metric === metric);

const customer = {
  firstName: 'Deneme',
  lastName: 'Kişi',
  phone: '+905550000000',
  identityNumber: '11111111111',
  address: 'Deneme Mahallesi 1',
  city: 'İstanbul',
};
const checkout = async (planCode = 'PRO') =>
  (await owner.post('/billing/checkouts', { planCode, ...customer }).then(expectStatus(201))).body
    .id as string;
/** Formu tamamlar ve sağlayıcının abonelik kodunu döner. */
async function agree(planCode?: string): Promise<string> {
  const id = await checkout(planCode);
  await owner.post(`/billing/checkouts/${id}/complete`).then(expectStatus(204));
  const [row] = await query<{ subscription_ref: string }>(
    { tenant },
    'SELECT subscription_ref FROM billing_agreements WHERE id = $1',
    [id],
  );
  return row?.subscription_ref ?? '';
}
const event = (subscriptionRef: string, extra: Partial<BillingEvent> = {}): BillingEvent => ({
  type: 'PAYMENT_SUCCEEDED',
  subscriptionRef,
  orderRef: randomUUID(),
  ...extra,
});
/** Sağlayıcının sunucusu gibi: oturum yok, Origin yok. */
function deliver(data: BillingEvent, forge: { body?: string; signature?: string } = {}) {
  const { body, headers } = app.get(BillingProviders, { strict: false }).fake.createWebhook(data);
  return request(app.getHttpServer())
    .post('/api/v1/billing/webhooks/fake')
    .set({ 'Content-Type': 'application/json', ...headers })
    .set(forge.signature === undefined ? {} : { 'x-test-signature': forge.signature })
    .send(forge.body ?? body.toString());
}
const payments = () =>
  query<{ period_end: Date | null }>({ tenant }, 'SELECT period_end FROM subscription_payments');

describe('plan ve deneme', () => {
  it('yeni hesap 30 günlük Pro denemesiyle başlar, bitince Starter sınırlarına iner', async () => {
    const trial = await overview();
    expect(trial).toMatchObject({ status: 'TRIAL', effectivePlanCode: 'PRO', renews: false });
    const days = (Date.parse(trial.periodEnd) - Date.now()) / DAY_MS;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    await endTrial(tenant);
    expect(await overview()).toMatchObject({ planCode: 'PRO', effectivePlanCode: 'STARTER' });
    expect(await usageOf('company')).toEqual({ metric: 'company', used: 0, limit: 1 });
  });

  it('aboneliği yalnızca hesap sahibi görür', async () => {
    const company = await createCompany(owner);
    const member = await addMember(app, owner, company.id, 'COMPANY_ADMIN');
    expect((await member.browser.get('/billing')).status).toBe(403);
    expect((await member.browser.post('/billing/cancel')).status).toBe(403);
  });
});

describe('kota', () => {
  it('şirket sınırı eşzamanlı isteklerde aşılmaz; mevcut şirket çalışmaya devam eder', async () => {
    await endTrial(tenant);
    const add = () =>
      owner.post('/companies', { legalName: 'Deneme Ltd', taxOffice: null, taxNumber: null });
    const results = await Promise.all([add(), add(), add(), add()]);
    expect(statuses(results)).toEqual([201, 409, 409, 409]);
    const refused = results.find(({ status }) => status === 409);
    expect(refused?.body).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      details: [{ field: 'company', issue: 'LIMIT_REACHED', meta: { used: 1, limit: 1 } }],
    });
    const id = results.find(({ status }) => status === 201)?.body.id as string;
    await owner.get(`/companies/${id}/accounts`).then(expectStatus(200));
  });

  it('şirket ekleme sınır dolduktan sonra aynı anahtarla tekrarlanınca ilk sonucu döner', async () => {
    await endTrial(tenant);
    const headers = { 'Idempotency-Key': randomUUID() };
    const body = { legalName: 'Deneme Ltd', taxOffice: null, taxNumber: null };
    const first = await owner.post('/companies', body, headers).then(expectStatus(201));
    const second = await owner.post('/companies', body, headers);
    expect([second.status, second.body.id]).toEqual([201, first.body.id]);
  });

  it('kullanıcı sınırı bekleyen davetleri de sayar', async () => {
    const company = await createCompany(owner);
    await endTrial(tenant);
    const invite = (email = newEmail()) =>
      owner.post(`/companies/${company.id}/invitations`, { email, role: 'ACCOUNTANT' });
    const results = await Promise.all([invite(), invite(), invite()]);
    expect(statuses(results)).toEqual([201, 409, 409]);
    expect(await usageOf('user')).toEqual({ metric: 'user', used: 1, limit: 2 });
  });

  it('plan küçüldükten sonra kabul edilen davet ve açılan üyelik de sınıra takılır', async () => {
    const company = await createCompany(owner);
    const first = await addMember(app, owner, company.id, 'ACCOUNTANT');
    const email = newEmail();
    await owner
      .post(`/companies/${company.id}/invitations`, { email, role: 'ACCOUNTANT' })
      .then(expectStatus(201));
    await endTrial(tenant);
    const body = {
      token: lastToken(email),
      password: PASSWORD,
      fullName: 'Davetli Kişi',
      legalVersion: LEGAL_VERSION,
    };
    expect(code(await owner.post('/auth/invitations/accept', body))).toEqual([
      409,
      'QUOTA_EXCEEDED',
    ]);
    const member = (status: string) => owner.send('patch', `/members/${first.id}`, { status });
    expect((await member('DISABLED')).status).toBeLessThan(300);
    await owner.post('/auth/invitations/accept', body).then(expectStatus(204));
    expect(code(await member('ACTIVE'))).toEqual([409, 'QUOTA_EXCEEDED']);
  });

  it('son belge hakkı için yarışan iki yüklemeden yalnızca biri okunur', async () => {
    const company = await createCompany(owner);
    await endTrial(tenant);
    await query(
      { tenant },
      `INSERT INTO usage_counters (tenant_id, month, ocr_count)
       VALUES ($1, date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul')::date, 49)`,
      [tenant],
    );
    const path = `/companies/${company.id}/document-files`;
    const start = (content: Buffer) =>
      owner.post(path, {
        fileName: 'fiş.pdf',
        mimeType: 'application/pdf',
        sizeBytes: content.length,
      });
    const upload = async () => {
      const content = Buffer.from(`%PDF-1.4\n${randomUUID()}`);
      const { id, uploadUrl } = (await start(content).then(expectStatus(201))).body;
      stored.push(`tenants/${tenant}/companies/${company.id}/uploads/${id}`);
      const put = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: new Uint8Array(content),
      });
      expect(put.status).toBe(200);
      return id as string;
    };
    const ids = [await upload(), await upload()];
    const results = await Promise.all(ids.map((id) => owner.post(`${path}/${id}/complete`)));
    expect(statuses(results)).toEqual([202, 409]);
    expect(await usageOf('ocr')).toEqual({ metric: 'ocr', used: 50, limit: 50 });
    expect(code(await start(Buffer.from('%PDF-1.4')))).toEqual([409, 'QUOTA_EXCEEDED']);
    // Elle kayıt ve okuma açık kalır.
    await owner.get(path).then(expectStatus(200));
    await owner.get(`/companies/${company.id}/journal-entries`).then(expectStatus(200));
  });
});

describe('ödeme bildirimi', () => {
  it('ödeme bir aylık süre verir; formu tamamlamak tek başına hak vermez', async () => {
    await endTrial(tenant);
    const ref = await agree();
    expect(await overview()).toMatchObject({ status: 'TRIAL', effectivePlanCode: 'STARTER' });
    expect((await deliver(event(ref))).status).toBe(200);
    const paid = await overview();
    expect(paid).toMatchObject({ status: 'ACTIVE', effectivePlanCode: 'PRO', renews: true });
    expect(paid.payments).toHaveLength(1);
    expect(paid.payments[0]?.amount).toBe('750.0000');
    expect(Date.parse(paid.periodEnd)).toBeGreaterThan(Date.now() + 27 * DAY_MS);
  });

  it('aynı bildirim eşzamanlı ve sonradan tekrarlansa da süre bir kez uzar', async () => {
    const data = event(await agree());
    const results = await Promise.all([1, 2, 3, 4].map(() => deliver(data)));
    expect(statuses(results)).toEqual([200, 200, 200, 200]);
    const { periodEnd } = await overview();
    expect((await deliver(data)).status).toBe(200);
    expect((await overview()).periodEnd).toBe(periodEnd);
    expect(await payments()).toHaveLength(1);
  });

  it('yenileme ödemesi süreyi dönem sonundan uzatır', async () => {
    const ref = await agree();
    await deliver(event(ref));
    const first = Date.parse((await overview()).periodEnd);
    await deliver(event(ref));
    const second = await overview();
    expect((Date.parse(second.periodEnd) - first) / DAY_MS).toBeGreaterThanOrEqual(28);
    expect(second.payments).toHaveLength(2);
  });

  it('sahte, eksik veya içeriği değiştirilmiş bildirim reddedilir', async () => {
    const data = event(await agree());
    const before = await overview();
    const forged = [
      await deliver(data, { signature: '' }),
      await deliver(data, { signature: 'a'.repeat(64) }),
      await deliver(data, { body: JSON.stringify({ ...data, orderRef: randomUUID() }) }),
      await deliver(data, { body: 'bozuk' }),
    ];
    for (const response of forged) {
      expect(code(response)).toEqual([401, 'WEBHOOK_SIGNATURE_INVALID']);
    }
    expect(await overview()).toEqual(before);
    expect((await owner.post('/billing/webhooks/iyzico', data)).status).toBe(404);
  });

  it('bilinmeyen abonelik 404 alır; sağlayıcı yeniden gönderir', async () => {
    expect((await deliver(event(randomUUID()))).status).toBe(404);
  });

  it('başarısız ödeme planı hemen düşürmez; geç gelen başarısızlık ödemeyi geri almaz', async () => {
    const ref = await agree();
    const orderRef = randomUUID();
    await deliver(event(ref, { orderRef }));
    await deliver(event(ref, { orderRef, type: 'PAYMENT_FAILED' }));
    expect((await overview()).status).toBe('ACTIVE');
    const next = randomUUID();
    await deliver(event(ref, { orderRef: next, type: 'PAYMENT_FAILED' }));
    expect(await overview()).toMatchObject({ status: 'PAST_DUE', effectivePlanCode: 'PRO' });
    await deliver(event(ref, { orderRef: next }));
    expect((await overview()).status).toBe('ACTIVE');
  });

  it('bildirim başka hesabı etkilemez', async () => {
    const other = (await createOwner(app)).browser;
    const before = (await other.get('/billing')).body;
    await deliver(event(await agree()));
    expect((await other.get('/billing')).body).toEqual(before);
  });
});

describe('satın alma ve iptal', () => {
  it('iptal dönem sonunda geçerli olur; veri açık kalır ve yeni plan alınabilir', async () => {
    const company = await createCompany(owner);
    await deliver(event(await agree()));
    expect(
      code(await owner.post('/billing/checkouts', { planCode: 'ACCOUNTANT_OFFICE', ...customer })),
    ).toEqual([409, 'SUBSCRIPTION_ACTIVE']);
    const { periodEnd } = await overview();
    await owner.post('/billing/cancel').then(expectStatus(204));
    expect(await overview()).toMatchObject({
      status: 'CANCELED',
      effectivePlanCode: 'PRO',
      renews: false,
      periodEnd,
    });
    expect(code(await owner.post('/billing/cancel'))).toEqual([409, 'SUBSCRIPTION_CANCELED']);
    await endTrial(tenant);
    expect((await overview()).effectivePlanCode).toBe('STARTER');
    await owner.get(`/companies/${company.id}/accounts`).then(expectStatus(200));
    await deliver(event(await agree('ACCOUNTANT_OFFICE')));
    expect(await overview()).toMatchObject({
      status: 'ACTIVE',
      effectivePlanCode: 'ACCOUNTANT_OFFICE',
    });
  });

  it('eskimiş aboneliğe gelen ödeme saklanır ama yeni planı bozmaz', async () => {
    const old = await agree();
    await deliver(event(old));
    await owner.post('/billing/cancel').then(expectStatus(204));
    await deliver(event(await agree('ACCOUNTANT_OFFICE')));
    const before = await overview();
    expect((await deliver(event(old))).status).toBe(200);
    expect(await overview()).toEqual(before);
    expect((await payments()).filter((row) => row.period_end === null)).toHaveLength(1);
  });

  it('fiyatsız plan satılmaz ve müşteri bilgisi hiçbir tabloya yazılmaz', async () => {
    expect(
      code(await owner.post('/billing/checkouts', { planCode: 'STARTER', ...customer })),
    ).toEqual([409, 'PLAN_NOT_FOR_SALE']);
    await agree();
    const rows = await query<{ text: string }>(
      { tenant },
      `SELECT a::text AS text FROM billing_agreements a
       UNION ALL SELECT l::text FROM audit_logs l
       UNION ALL SELECT r::text FROM idempotency_records r`,
    );
    const text = rows.map((row) => row.text).join('\n');
    expect(text).toContain('billing.checkout_started');
    for (const value of [customer.identityNumber, customer.phone, customer.address]) {
      expect(text).not.toContain(value);
    }
  });

  it('test ödemesi aynı yoldan geçer; başka hesabın siparişi 404 alır', async () => {
    const id = await checkout();
    const other = (await createOwner(app)).browser;
    const pay = (by: Browser) =>
      by.post(`/billing/checkouts/${id}/test-payment`, { outcome: 'SUCCESS' });
    expect((await pay(other)).status).toBe(404);
    expect((await pay(owner)).status).toBe(204);
    expect((await overview()).status).toBe('ACTIVE');
  });
});
