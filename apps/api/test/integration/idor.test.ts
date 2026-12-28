import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { hasPermission } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import { getTableName } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import { OCR_READ_QUEUE } from '../../src/modules/document/ocr.queue';
import { COMPANY_TABLES } from '../../src/modules/tenant-export/tenant-export.tables';
import {
  addMember,
  Browser,
  createApp,
  expectStatus,
  newEmail,
  openPlansForSale,
  query,
} from './harness';
import { createLedger, type Ledger } from './ledger-fixture';
import { fill, listRoutes, params, type Route } from './routes';

/**
 * Bütün uçlar için çapraz-tenant paketi. Uçlar koddan okunur; kimlik alan yeni bir uç aşağıdaki
 * listeye eklenmezse "kapsam" testi kırılır.
 */
let app: NestExpressApplication;
let routes: Route[];
let a: Ledger;
let b: Ledger;
let ids: Awaited<ReturnType<typeof seed>>;

const DATE = '2026-03-10';
/** Test sonunda depodan silinecek nesneler. */
const stored: string[] = [];

/** Testin belgesi kuyrukta kalmasın; hiçbir worker onu okumaz. */
async function dropOcrJob(l: Ledger, fileId: string) {
  const [row] = await l.sql<{ id: string; attempt: number; key: string }>(
    `SELECT e.id, e.attempt, f.s3_key AS key FROM ocr_extractions e
     JOIN document_files f ON f.id = e.document_file_id WHERE f.id = $1`,
    [fileId],
  );
  stored.push(row?.key ?? '');
  const queue = new Queue(OCR_READ_QUEUE, { connection: { url: process.env.REDIS_URL ?? '' } });
  await (await queue.getJob(`${row?.id}-${row?.attempt}`))?.remove();
  await queue.close();
}

