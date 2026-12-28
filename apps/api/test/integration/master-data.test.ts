import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Account, Company, Counterparty, TaxRate } from '@on-muhasebe/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ACCOUNTS } from '../../src/modules/accounting/default-accounts';
import { TcmbClient } from '../../src/modules/accounting/tcmb.client';
import {
  addMember,
  type Browser,
  createApp,
  createCompany,
  createOwner,
  expectStatus,
  query,
  type TestUser,
} from './harness';

const DENIED = /row-level security|permission denied/;
const VKN = '4840847211';
const TCKN = '10000000146';
const IBAN = 'TR330006100519786457841326';
const card = {
  type: 'CUSTOMER',
  name: 'Işık Yapı Ltd',
  taxNumber: VKN,
  email: 'bilgi@example.test',
  phone: '+90 212 000 00 00',
  iban: 'TR33 0006 1005 1978 6457 8413 26',
  paymentTermDays: 30,
  riskLimit: '1250.5',
  tags: ['Toptan', 'İzmir'],
};
const plain = { ...card, taxNumber: null, iban: null, riskLimit: null };

let app: NestExpressApplication;
let a: TestUser;
let tenant: string;
let first: Company;
let second: Company;

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  a = await createOwner(app);
  tenant = (await a.browser.get('/auth/me')).body.activeTenantId;
  first = await createCompany(a.browser, 'Birinci');
  second = await createCompany(a.browser, 'İkinci');
});

const at = (company: Company, path: string) => `/companies/${company.id}${path}`;
const addCard = async (browser: Browser, company: Company, body: object = card) =>
  (await browser.post(at(company, '/counterparties'), body).then(expectStatus(201)))
    .body as Counterparty;
const accountId = async (code: string, company = first): Promise<string> => {
  const { body } = await a.browser.get(at(company, '/accounts')).then(expectStatus(200));
  const account = (body.data as Account[]).find((item) => item.code === code);
  if (!account) throw new Error(`Hesap yok: ${code}`);
  return account.id;
};
const split = async (browser: Browser, code: string, name: string) =>
  browser.post(at(first, '/accounts'), { parentId: await accountId(code), name });
const search = async (browser: Browser, body: object = {}, company = first) =>
  (await browser.post(at(company, '/counterparties/search'), body).then(expectStatus(200))).body;
const taxRates = async (date?: string): Promise<TaxRate[]> =>
  (
    await a.browser
      .get(at(first, `/tax-rates${date ? `?date=${date}` : ''}`))
      .then(expectStatus(200))
  ).body.data;
const vat = (code: string, rate: string, validFrom: string) =>
  a.browser.post(at(first, '/tax-rates'), { code, name: 'Deneme oranı', rate, validFrom });

