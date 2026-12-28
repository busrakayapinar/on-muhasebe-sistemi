import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PlatformPlan, PlatformTenantList } from '@on-muhasebe/shared';
import { Client } from 'pg';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { currentStep } from '../../src/modules/auth/totp';
import {
  addMember,
  asOwnerRole,
  createApp,
  createCompany,
  createOwner,
  createPlatformAdmin,
  expectStatus,
  openPlatform,
  query,
  sent,
  type TestUser,
} from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];
const REASON = 'Mizan raporu beklenen tutarı göstermiyor';
const ADMIN_REASON = 'Mizan farkını yerinde görmek gerekiyor';

let app: NestExpressApplication;
let admin: TestUser;

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  admin = await createPlatformAdmin(app);
});

const idle = (user: TestUser, minutes: number) =>
  query(
    { user: user.id },
    `UPDATE sessions SET platform_seen_at = now() - make_interval(mins => $1::int)`,
    [minutes],
  );

describe('panel oturumu', () => {
  it('yönetici olmayan 403, doğrulamamış yönetici 401 alır', async () => {
    const owner = await createOwner(app);
    expect((await owner.browser.get('/platform/overview')).status).toBe(403);
    expect((await owner.browser.post('/platform/session', { code: '000000' })).status).toBe(403);
    await query({ user: admin.id }, 'UPDATE sessions SET platform_seen_at = NULL');
    expect(code(await admin.browser.get('/platform/overview'))).toEqual([401, 'PLATFORM_LOCKED']);
    expect((await admin.browser.post('/platform/session', { code: '000000' })).status).not.toBe(
      204,
    );
  });

  it('15 dakika boşta kalan panel kilitlenir, kullanım süreyi yeniler, kod yeniden açar', async () => {
    await idle(admin, 14);
    await admin.browser.get('/platform/overview').then(expectStatus(200));
    const [row] = await query<{ fresh: boolean }>(
      { user: admin.id },
      `SELECT platform_seen_at > now() - interval '1 minute' AS fresh FROM sessions`,
    );
    expect(row?.fresh).toBe(true);
    await idle(admin, 15);
    expect(code(await admin.browser.get('/platform/tenants'))).toEqual([401, 'PLATFORM_LOCKED']);
    const old = admin.browser.cookie;
    await openPlatform(admin, currentStep() + 1);
    expect(admin.browser.cookie).not.toBe(old);
    await admin.browser.get('/platform/overview').then(expectStatus(200));
  });
});

describe('panel', () => {
  it('durum ve kuyruk sayılarını döner', async () => {
    const { body } = await admin.browser.get('/platform/overview').then(expectStatus(200));
    expect(body.tenants.active).toBeGreaterThan(0);
    expect(body.queues).toHaveLength(4);
    expect(body.queues.every((queue: { counts: unknown }) => queue.counts !== null)).toBe(true);
    expect(body.errors.requests).toBeGreaterThan(0);
  });

  it('hesap listesi tutar, şirket ve kişi bilgisi taşımaz', async () => {
    const l = await createLedger(app);
    await l.posted([
      l.line('DEBIT', l.account('770'), '98765.43'),
      l.line('CREDIT', l.account('500'), '98765.43'),
    ]);
    const response = await admin.browser.get('/platform/tenants?pageSize=50');
    const list = response.body as PlatformTenantList;
    expect(list.data.some(({ id }) => id === l.tenant)).toBe(true);
    expect(response.text).not.toMatch(/98765|Defter Ltd|@example\.test/);
    expect(Object.keys(list.data[0] ?? {}).sort()).toEqual([
      'createdAt',
      'disabledFeatures',
      'effectivePlanCode',
      'id',
      'name',
      'ocrCount',
      'periodEnd',
      'planCode',
      'status',
      'storageBytes',
      'subscriptionStatus',
    ]);
  });

  it('platform bağlamı şirket ve defter tablolarını açmaz', async () => {
    await createLedger(app);
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      await client.query(
        `SELECT set_config('app.current_user_id', $1, false), set_config('app.platform_scope', 'on', false)`,
        [admin.id],
      );
      expect((await client.query('SELECT 1 FROM tenants')).rowCount).toBeGreaterThan(1);
      const tables = [
        'companies',
        'journal_entries',
        'journal_lines',
        'counterparties',
        'financial_documents',
        'document_files',
        'subscription_payments',
        'tenant_exports',
      ];
      for (const table of tables) {
        expect((await client.query(`SELECT 1 FROM ${table}`)).rowCount, table).toBe(0);
      }
    } finally {
      await client.end();
    }
  });

  it('hesabı askıya alıp açar; askıdaki hesaba girilemez', async () => {
    const owner = await createOwner(app);
    const tenant = (await owner.browser.get('/auth/me')).body.activeTenantId as string;
    const change = (status: string) =>
      admin.browser.send('patch', `/platform/tenants/${tenant}/status`, { status });
    await change('SUSPENDED').then(expectStatus(204));
    expect((await owner.browser.get('/companies')).status).toBe(403);
    await change('ACTIVE').then(expectStatus(204));
    await owner.browser.get('/companies').then(expectStatus(200));
  });

  it('planı günceller; eski sürümle gelen değişiklik reddedilir', async () => {
    const { body } = await admin.browser.get('/platform/plans').then(expectStatus(200));
    const starter = (body.data as PlatformPlan[]).find((plan) => plan.code === 'STARTER');
    if (!starter) throw new Error('Plan yok');
    const { companyLimit, userLimit, monthlyOcrLimit, storageLimitBytes, version } = starter;
    const limits = { companyLimit, userLimit, monthlyOcrLimit, storageLimitBytes };
    const values = { ...limits, monthlyPrice: null, providerPlanRef: null, version };
    const patch = (extra: object) =>
      admin.browser.send('patch', '/platform/plans/STARTER', { ...values, ...extra });
    const updated = await patch({ providerPlanRef: 'deneme-ref' }).then(expectStatus(200));
    expect(updated.body).toMatchObject({ providerPlanRef: 'deneme-ref', companyLimit: 1 });
    expect(code(await patch({ companyLimit: 9 }))).toEqual([409, 'VERSION_CONFLICT']);
    const restored = await patch({ version: updated.body.version });
    expect(restored.status).toBe(200);
    expect((await patch({ version: restored.body.version, monthlyPrice: '0' })).status).toBe(400);
  });
});