/** B hesabında, kimliği tahmin edilebilecek her türden gerçek bir kayıt. */
async function seed(l: Ledger) {
  const post = async (path: string, body?: object, status = 201) =>
    (await l.browser.post(path, body).then(expectStatus(status))).body;
  const card = await l.card('Kurban Cari');
  const bank = await l.treasury('BANK');
  const cash = await l.treasury('CASH');
  const lines = [l.line('DEBIT', cash.accountId, '100'), l.line('CREDIT', l.account('600'), '100')];
  const draft = await l.draft(lines);
  const entry = await l.posted(lines);
  const document = await post(l.at('/documents'), {
    direction: 'OUTGOING',
    documentType: 'INVOICE',
    documentNo: 'KURBAN1',
    documentDate: DATE,
    counterpartyId: card.id,
    currency: 'TRY',
    pricesIncludeVat: false,
    lines: [
      {
        description: 'Danışmanlık',
        accountId: l.account('600'),
        quantity: '1',
        unitPrice: '1000',
        taxCode: 'KDV_GENEL',
      },
    ],
  });
  await post(l.at('/payments'), {
    direction: 'COLLECTION',
    counterpartyId: card.id,
    treasuryAccountId: bank.id,
    amount: '10',
    transactionDate: DATE,
    allocations: [{ documentId: document.id, amount: '10' }],
  });
  const cheque = await post(l.at('/cheques'), {
    type: 'CHEQUE',
    direction: 'INCOMING',
    serialNo: 'K-1',
    bankName: null,
    counterpartyId: card.id,
    issueDate: DATE,
    dueDate: DATE,
    amount: '50',
    currency: 'TRY',
  });
  await post(l.at('/bank-statements/commit'), {
    treasuryAccountId: bank.id,
    fileName: 'ekstre.csv',
    format: 'TABLE',
    rows: ['TELEFON FATURASI', 'KURBAN HAREKET'].map((description, index) => ({
      row: index + 2,
      values: { date: '10.03.2026', description, amount: '-120,00' },
    })),
  });
  const bankLines = (await l.browser.get(l.at('/bank-lines')).then(expectStatus(200))).body
    .data as { id: string; description: string }[];
  const lineId = (description: string) =>
    bankLines.find((line) => line.description === description)?.id ?? '';
  const rule = await post(l.at('/bank-rules'), {
    name: 'Telefon',
    keyword: 'TELEFON',
    direction: 'INCOMING',
    accountId: l.account('770'),
    taxCode: 'KDV_GENEL',
  });
  await post(l.at(`/bank-rules/${rule.id}/apply`), { lineIds: [lineId('TELEFON FATURASI')] });
  const pdf = Buffer.from(`%PDF-1.4\n${randomUUID()}`);
  const file = await post(l.at('/document-files'), {
    fileName: 'kurban.pdf',
    mimeType: 'application/pdf',
    sizeBytes: pdf.length,
  });
  stored.push(`tenants/${l.tenant}/companies/${l.company.id}/uploads/${file.id}`);
  await fetch(file.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: new Uint8Array(pdf),
  });
  await post(l.at(`/document-files/${file.id}/complete`), undefined, 202);
  await dropOcrJob(l, file.id);
  await post(
    l.at('/report-exports'),
    { type: 'VAT_PRECHECK', dateFrom: DATE, dateTo: DATE, format: 'xlsx' },
    202,
  );
  await post('/tenant-exports', undefined, 202);
  const support = await post('/support-requests', {
    companyId: l.company.id,
    reason: 'Deneme amaçlı destek talebi',
  });
  const checkout = await post('/billing/checkouts', {
    planCode: 'PRO',
    firstName: 'Deneme',
    lastName: 'Kişi',
    phone: '+905550000000',
    identityNumber: '11111111111',
    address: 'Deneme Mahallesi 1',
    city: 'İstanbul',
  });
  const member = await addMember(app, l.browser, l.company.id, 'ACCOUNTANT');
  await post(l.at('/invitations'), { email: newEmail(), role: 'ACCOUNTANT' });
  const sql = async (text: string) => {
    const [row] = await l.sql<{ id: string }>(text);
    if (!row) throw new Error(`Kayıt yok: ${text}`);
    return row.id;
  };
  return {
    entry: entry.id,
    draft: draft.id,
    card: card.id,
    bank: bank.id,
    cash: cash.id,
    account: l.account('600'),
    document: document.id as string,
    allocation: await sql('SELECT id FROM payment_allocations'),
    cheque: cheque.id as string,
    statement: await sql('SELECT id FROM bank_statements'),
    bankLine: lineId('KURBAN HAREKET'),
    matchedLine: lineId('TELEFON FATURASI'),
    rule: rule.id as string,
    run: await sql('SELECT id FROM bank_rule_runs'),
    file: file.id as string,
    reportExport: await sql('SELECT id FROM report_snapshots'),
    tenantExport: await sql('SELECT id FROM tenant_exports'),
    support: support.id as string,
    checkout: checkout.id as string,
    member: member.id,
    invitation: await sql('SELECT id FROM invitations WHERE accepted_at IS NULL'),
    session: await sql(`SELECT id FROM sessions WHERE user_id = '${l.owner.id}' LIMIT 1`),
  };
}
type Ids = Awaited<ReturnType<typeof seed>>;

const range = `dateFrom=${DATE}&dateTo=${DATE}`;
const reviewFields = {
  documentType: 'RECEIPT',
  supplierName: '',
  supplierTaxId: '',
  documentNo: '',
  documentDate: DATE,
  dueDate: '',
  counterpartyId: '',
  treasuryAccountId: '',
  currency: 'TRY',
  pricesIncludeVat: true,
  payableTotal: '',
  withholding: false,
  lines: [
    {
      description: 'x',
      accountId: '',
      quantity: '1',
      unitPrice: '1',
      taxCode: null,
      vatExemptionReason: 'yok',
    },
  ],
};

interface Target {
  /** URL'deki `:companyId` dışındaki kimlikler. */
  params: Record<string, keyof Ids>;
  /** Geçerli gövde: istek biçim hatasına değil, sahiplik denetimine takılmalı. */
  body?: (own: Ledger) => object;
  query?: string;
}
const card = {
  type: 'BOTH',
  name: 'Ele geçirildi',
  taxNumber: null,
  email: null,
  phone: null,
  iban: null,
  paymentTermDays: 0,
  riskLimit: null,
  tags: [],
  isActive: true,
  version: 1,
};
const entryBody = (l: Ledger) => ({
  transactionDate: DATE,
  description: 'Ele geçirildi',
  version: 1,
  lines: [l.line('DEBIT', l.account('770'), '1'), l.line('CREDIT', l.account('600'), '1')],
});
const C = '/companies/:companyId';