describe('yeni şirket', () => {
  it('varsayılan hesap planı ağaç olarak gelir', async () => {
    const response = await a.browser.get(at(first, '/accounts')).then(expectStatus(200));
    const accounts: Account[] = response.body.data;
    expect(accounts).toHaveLength(DEFAULT_ACCOUNTS.length);
    const byId = new Map(accounts.map((account) => [account.id, account]));
    const path = (code: string) => {
      const codes: string[] = [];
      let current = accounts.find((account) => account.code === code);
      while (current) {
        codes.push(current.code);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return codes;
    };
    for (const code of ['100', '102', '120', '191', '320', '391', '600', '770']) {
      expect(path(code)).toEqual([code, code.slice(0, 2), code.slice(0, 1)]);
    }
  });

  it('güncel KDV oranları gelir', async () => {
    const rates = await taxRates('2026-12-23');
    expect(rates.map(({ code, rate }) => [code, rate])).toEqual([
      ['KDV_GENEL', '20.0000'],
      ['KDV_INDIRIMLI_1', '1.0000'],
      ['KDV_INDIRIMLI_2', '10.0000'],
    ]);
  });

  it('TRY, USD, EUR ve GBP tanımlıdır', async () => {
    const rows = await query<{ code: string }>({}, 'SELECT code FROM currencies ORDER BY code');
    expect(rows.map(({ code }) => code)).toEqual(['EUR', 'GBP', 'TRY', 'USD']);
  });

  it('plansız eski şirkete plan sonradan yüklenir, ikinci yükleme çoğaltmaz', async () => {
    const [legacy] = await query<{ id: string }>(
      { tenant },
      `INSERT INTO companies (tenant_id, legal_name) VALUES ($1, 'Eski') RETURNING id`,
      [tenant],
    );
    const path = `/companies/${legacy?.id}/accounts`;
    expect((await a.browser.get(path)).body.data).toEqual([]);
    const results = await Promise.all([
      a.browser.post(`${path}/load-defaults`),
      a.browser.post(`${path}/load-defaults`),
    ]);
    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    expect((await a.browser.get(path)).body.data).toHaveLength(DEFAULT_ACCOUNTS.length);
  });
});

describe('cari kart', () => {
  it('oluşturur, okur, günceller, siler', async () => {
    const created = await addCard(a.browser, first);
    expect(created).toMatchObject({
      taxNumber: VKN,
      iban: IBAN,
      riskLimit: '1250.5000',
      tags: ['Toptan', 'İzmir'],
      isActive: true,
      version: 1,
      balance: '0.0000',
    });
    const path = at(first, `/counterparties/${created.id}`);
    expect((await a.browser.get(path)).body).toEqual(created);
    const change = { ...card, taxNumber: TCKN, paymentTermDays: 45, isActive: false, version: 1 };
    const updated = await a.browser.send('patch', path, change).then(expectStatus(200));
    expect(updated.body).toMatchObject({ taxNumber: TCKN, paymentTermDays: 45, version: 2 });
    expect((await a.browser.send('patch', path, change)).body.code).toBe('VERSION_CONFLICT');
    await a.browser.send('delete', path).then(expectStatus(204));
    await a.browser.get(path).then(expectStatus(404));
  });

  it.each([
    ['taxNumber', '4840847212'],
    ['taxNumber', '10000000147'],
    ['taxNumber', '123'],
    ['iban', 'TR330006100519786457841327'],
    ['iban', 'TR33'],
    ['riskLimit', '-1'],
    ['riskLimit', 1250.5],
    ['paymentTermDays', 366],
    ['tags', Array.from({ length: 11 }, (_, index) => `e${index}`)],
    ['email', 'eposta'],
  ])('geçersiz %s reddedilir: %s', async (field, value) => {
    const response = await a.browser.post(at(first, '/counterparties'), {
      ...card,
      [field]: value,
    });
    expect([response.status, response.body.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(response.body.details[0].field).toBe(field);
    expect(JSON.stringify(response.body)).not.toContain(String(value));
  });

  it('şirkette de geçersiz VKN reddedilir', async () => {
    await a.browser
      .post('/companies', { legalName: 'Hatalı', taxOffice: null, taxNumber: '4840847212' })
      .then(expectStatus(400));
  });

  it('aynı vergi numarası şirket içinde bir kez, başka şirkette yine kullanılabilir', async () => {
    await addCard(a.browser, first);
    const again = await a.browser.post(at(first, '/counterparties'), card);
    expect([again.status, again.body.code]).toEqual([409, 'COUNTERPARTY_ALREADY_EXISTS']);
    await addCard(a.browser, second);
    await addCard(a.browser, first, plain);
    await addCard(a.browser, first, plain);
  });

  it('arama Türkçe harf, etiket ve VKN ile çalışır; % joker değildir', async () => {
    await addCard(a.browser, first);
    await addCard(a.browser, first, { ...plain, name: 'Çınar Gıda', type: 'BOTH', tags: [] });
    await addCard(a.browser, first, { ...plain, name: 'Zeytin AŞ', type: 'VENDOR', tags: [] });
    const found = async (body: object) =>
      (await search(a.browser, body)).data.map(({ name }: Counterparty) => name);
    expect(await found({})).toEqual(['Çınar Gıda', 'Işık Yapı Ltd', 'Zeytin AŞ']);
    for (const text of ['ışık', 'ISIK', 'isik yapi', 'izmir', VKN.slice(0, 4)]) {
      expect([text, await found({ search: text })]).toEqual([text, ['Işık Yapı Ltd']]);
    }
    expect(await found({ search: '%' })).toEqual([]);
    expect(await found({ type: 'CUSTOMER' })).toEqual(['Çınar Gıda', 'Işık Yapı Ltd']);
    expect(await found({ type: 'VENDOR' })).toEqual(['Çınar Gıda', 'Zeytin AŞ']);
    const paged = await search(a.browser, { page: 2, pageSize: 2 });
    expect(paged.page).toEqual({ page: 2, pageSize: 2, totalItems: 3, totalPages: 2 });
    expect(paged.data).toHaveLength(1);
  });

  it('pasif kart yalnızca istenirse listelenir', async () => {
    const { id } = await addCard(a.browser, first);
    await a.browser
      .send('patch', at(first, `/counterparties/${id}`), { ...card, isActive: false, version: 1 })
      .then(expectStatus(200));
    expect((await search(a.browser)).data).toEqual([]);
    expect((await search(a.browser, { includeInactive: true })).data).toHaveLength(1);
  });

  it('tekrarlanan istek ikinci kart oluşturmaz', async () => {
    const headers = { 'Idempotency-Key': randomUUID() };
    const path = at(first, '/counterparties');
    const one = await a.browser.post(path, plain, headers).then(expectStatus(201));
    const two = await a.browser.post(path, plain, headers).then(expectStatus(201));
    expect(two.body).toEqual(one.body);
    expect((await search(a.browser)).page.totalItems).toBe(1);
  });

  it('denetim izinde kişisel veriler maskelidir', async () => {
    await addCard(a.browser, first);
    const rows = await query<{ after_json: Record<string, unknown> }>(
      { user: a.id, tenant },
      `SELECT after_json FROM audit_logs WHERE action = 'counterparty.created'`,
    );
    expect(rows).toHaveLength(1);
    const text = JSON.stringify(rows);
    for (const secret of [VKN, IBAN, card.email, card.phone]) expect(text).not.toContain(secret);
    expect(text).toContain('1250.5');
  });
});

describe('yetki', () => {
  it('finans personeli kart düzenler ama risk limitini değiştiremez', async () => {
    const staff = await addMember(app, a.browser, first.id, 'FINANCE_STAFF');
    await staff.browser.post(at(first, '/counterparties'), card).then(expectStatus(403));
    await addCard(staff.browser, first, plain);
    const { id } = await addCard(a.browser, first);
    const path = at(first, `/counterparties/${id}`);
    const change = { ...card, name: 'Yeni ad', isActive: true, version: 1 };
    await staff.browser.send('patch', path, { ...change, riskLimit: null }).then(expectStatus(403));
    await staff.browser.send('patch', path, change).then(expectStatus(200));
  });

  it.each([
    ['ACCOUNTANT', 201, 200],
    ['FINANCE_STAFF', 201, 403],
    ['READ_ONLY_AUDITOR', 403, 403],
  ] as const)('%s: okuma açık, yazma matrise göre', async (role, cardStatus, taxStatus) => {
    const { browser } = await addMember(app, a.browser, first.id, role);
    for (const path of ['/accounts', '/tax-rates', '/exchange-rates']) {
      await browser.get(at(first, path)).then(expectStatus(200));
    }
    await search(browser);
    await browser.post(at(first, '/counterparties'), plain).then(expectStatus(cardStatus));
    await browser.post(at(first, '/accounts/load-defaults')).then(expectStatus(taxStatus));
    await split(browser, '770', 'Kira').then(expectStatus(taxStatus === 200 ? 201 : 403));
    await browser
      .post(at(first, '/exchange-rates'), { currency: 'USD', rate: '50', rateDate: '2026-01-05' })
      .then(expectStatus(taxStatus));
    await browser
      .post(at(first, '/tax-rates'), {
        code: 'OIV',
        name: 'Deneme',
        rate: '10',
        validFrom: '2026-01-01',
      })
      .then(expectStatus(taxStatus === 200 ? 201 : 403));
  });
});

describe('alt hesap', () => {
  const line = (accountId: string, side: 'DEBIT' | 'CREDIT') => ({
    side,
    accountId,
    amount: '100',
    currency: 'TRY',
  });
  const draft = (debit: string, credit: string) =>
    a.browser.post(at(first, '/journal-entries'), {
      transactionDate: '2026-03-10',
      description: 'Deneme fişi',
      lines: [line(debit, 'DEBIT'), line(credit, 'CREDIT')],
    });

  it('sıradaki kodu verir; kayıt artık ana hesaba değil alt hesaba yapılır', async () => {
    const rent = (await split(a.browser, '770', 'Kira').then(expectStatus(201))).body as Account;
    expect(rent).toMatchObject({ code: '770.01', name: 'Kira', type: 'EXPENSE', isSystem: false });
    const [second, third] = await Promise.all([
      split(a.browser, '770', 'Aidat'),
      split(a.browser, '770', 'Temizlik'),
    ]);
    expect([second.body.code, third.body.code].sort()).toEqual(['770.02', '770.03']);
    const credit = await accountId('500');
    await draft(rent.id, credit).then(expectStatus(201));
    // Kayıt girdikten sonra da yeni alt hesap açılabilir.
    await split(a.browser, '770', 'Kargo').then(expectStatus(201));
    const main = await draft(await accountId('770'), credit);
    expect([main.status, main.body.code]).toEqual([422, 'ACCOUNT_NOT_POSTABLE']);
  });

  it('alt hesabı olan hesabı toplu aktarma ve banka kuralı da kabul etmez', async () => {
    await split(a.browser, '770', 'Kira').then(expectStatus(201));
    await addCard(a.browser, first);
    const row = {
      direction: 'Gider',
      documentDate: '10.03.2026',
      counterparty: card.name,
      description: 'Kira',
      netAmount: '100',
      vatRate: '20',
    };
    const preview = await a.browser
      .post(at(first, '/imports/preview'), {
        kind: 'DOCUMENTS',
        rows: ['770', '770.01'].map((accountCode, i) => ({
          row: i + 2,
          values: { ...row, accountCode },
        })),
      })
      .then(expectStatus(200));
    expect(preview.body.errors).toEqual([
      { row: 2, field: 'accountCode', issue: 'HAS_SUB_ACCOUNTS' },
    ]);
    const rule = await a.browser.post(at(first, '/bank-rules'), {
      name: 'Kira',
      keyword: 'kira',
      direction: 'INCOMING',
      accountId: await accountId('770'),
      taxCode: 'KDV_GENEL',
    });
    expect([rule.status, rule.body.details[0].issue]).toEqual([400, 'HAS_SUB_ACCOUNTS']);
  });

  it('kaydı veya banka kuralı olan hesabı bölmez', async () => {
    await draft(await accountId('770'), await accountId('500')).then(expectStatus(201));
    await a.browser
      .post(at(first, '/bank-rules'), {
        name: 'Reklam',
        keyword: 'reklam',
        direction: 'INCOMING',
        accountId: await accountId('760'),
        taxCode: 'KDV_GENEL',
      })
      .then(expectStatus(201));
    for (const code of ['770', '760']) {
      const response = await split(a.browser, code, 'Kira');
      expect([response.status, response.body.code]).toEqual([409, 'ACCOUNT_IN_USE']);
    }
  });

  it('sistemin kayıt yaptığı hesabı ve başka şirketin hesabını kabul etmez', async () => {
    for (const code of ['102', '120', '191', '320', '391', '646', '77']) {
      expect((await split(a.browser, code, 'Kira')).status).toBe(400);
    }
    const foreign = await accountId('770', second);
    const response = await a.browser.post(at(first, '/accounts'), {
      parentId: foreign,
      name: 'Kira',
    });
    expect(response.status).toBe(400);
  });
});

describe('izolasyon', () => {
  const routes = (company: Company, id: string) =>
    [
      ['get', at(company, '/accounts'), undefined],
      ['post', at(company, '/accounts/load-defaults'), undefined],
      ['post', at(company, '/accounts'), { parentId: id, name: 'Kira' }],
      ['post', at(company, '/counterparties/search'), {}],
      ['post', at(company, '/counterparties'), plain],
      ['get', at(company, `/counterparties/${id}`), undefined],
      ['patch', at(company, `/counterparties/${id}`), { ...card, isActive: true, version: 1 }],
      ['delete', at(company, `/counterparties/${id}`), undefined],
      ['get', at(company, '/tax-rates'), undefined],
      [
        'post',
        at(company, '/tax-rates'),
        { code: 'X1', name: 'xx', rate: '1', validFrom: '2026-01-01' },
      ],
      ['get', at(company, '/exchange-rates'), undefined],
      [
        'post',
        at(company, '/exchange-rates'),
        { currency: 'USD', rate: '1', rateDate: '2026-01-05' },
      ],
      ['post', at(company, '/exchange-rates/tcmb-import'), { date: '2026-01-05' }],
    ] as const;

  it('tenant A → B ve atanmadığı şirket: her uç 404', async () => {
    const b = await createOwner(app);
    const member = await addMember(app, a.browser, second.id, 'ACCOUNTANT');
    const { id } = await addCard(a.browser, first);
    for (const outsider of [b.browser, member.browser]) {
      for (const [method, path, body] of routes(first, id)) {
        const response = await outsider.send(method, path, body);
        expect([method, path, response.status]).toEqual([method, path, 404]);
      }
    }
    await a.browser.get(at(first, `/counterparties/${id}`)).then(expectStatus(200));
  });

  it('kart, kendi yetkili olduğu başka şirketin yolundan da açılmaz', async () => {
    const { id } = await addCard(a.browser, first);
    const path = at(second, `/counterparties/${id}`);
    await a.browser.get(path).then(expectStatus(404));
    await a.browser.send('delete', path).then(expectStatus(404));
    await a.browser
      .send('patch', path, { ...card, isActive: true, version: 1 })
      .then(expectStatus(404));
  });

  it('RLS: şirket bağlamı dışında satır görünmez, başka şirkete yazılamaz', async () => {
    await addCard(a.browser, first);
    await vat('OIV', '10', '2026-01-01').then(expectStatus(201));
    await a.browser
      .post(at(first, '/exchange-rates'), { currency: 'USD', rate: '50', rateDate: '2026-01-05' })
      .then(expectStatus(200));
    const own = { user: a.id, tenant, company: first.id };
    for (const table of ['accounts', 'counterparties', 'exchange_rates', 'tax_rates']) {
      const sql = `SELECT 1 FROM ${table} WHERE company_id IS NOT NULL`;
      expect((await query(own, sql)).length).toBeGreaterThan(0);
      expect(await query({}, sql)).toEqual([]);
      expect(await query({ user: a.id, tenant }, sql)).toEqual([]);
      const foreign = `SELECT 1 FROM ${table} WHERE company_id = '${first.id}'`;
      expect(await query({ ...own, company: second.id }, foreign)).toEqual([]);
      expect(await query({ ...own, tenant: randomUUID() }, foreign)).toEqual([]);
    }
    await expect(
      query(
        { ...own, company: second.id },
        `INSERT INTO counterparties (tenant_id, company_id, type, name) VALUES ($1, $2, 'BOTH', 'x')`,
        [tenant, first.id],
      ),
    ).rejects.toThrow(DENIED);
  });

  it('hesap, başka şirketin hesabına bağlanamaz', async () => {
    const [foreign] = await query<{ id: string }>(
      { tenant, company: first.id },
      `SELECT id FROM accounts WHERE code = '100'`,
    );
    await expect(
      query(
        { tenant, company: second.id },
        `INSERT INTO accounts (tenant_id, company_id, code, name, type, parent_id)
         VALUES ($1, $2, '100.01', 'x', 'ASSET', $3)`,
        [tenant, second.id, foreign?.id],
      ),
    ).rejects.toThrow('accounts_parent_fk');
  });
});

describe('vergi oranı geçmişi', () => {
  it('oran tarihe göre seçilir; değişiklik günü sınırı doğrudur', async () => {
    const general = async (date: string) =>
      (await taxRates(date)).find(({ code }) => code === 'KDV_GENEL')?.rate;
    expect(await general('2023-07-09')).toBe('18.0000');
    expect(await general('2023-07-10')).toBe('20.0000');
  });

  it('yeni oran eskisini kapatır, geçmiş tarihin sonucu değişmez', async () => {
    await vat('KDV_GENEL', '22', '2027-01-01').then(expectStatus(201));
    await vat('KDV_GENEL', '24.5', '2027-07-01').then(expectStatus(201));
    const general = async (date: string) =>
      (await taxRates(date)).filter(({ code }) => code === 'KDV_GENEL').map(({ rate }) => rate);
    expect(await general('2023-01-01')).toEqual(['18.0000']);
    expect(await general('2026-12-31')).toEqual(['20.0000']);
    expect(await general('2027-01-01')).toEqual(['22.0000']);
    expect(await general('2027-06-30')).toEqual(['22.0000']);
    expect(await general('2027-07-01')).toEqual(['24.5000']);
    // Başka şirket etkilenmez.
    const other = await a.browser.get(at(second, '/tax-rates?date=2027-01-01'));
    expect(other.body.data[0].rate).toBe('20.0000');
  });

  it('geçmişe araya oran sokulamaz', async () => {
    await vat('OIV', '10', '2026-06-01').then(expectStatus(201));
    for (const date of ['2026-06-01', '2026-01-01']) {
      const response = await vat('OIV', '12', date);
      expect([response.status, response.body.code]).toEqual([409, 'TAX_RATE_OVERLAP']);
    }
  });

  it('eşzamanlı ilk kayıtlardan yalnızca biri yazılır', async () => {
    const responses = await Promise.all([
      vat('OIV', '10', '2026-06-01'),
      vat('OIV', '11', '2026-06-01'),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
  });

  it('uygulama rolü geçmiş ve sistem oranını değiştiremez', async () => {
    await vat('OIV', '10', '2026-01-01');
    await vat('OIV', '12', '2026-06-01');
    const own = { user: a.id, tenant, company: first.id };
    await expect(query(own, 'UPDATE tax_rates SET rate = 1')).rejects.toThrow(DENIED);
    await expect(query(own, 'DELETE FROM tax_rates')).rejects.toThrow(DENIED);
    await expect(
      query(own, `UPDATE tax_rates SET valid_to = '2030-01-01' WHERE valid_to IS NOT NULL`),
    ).rejects.toThrow('Geçmiş vergi oranı');
    expect(
      await query(
        own,
        `UPDATE tax_rates SET valid_to = '2030-01-01' WHERE tenant_id IS NULL RETURNING 1`,
      ),
    ).toEqual([]);
    await expect(
      query(
        own,
        `INSERT INTO tax_rates (code, name, rate, valid_from) VALUES ('X', 'x', 1, '2026-01-01')`,
      ),
    ).rejects.toThrow(DENIED);
  });
});

describe('kur', () => {
  const save = (body: object) => a.browser.post(at(first, '/exchange-rates'), body);
  const usd = { currency: 'USD', rate: '51.12345678', rateDate: '2026-12-22' };
  const list = async () => (await a.browser.get(at(first, '/exchange-rates'))).body;
  const stub = () =>
    vi.spyOn(app.get(TcmbClient), 'fetchBulletin').mockResolvedValue({
      rateDate: '2026-12-22',
      rates: [
        { currency: 'USD', rate: '51.37440000' },
        { currency: 'EUR', rate: '60.10000000' },
        { currency: 'GBP', rate: '68.90550000' },
      ],
    });

  it('elle girilen kuru kaynağı ve tarihiyle tam hassasiyette saklar', async () => {
    const saved = await save(usd).then(expectStatus(200));
    expect(saved.body).toMatchObject({
      baseCurrency: 'USD',
      quoteCurrency: 'TRY',
      rate: '51.12345678',
      rateDate: '2026-12-22',
      source: 'MANUAL',
    });
    await save({ ...usd, rate: '51.2' }).then(expectStatus(200));
    const { data, page } = await list();
    expect(page.totalItems).toBe(1);
    expect(data[0].rate).toBe('51.20000000');
    const audit = await query<{ before_json: unknown }>(
      { user: a.id, tenant },
      `SELECT before_json FROM audit_logs WHERE action = 'exchange_rate.set' AND before_json IS NOT NULL`,
    );
    expect(audit).toEqual([{ before_json: { rate: '51.12345678', source: 'MANUAL' } }]);
  });

  it.each([
    { ...usd, rate: '0' },
    { ...usd, rate: 51.1 },
    { ...usd, currency: 'TRY' },
    { ...usd, currency: 'JPY' },
    { ...usd, rateDate: '2999-01-01' },
    { ...usd, rateDate: '2026-02-30' },
  ])('geçersiz kur reddedilir: %o', async (body) => {
    expect((await save(body)).body.code).toBe('VALIDATION_FAILED');
  });

  it('TCMB aktarımı elle girilen kurun üzerine yazmaz', async () => {
    stub();
    await save(usd).then(expectStatus(200));
    const result = await a.browser
      .post(at(first, '/exchange-rates/tcmb-import'), { date: '2026-12-23' })
      .then(expectStatus(200));
    expect(result.body).toEqual({
      rateDate: '2026-12-22',
      imported: ['EUR', 'GBP'],
      keptManual: ['USD'],
    });
    const { data } = await list();
    expect(
      data.map((row: Record<string, string>) => [row.baseCurrency, row.rate, row.source]),
    ).toEqual([
      ['EUR', '60.10000000', 'TCMB'],
      ['GBP', '68.90550000', 'TCMB'],
      ['USD', '51.12345678', 'MANUAL'],
    ]);
  });

  it('ana para birimi TRY değilse TCMB aktarılmaz ve dış istek yapılmaz', async () => {
    const fetchBulletin = stub();
    fetchBulletin.mockClear();
    const company = await a.browser
      .post('/companies', {
        legalName: 'Euro',
        taxOffice: null,
        taxNumber: null,
        baseCurrency: 'EUR',
      })
      .then(expectStatus(201));
    const response = await a.browser.post(
      `/companies/${company.body.id}/exchange-rates/tcmb-import`,
      { date: '2026-12-22' },
    );
    expect([response.status, response.body.code]).toEqual([422, 'TCMB_REQUIRES_TRY']);
    expect(fetchBulletin).not.toHaveBeenCalled();
  });
});