describe('destek erişimi', () => {
  let l: Ledger;
  let request: string;
  beforeEach(async () => {
    l = await createLedger(app);
    request = (
      await l.browser
        .post('/support-requests', { companyId: l.company.id, reason: REASON })
        .then(expectStatus(201))
    ).body.id;
  });

  const ask = () =>
    admin.browser.post(`/platform/support-requests/${request}/request-access`, {
      reason: ADMIN_REASON,
    });
  const approve = (adminReason = ADMIN_REASON, minutes = 60) =>
    l.browser.post(`/support-requests/${request}/approve`, { adminReason, minutes });
  const enter = () => admin.browser.post(`/platform/support-requests/${request}/enter`);
  const ledger = () => admin.browser.get(l.at('/journal-entries'));
  const open = async () => {
    await ask().then(expectStatus(204));
    await approve().then(expectStatus(204));
    await enter().then(expectStatus(200));
  };

  it('onay olmadan defter hiçbir aşamada açılmaz', async () => {
    expect((await ledger()).status).toBe(404);
    expect(code(await enter())).toEqual([403, 'SUPPORT_NOT_APPROVED']);
    expect((await approve()).status).toBe(409);
    await ask().then(expectStatus(204));
    expect(code(await enter())).toEqual([403, 'SUPPORT_NOT_APPROVED']);
    expect((await ledger()).status).toBe(404);
    const mail = sent.filter(({ subject }) => subject.startsWith('Destek erişimi'));
    expect(mail.length).toBeGreaterThan(0);
    expect(mail.every(({ text }) => !text.includes(ADMIN_REASON))).toBe(true);
  });

  it('onaylanan erişim yalnızca o şirketi, salt okunur açar', async () => {
    const other = await createCompany(l.browser, 'İkinci Ltd');
    await open();
    await ledger().then(expectStatus(200));
    const me = (await admin.browser.get('/auth/me').then(expectStatus(200))).body;
    expect(me).toMatchObject({
      activeTenantId: l.tenant,
      support: { companyId: l.company.id },
      tenants: [],
    });
    const companies = (await admin.browser.get('/companies').then(expectStatus(200))).body;
    expect((companies.data ?? companies).map(({ id }: { id: string }) => id)).toEqual([
      l.company.id,
    ]);
    expect((await admin.browser.get(`/companies/${other.id}/journal-entries`)).status).toBe(404);
    const writes = [
      await admin.browser.post(
        l.at('/journal-entries'),
        l.entryBody([
          l.line('DEBIT', l.account('770'), '1'),
          l.line('CREDIT', l.account('500'), '1'),
        ]),
      ),
      await admin.browser.post('/companies', { legalName: 'X', taxOffice: null, taxNumber: null }),
      await admin.browser.post(l.at('/invitations'), {
        email: 'x@example.test',
        role: 'ACCOUNTANT',
      }),
      await admin.browser.post('/tenant-exports'),
      await admin.browser.post(`/support-requests/${request}/end`),
      await admin.browser.get('/billing'),
      await admin.browser.get(l.at('/members')),
    ];
    expect(writes.map(({ status }) => status)).toEqual(writes.map(() => 403));
  });

  it('her görüntüleme hesabın denetim izine yazılır ve sahibine gösterilir', async () => {
    await open();
    await admin.browser.get(l.at('/accounts?search=gizli')).then(expectStatus(200));
    const { data } = (
      await l.browser.get(`/support-requests/${request}/events`).then(expectStatus(200))
    ).body as { data: { action: string; path: string | null }[] };
    expect(data.map(({ action }) => action)).toEqual([
      'support.data_viewed',
      'support.access_started',
      'support.approved',
      'support.access_requested',
      'support.requested',
    ]);
    expect(data[0]?.path).toBe(l.at('/accounts'));
  });

  it('sahip sonlandırınca, panel kilitlenince veya hesap askıya alınınca erişim o anda biter', async () => {
    await open();
    await idle(admin, 15);
    expect((await ledger()).status).toBe(404);
    await openPlatform(admin, currentStep() + 1);
    await ledger().then(expectStatus(200));
    const change = (status: string) =>
      admin.browser.send('patch', `/platform/tenants/${l.tenant}/status`, { status });
    await change('SUSPENDED').then(expectStatus(204));
    expect((await ledger()).status).toBe(404);
    await change('ACTIVE').then(expectStatus(204));
    await ledger().then(expectStatus(200));
    await l.browser.post(`/support-requests/${request}/end`).then(expectStatus(204));
    expect((await ledger()).status).toBe(404);
    expect(code(await enter())).toEqual([403, 'SUPPORT_NOT_APPROVED']);
  });

  it('süresi dolan erişim kapanır', async () => {
    await open();
    await asOwnerRole({ tenant: l.tenant }, [
      ['ALTER TABLE break_glass_sessions DISABLE TRIGGER break_glass_guard'],
      [
        `UPDATE break_glass_sessions SET approved_at = now() - interval '61 minutes',
           expires_at = now() - interval '1 minute' WHERE id = $1`,
        [request],
      ],
      ['ALTER TABLE break_glass_sessions ENABLE TRIGGER break_glass_guard'],
    ]);
    expect((await ledger()).status).toBe(404);
    expect(code(await enter())).toEqual([403, 'SUPPORT_NOT_APPROVED']);
  });

  it('çıkınca erişim biter ve yönetici kendi hesabına döner', async () => {
    await open();
    await admin.browser.post('/platform/support-access/leave').then(expectStatus(204));
    expect((await ledger()).status).toBe(404);
    const me = (await admin.browser.get('/auth/me')).body;
    expect(me.support).toBeNull();
    expect(me.tenants).toHaveLength(1);
  });

  it('başka yönetici, onaylanan erişimi kullanamaz', async () => {
    await open();
    const second = await createPlatformAdmin(app);
    expect(code(await second.browser.post(`/platform/support-requests/${request}/enter`))).toEqual([
      403,
      'SUPPORT_NOT_APPROVED',
    ]);
    expect(
      (
        await second.browser.post(`/platform/support-requests/${request}/request-access`, {
          reason: ADMIN_REASON,
        })
      ).status,
    ).toBe(409);
  });

  it('yalnızca sahip, gördüğü gerekçeyi ve en çok 2 saati onaylar', async () => {
    await ask().then(expectStatus(204));
    expect((await approve('Başka bir gerekçe')).status).toBe(409);
    expect((await approve(ADMIN_REASON, 240)).status).toBe(400);
    const member = await addMember(app, l.browser, l.company.id, 'COMPANY_ADMIN');
    const outsider = await createOwner(app);
    const body = { adminReason: ADMIN_REASON, minutes: 60 };
    const path = `/support-requests/${request}/approve`;
    expect((await member.browser.post(path, body)).status).toBe(403);
    expect((await outsider.browser.post(path, body)).status).toBe(404);
  });

  it('veritabanı da onaysız veya kendi kendine onaylı kaydı reddeder', async () => {
    const owner = { user: (await l.browser.get('/auth/me')).body.user.id, tenant: l.tenant };
    const set = (user: string, sql: string) =>
      query({ user, tenant: l.tenant }, `UPDATE break_glass_sessions SET ${sql}`, []);
    await expect(
      set(owner.user, `admin_user_id = '${owner.user}', admin_reason = 'x'`),
    ).rejects.toThrow('platform yöneticisi');
    await ask().then(expectStatus(204));
    const approval = (user: string) =>
      `approved_by = '${user}', approved_at = now(), expires_at = now() + interval '1 hour'`;
    await expect(set(admin.id, approval(admin.id))).rejects.toThrow('hesap sahibi');
    await expect(
      set(owner.user, approval(owner.user).replace('1 hour', '3 hours')),
    ).rejects.toThrow('break_glass_sessions_duration');
  });
});