/** Kimlik alan her uç ve hedef alacağı B kaydı. */
const TARGETS: Record<string, Target> = {
  [`GET ${C}/journal-entries/:id`]: { params: { id: 'entry' } },
  [`PATCH ${C}/journal-entries/:id`]: { params: { id: 'draft' }, body: entryBody },
  [`DELETE ${C}/journal-entries/:id`]: { params: { id: 'draft' } },
  [`POST ${C}/journal-entries/:id/post`]: { params: { id: 'draft' }, body: () => ({ version: 1 }) },
  [`POST ${C}/journal-entries/:id/reverse`]: {
    params: { id: 'entry' },
    body: () => ({ transactionDate: DATE, description: 'Ele geçirildi' }),
  },
  [`GET ${C}/counterparties/:id`]: { params: { id: 'card' } },
  [`PATCH ${C}/counterparties/:id`]: { params: { id: 'card' }, body: () => card },
  [`DELETE ${C}/counterparties/:id`]: { params: { id: 'card' } },
  [`GET ${C}/counterparties/:id/statement`]: { params: { id: 'card' }, query: range },
  [`GET ${C}/counterparties/:id/statement/export`]: {
    params: { id: 'card' },
    query: `${range}&format=pdf`,
  },
  [`GET ${C}/document-files/:id`]: { params: { id: 'file' } },
  [`GET ${C}/document-files/:id/content-url`]: { params: { id: 'file' } },
  [`POST ${C}/document-files/:id/complete`]: { params: { id: 'file' } },
  [`POST ${C}/document-files/:id/retry`]: { params: { id: 'file' } },
  [`PATCH ${C}/document-files/:id/review`]: {
    params: { id: 'file' },
    body: () => ({ version: 1, fields: reviewFields }),
  },
  [`POST ${C}/document-files/:id/approve`]: {
    params: { id: 'file' },
    body: () => ({ version: 1, fields: reviewFields }),
  },
  [`POST ${C}/document-files/:id/discard`]: { params: { id: 'file' } },
  [`GET ${C}/documents/:id`]: { params: { id: 'document' } },
  [`POST ${C}/documents/:id/allocations`]: {
    params: { id: 'document' },
    body: () => ({ journalEntryId: ids.entry, amount: '1' }),
  },
  [`DELETE ${C}/documents/:id/allocations/:allocationId`]: {
    params: { id: 'document', allocationId: 'allocation' },
  },
  [`DELETE ${C}/bank-statements/:id`]: { params: { id: 'statement' } },
  [`POST ${C}/bank-lines/:id/match`]: {
    params: { id: 'bankLine' },
    body: () => ({ kind: 'ENTRY', journalEntryId: ids.entry }),
  },
  [`POST ${C}/bank-lines/:id/unmatch`]: { params: { id: 'matchedLine' }, body: () => ({}) },
  [`POST ${C}/bank-lines/:id/ignore`]: {
    params: { id: 'bankLine' },
    body: () => ({ ignored: true }),
  },
  [`PATCH ${C}/bank-rules/:id`]: {
    params: { id: 'rule' },
    body: (l) => ({
      name: 'Ele geçirildi',
      keyword: 'TELEFON',
      direction: 'INCOMING',
      accountId: l.account('770'),
      taxCode: 'KDV_GENEL',
      isActive: true,
      version: 1,
    }),
  },
  [`POST ${C}/bank-rules/:id/apply`]: {
    params: { id: 'rule' },
    body: () => ({ lineIds: [ids.bankLine] }),
  },
  [`POST ${C}/bank-rule-runs/:id/undo`]: { params: { id: 'run' } },
  [`POST ${C}/report-exports/:id/download`]: { params: { id: 'reportExport' } },
  [`PATCH ${C}/treasury-accounts/:id`]: {
    params: { id: 'bank' },
    body: () => ({ name: 'Ele geçirildi', bankName: null, iban: null, isActive: true, version: 1 }),
  },
  [`POST ${C}/cheques/:id/status`]: {
    params: { id: 'cheque' },
    body: () => ({ status: 'BOUNCED', transactionDate: DATE, version: 1 }),
  },
  [`PATCH ${C}/members/:userId`]: {
    params: { userId: 'member' },
    body: () => ({ role: 'READ_ONLY_AUDITOR' }),
  },
  [`DELETE ${C}/members/:userId`]: { params: { userId: 'member' } },
  [`DELETE ${C}/invitations/:invitationId`]: { params: { invitationId: 'invitation' } },
  'PATCH /members/:userId': { params: { userId: 'member' }, body: () => ({ status: 'DISABLED' }) },
  'POST /tenant-exports/:id/download': { params: { id: 'tenantExport' } },
  'GET /support-requests/:id/events': { params: { id: 'support' } },
  'POST /support-requests/:id/approve': {
    params: { id: 'support' },
    body: () => ({ adminReason: 'x', minutes: 30 }),
  },
  'POST /support-requests/:id/end': { params: { id: 'support' } },
  'POST /billing/checkouts/:id/complete': { params: { id: 'checkout' } },
  'POST /billing/checkouts/:id/test-payment': {
    params: { id: 'checkout' },
    body: () => ({ outcome: 'SUCCESS' }),
  },
  'DELETE /auth/sessions/:sessionId': { params: { sessionId: 'session' } },
};

const call = (browser: Browser, route: Route, values: Record<string, string>, extra: object = {}) =>
  browser.send(
    route.method,
    fill(route.path, values),
    route.method === 'get' || route.method === 'delete' ? undefined : extra,
  );

/** B'nin bütün şirket verisinin özeti: saldırı denemeleri tek satırı bile değiştirmemeli. */
async function fingerprint(l: Ledger): Promise<string> {
  const parts = [];
  for (const table of COMPANY_TABLES) {
    const name = getTableName(table);
    // İki kuyruk işi (rapor çıktısı) arka planda kendi durumunu değiştirir.
    if (name === 'report_snapshots') continue;
    const [row] = await l.sql<{ hash: string }>(
      `SELECT md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS hash FROM ${name} t`,
    );
    parts.push(`${name}:${row?.hash}`);
  }
  return parts.join('\n');
}

beforeAll(async () => {
  app = await createApp();
  routes = listRoutes(app);
  [a, b] = await Promise.all([createLedger(app), createLedger(app)]);
  await openPlansForSale();
  ids = await seed(b);
}, 60_000);
afterAll(async () => {
  const storage = app.get(StorageService, { strict: false });
  await Promise.all(stored.filter(Boolean).map((key) => storage.discard(key)));
  await app.close();
});

describe('kapsam', () => {
  it('uçlar koddan okunur ve hepsi erişim seviyesini bildirir', () => {
    expect(routes.length).toBeGreaterThan(130);
    expect(routes.filter(({ rule }) => !rule).map(({ key }) => key)).toEqual([]);
  });

  it('kimlik alan her tenant ucu saldırı listesindedir', () => {
    const expected = routes
      .filter(({ path, rule }) => rule.level === 'tenant' || path.startsWith('/auth/'))
      .filter(({ path }) => params(path).some((name) => name !== 'companyId'))
      .map(({ key }) => key);
    expect(Object.keys(TARGETS).sort()).toEqual(expected.sort());
  });

  it('açık (oturumsuz) uçlar yalnızca bilinenlerdir', () => {
    expect(
      routes
        .filter(({ rule }) => rule.level === 'public')
        .map(({ key }) => key)
        .sort(),
    ).toEqual([
      'GET /health',
      'POST /auth/forgot-password',
      'POST /auth/invitations/accept',
      'POST /auth/invitations/preview',
      'POST /auth/login',
      'POST /auth/register',
      'POST /auth/reset-password',
      'POST /auth/verify-email',
      'POST /billing/callbacks/:id',
      'POST /billing/webhooks/:provider',
      'POST /einvoice/webhooks/:provider',
      'POST /inbox/webhook',
    ]);
  });

  it('hedef kayıtlar gerçekten vardır: sahibi hepsini okuyabilir', async () => {
    const reads = Object.entries(TARGETS).filter(([key]) => key.startsWith('GET '));
    for (const [key, target] of reads) {
      const route = routes.find((item) => item.key === key) as Route;
      const path = fill(route.path, { companyId: b.company.id, ...resolve(target) });
      const { status } = await b.browser.get(`${path}?${target.query ?? ''}`);
      expect([key, status]).toEqual([key, 200]);
    }
  });
});

const resolve = (target: Target) =>
  Object.fromEntries(Object.entries(target.params).map(([name, id]) => [name, ids[id]]));

describe('tenant A → B', () => {
  it('B şirketinin her ucu, kayıt kimliğinden bağımsız 404 döner', async () => {
    const before = await fingerprint(b);
    const results = [];
    for (const route of routes.filter(({ path }) => path.startsWith(C))) {
      const target = TARGETS[route.key];
      const values = { companyId: b.company.id, ...(target ? resolve(target) : {}) };
      const { status } = await call(a.browser, route, values, target?.body?.(a));
      results.push([route.key, status]);
    }
    expect(results.filter(([, status]) => status !== 404)).toEqual([]);
    expect(results.length).toBeGreaterThan(80);
    expect(await fingerprint(b)).toBe(before);
  });

  it('kendi şirketinin adresinde B kaydının kimliği 404 döner', async () => {
    const before = await fingerprint(b);
    const results = [];
    for (const [key, target] of Object.entries(TARGETS)) {
      const route = routes.find((item) => item.key === key) as Route;
      const path = fill(route.path, { companyId: a.company.id, ...resolve(target) });
      const { status } = await a.browser.send(
        route.method,
        target.query ? `${path}?${target.query}` : path,
        target.body?.(a),
      );
      results.push([key, status]);
    }
    expect(results.filter(([, status]) => status !== 404)).toEqual([]);
    expect(await fingerprint(b)).toBe(before);
    // B'nin oturumu, üyesi ve destek talebi de yerinde.
    await b.browser.get('/auth/me').then(expectStatus(200));
    const members = (await b.browser.get(b.at('/members')).then(expectStatus(200))).body.data;
    expect(members.map((member: { userId: string }) => member.userId)).toContain(ids.member);
  });

  it('gövdeye gömülen B kimlikleri kabul edilmez', async () => {
    const before = await fingerprint(b);
    const own = { card: await a.card('Kendi Cari'), bank: await a.treasury('BANK') };
    const line = { description: 'Satır', quantity: '1', unitPrice: '10', taxCode: 'KDV_GENEL' };
    const document = {
      direction: 'OUTGOING',
      documentType: 'INVOICE',
      documentNo: 'A1',
      documentDate: DATE,
      counterpartyId: own.card.id,
      currency: 'TRY',
      pricesIncludeVat: false,
      lines: [{ ...line, accountId: a.account('600') }],
    };
    const payment = {
      direction: 'COLLECTION',
      counterpartyId: own.card.id,
      treasuryAccountId: own.bank.id,
      amount: '10',
      transactionDate: DATE,
    };
    const transfer = { amount: '1', transactionDate: DATE };
    const entry = (accountId: string, extra: object = {}) =>
      a.entryBody([
        a.line('DEBIT', accountId, '1', extra),
        a.line('CREDIT', a.account('600'), '1'),
      ]);
    const attacks: [string, object][] = [
      ['/journal-entries', entry(ids.account)],
      ['/journal-entries', entry(a.account('120'), { counterpartyId: ids.card })],
      ['/documents', { ...document, counterpartyId: ids.card }],
      ['/documents', { ...document, lines: [{ ...line, accountId: ids.account }] }],
      [
        '/documents',
        { ...document, documentType: 'RECEIPT', counterpartyId: null, treasuryAccountId: ids.bank },
      ],
      ['/payments', { ...payment, counterpartyId: ids.card }],
      ['/payments', { ...payment, treasuryAccountId: ids.bank }],
      ['/payments', { ...payment, allocations: [{ documentId: ids.document, amount: '1' }] }],
      ['/treasury-transfers', { ...transfer, fromId: own.bank.id, toId: ids.bank }],
      ['/treasury-transfers', { ...transfer, fromId: ids.bank, toId: own.bank.id }],
      [
        '/cheques',
        {
          type: 'CHEQUE',
          direction: 'INCOMING',
          serialNo: 'A-1',
          bankName: null,
          counterpartyId: ids.card,
          issueDate: DATE,
          dueDate: DATE,
          amount: '5',
          currency: 'TRY',
        },
      ],
      [
        '/bank-statements/commit',
        {
          treasuryAccountId: ids.bank,
          fileName: 'x.csv',
          format: 'TABLE',
          rows: [{ row: 2, values: { date: '10.03.2026', description: 'x', amount: '1,00' } }],
        },
      ],
      [
        '/bank-rules',
        {
          name: 'Kural',
          keyword: 'TELEFON',
          direction: 'INCOMING',
          accountId: ids.account,
          taxCode: 'KDV_GENEL',
        },
      ],
      ['/einvoices', { documentId: ids.document, kind: 'EINVOICE' }],
    ];
    for (const [path, body] of attacks) {
      const response = await a.browser.post(a.at(path), body);
      const issues = (response.body.details ?? []).map(({ issue }: { issue: string }) => issue);
      // Yanıt, kaydın başka hesapta var olduğunu ele vermez: "yok" ile aynıdır.
      const rejected =
        response.status === 404 || (response.status === 400 && issues.includes('NOT_FOUND'));
      expect({ path, status: response.status, issues, rejected }).toMatchObject({ rejected: true });
    }
    // Aynı gövdelerin temiz hâli geçerlidir: redlerin nedeni B kimliğidir.
    await a.browser.post(a.at('/documents'), document).then(expectStatus(201));
    await a.browser.post(a.at('/payments'), payment).then(expectStatus(201));
    await a.browser
      .post('/support-requests', { companyId: ids.card, reason: 'Deneme amaçlı destek talebi' })
      .then(expectStatus(404));
    await a.browser
      .post('/support-requests', { companyId: b.company.id, reason: 'Deneme amaçlı destek talebi' })
      .then(expectStatus(404));
    expect(await fingerprint(b)).toBe(before);
  });
});

describe('oturum, yetki ve köken', () => {
  const values = (route: Route) => ({
    companyId: b.company.id,
    code: 'PRO',
    id: randomUUID(),
    ...(TARGETS[route.key] ? resolve(TARGETS[route.key] as Target) : {}),
  });

  it('oturumsuz istek açık olmayan her uçta 401 alır', async () => {
    const guest = new Browser(app);
    for (const route of routes.filter(({ rule }) => rule.level !== 'public')) {
      expect([route.key, (await call(guest, route, values(route))).status]).toEqual([
        route.key,
        401,
      ]);
    }
  });

  it('CSRF: yabancı kökenden gelen yazma isteği, geçerli oturumla bile 403 alır', async () => {
    const before = await fingerprint(b);
    const writes = routes.filter(({ method, rule }) => method !== 'get' && rule.level !== 'public');
    for (const route of writes) {
      for (const Origin of ['https://saldirgan.example', 'null']) {
        const { status } = await b.browser.send(
          route.method,
          fill(route.path, values(route)),
          route.method === 'delete' ? undefined : (TARGETS[route.key]?.body?.(b) ?? {}),
          { Origin },
        );
        expect([route.key, Origin, status]).toEqual([route.key, Origin, 403]);
      }
    }
    expect(await fingerprint(b)).toBe(before);
  });

  it('salt okunur denetçi, izni olmayan her şirket ucunda 403 alır', async () => {
    const auditor = await addMember(app, b.browser, b.company.id, 'READ_ONLY_AUDITOR');
    const denied = routes.filter(
      ({ path, rule }) =>
        path.startsWith(C) &&
        rule.permission &&
        !hasPermission('READ_ONLY_AUDITOR', rule.permission),
    );
    expect(denied.length).toBeGreaterThan(40);
    for (const route of denied) {
      const { status } = await call(auditor.browser, route, values(route));
      expect([route.key, status]).toEqual([route.key, 403]);
    }
  });

  it('platform uçları tenant sahibine kapalıdır', async () => {
    const platform = routes.filter(({ rule }) => rule.level === 'platform');
    expect(platform.length).toBeGreaterThan(5);
    for (const route of platform) {
      const { status } = await call(b.browser, route, values(route));
      expect([route.key, [403, 404].includes(status)]).toEqual([route.key, true]);
    }
    const [{ status }] = (await query<{ status: string }>(
      { tenant: b.tenant, user: b.owner.id },
      'SELECT status FROM tenants',
    )) as [{ status: string }];
    expect(status).toBe('ACTIVE');
  });
});
