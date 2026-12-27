import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Cheque, JournalEntry, TreasuryAccount } from '@on-muhasebe/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addMember, type Browser, createApp, createOwner, expectStatus } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];
const sides = (entry: JournalEntry) =>
  entry.lines.map((line) => [line.accountCode, line.baseDebit, line.baseCredit]);

let app: NestExpressApplication;
let l: Ledger;

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  l = await createLedger(app);
});

/** Kabul kriteri: her kasa/bankanın özeti, defterden bağımsız SQL toplamıyla bire bir aynı. */
async function expectReconciled() {
  const rows = await l.sql<{ stored: string; ledger: string }>(
    `SELECT t.current_balance::text AS stored,
            coalesce((SELECT sum(j.debit - j.credit) FROM journal_lines j
              JOIN journal_entries e ON e.id = j.journal_entry_id AND e.status = 'POSTED'
              WHERE j.account_id = t.account_id), 0)::numeric(19,4)::text AS ledger
     FROM treasury_accounts t`,
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const { stored, ledger } of rows) expect(stored).toBe(ledger);
  for (const row of await l.treasuries()) expect(row.currentBalance).toBe(row.ledgerBalance);
}

const fund = (account: TreasuryAccount, amount: string) =>
  l.posted([
    l.line('DEBIT', account.accountId, amount, { currency: account.currency }),
    l.line('CREDIT', l.account('500'), amount, { currency: account.currency }),
  ]);
const transfer = (body: object, by: Browser = l.browser) =>
  by.post(l.at('/treasury-transfers'), { transactionDate: '2026-03-10', ...body });
const balances = async () => (await l.treasuries()).map((row) => [row.name, row.currentBalance]);

describe('kasa, banka ve POS', () => {
  it('her kayıt kendi alt hesabını açar', async () => {
    const created = [
      await l.treasury('CASH'),
      await l.treasury('BANK', 'TRY'),
      await l.treasury('BANK', 'USD'),
      await l.treasury('POS'),
    ];
    expect(created.map(({ accountCode }) => accountCode)).toEqual([
      '100.01',
      '102.01',
      '102.02',
      '108.01',
    ]);
    const accounts = (await l.browser.get(l.at('/accounts'))).body.data;
    expect(accounts.find((row: { code: string }) => row.code === '102.02')).toMatchObject({
      name: 'BANK USD',
      type: 'ASSET',
      parentId: l.account('102'),
    });
  });

  it('eşzamanlı açılan iki hesap aynı kodu almaz', async () => {
    const created = await Promise.all([l.treasury('BANK'), l.treasury('BANK')]);
    expect(created.map(({ accountCode }) => accountCode).sort()).toEqual(['102.01', '102.02']);
  });

  it('ad değişince hesap planı da değişir; bakiyeli hesap kapatılamaz, kapalı hesap kullanılamaz', async () => {
    const cash = await l.treasury('CASH');
    const path = l.at(`/treasury-accounts/${cash.id}`);
    const change = { name: 'Merkez kasa', bankName: null, iban: null, isActive: true, version: 1 };
    await l.browser.send('patch', path, change).then(expectStatus(200));
    expect(code(await l.browser.send('patch', path, change))).toEqual([409, 'VERSION_CONFLICT']);
    const accounts = (await l.browser.get(l.at('/accounts'))).body.data;
    expect(accounts.find((row: { code: string }) => row.code === '100.01').name).toBe(
      'Merkez kasa',
    );
    const entry = await fund(cash, '10');
    const close = { ...change, isActive: false, version: 2 };
    expect(code(await l.browser.send('patch', path, close))).toEqual([409, 'TREASURY_HAS_BALANCE']);
    await l.reverse(entry.id).then(expectStatus(201));
    await l.browser.send('patch', path, close).then(expectStatus(200));
    const lines = [l.line('DEBIT', cash.accountId, '1'), l.line('CREDIT', l.account('500'), '1')];
    const response = await l.browser.post(l.at('/journal-entries'), l.entryBody(lines));
    expect(code(response)).toEqual([422, 'ACCOUNT_NOT_POSTABLE']);
  });

  it('dövizli hesaba başka para birimiyle kayıt yapılamaz', async () => {
    const bank = await l.treasury('BANK', 'USD');
    const response = await l.browser.post(
      l.at('/journal-entries'),
      l.entryBody([
        l.line('DEBIT', bank.accountId, '100'),
        l.line('CREDIT', l.account('500'), '100'),
      ]),
    );
    expect(code(response)).toEqual([422, 'TREASURY_CURRENCY_MISMATCH']);
  });

  it('bakiye SQL ile doğrudan yazılamaz', async () => {
    await l.treasury('CASH');
    await expect(l.sql('UPDATE treasury_accounts SET current_balance = 500')).rejects.toThrow(
      'fiş onayıyla',
    );
    await expect(
      l.sql(
        `INSERT INTO treasury_accounts (tenant_id, company_id, type, account_id, name, currency, current_balance)
         VALUES ($1, $2, 'CASH', $3, 'x', 'TRY', 500)`,
        [l.tenant, l.company.id, l.account('770')],
      ),
    ).rejects.toThrow('fiş onayıyla');
  });
});

describe('virman', () => {
  it('karşılıklı yevmiye üretir; ters kaydı iki bakiyeyi de geri alır', async () => {
    const cash = await l.treasury('CASH');
    const bank = await l.treasury('BANK');
    await fund(cash, '1000');
    const entry = (
      await transfer({ fromId: cash.id, toId: bank.id, amount: '250.75' }).then(expectStatus(201))
    ).body as JournalEntry;
    expect(entry).toMatchObject({ status: 'POSTED', sourceType: 'TRANSFER' });
    expect(sides(entry)).toEqual([
      ['102.01', '250.7500', '0.0000'],
      ['100.01', '0.0000', '250.7500'],
    ]);
    expect(await balances()).toEqual([
      ['CASH TRY', '749.2500'],
      ['BANK TRY', '250.7500'],
    ]);
    await expectReconciled();
    await l.reverse(entry.id).then(expectStatus(201));
    expect(await balances()).toEqual([
      ['CASH TRY', '1000.0000'],
      ['BANK TRY', '0.0000'],
    ]);
    await expectReconciled();
  });

  it.each([
    ['4100', '646', '0.0000', '100.0000'],
    ['3900', '656', '100.0000', '0.0000'],
  ])(
    'döviz bozdurma: 100 USD → %s TRY farkı %s hesabına yazılır',
    async (to, fx, debit, credit) => {
      await l.rate('USD', '40', '2026-03-10');
      const usd = await l.treasury('BANK', 'USD');
      const lira = await l.treasury('BANK', 'TRY');
      await fund(usd, '100');
      const body = { fromId: usd.id, toId: lira.id, amount: '100' };
      expect(code(await transfer(body))).toEqual([400, 'VALIDATION_FAILED']);
      const entry = (await transfer({ ...body, toAmount: to }).then(expectStatus(201)))
        .body as JournalEntry;
      expect(sides(entry)).toContainEqual([fx, debit, credit]);
      expect(await balances()).toEqual([
        ['BANK USD', '0.0000'],
        ['BANK TRY', `${to}.0000`],
      ]);
      await expectReconciled();
    },
  );

  it('finans personelinin virmanı onaya kadar taslaktır, bakiye değişmez', async () => {
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const cash = await l.treasury('CASH');
    const bank = await l.treasury('BANK');
    const entry = (
      await transfer({ fromId: cash.id, toId: bank.id, amount: '5' }, staff.browser).then(
        expectStatus(201),
      )
    ).body as JournalEntry;
    expect(entry.status).toBe('DRAFT');
    expect((await balances())[0]).toEqual(['CASH TRY', '0.0000']);
    const patch = { ...l.entryBody([]), lines: entry.lines, version: 1 };
    await l.browser
      .send('patch', l.at(`/journal-entries/${entry.id}`), patch)
      .then(expectStatus(400));
    await l.approve(entry).then(expectStatus(200));
    expect((await balances())[0]).toEqual(['CASH TRY', '-5.0000']);
    await expectReconciled();
  });

  it('aynı hesaba ve kapalı döneme virman yapılamaz', async () => {
    const cash = await l.treasury('CASH');
    const bank = await l.treasury('BANK');
    const same = await transfer({ fromId: cash.id, toId: cash.id, amount: '5' });
    expect(code(same)).toEqual([400, 'VALIDATION_FAILED']);
    await l.period('lock', 3).then(expectStatus(200));
    const closed = await transfer({ fromId: cash.id, toId: bank.id, amount: '5' });
    expect(code(closed)).toEqual([422, 'PERIOD_CLOSED']);
    // Onaylanamayan virmandan taslak da kalmaz.
    expect(await l.sql('SELECT 1 FROM journal_entries')).toEqual([]);
  });

  it('eşzamanlı virmanlarda bakiye kaybolmaz', async () => {
    const cash = await l.treasury('CASH');
    const bank = await l.treasury('BANK');
    await fund(cash, '100');
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        transfer(
          index % 2 === 0
            ? { fromId: cash.id, toId: bank.id, amount: '10.10' }
            : { fromId: bank.id, toId: cash.id, amount: '3.05' },
        ),
      ),
    );
    expect(responses.map(({ status }) => status)).toEqual(Array(8).fill(201));
    expect(await balances()).toEqual([
      ['CASH TRY', '71.8000'],
      ['BANK TRY', '28.2000'],
    ]);
    await expectReconciled();
  });
});

describe('çek ve senet', () => {
  const cheque = (counterpartyId: string, extra: object = {}) => ({
    type: 'CHEQUE',
    direction: 'INCOMING',
    serialNo: 'A-1',
    bankName: 'Deneme Bankası',
    counterpartyId,
    issueDate: '2026-03-01',
    dueDate: '2026-06-01',
    amount: '1000',
    currency: 'TRY',
    ...extra,
  });
  const register = async (body: object, by: Browser = l.browser) =>
    (await by.post(l.at('/cheques'), body).then(expectStatus(201))).body as Cheque;
  const change = (item: Cheque, status: string, extra: object = {}, by: Browser = l.browser) =>
    by.post(l.at(`/cheques/${item.id}/status`), {
      status,
      transactionDate: '2026-03-15',
      version: item.version,
      ...extra,
    });
  const lastEntry = async (): Promise<JournalEntry> => {
    const [row] = await l.sql<{ id: string }>(
      `SELECT journal_entry_id AS id FROM cheque_movements ORDER BY seq DESC LIMIT 1`,
    );
    return (await l.browser.get(l.at(`/journal-entries/${row?.id}`))).body;
  };

  it('alınan çek: portföy → tahsil; cari ve banka doğru, tahsil geri alınabilir', async () => {
    const customer = await l.card('Müşteri');
    const bank = await l.treasury('BANK');
    const item = await register(cheque(customer.id));
    expect(item).toMatchObject({ status: 'PORTFOLIO', counterpartyName: 'Müşteri' });
    expect(await l.balance(customer.id)).toBe('-1000.0000');
    expect(await l.ledgerTotal('101')).toBe('1000.0000');
    const collected = await change(item, 'COLLECTED', { treasuryAccountId: bank.id }).then(
      expectStatus(200),
    );
    expect(collected.body.status).toBe('COLLECTED');
    expect(await l.ledgerTotal('101')).toBe('0.0000');
    expect((await balances())[0]).toEqual(['BANK TRY', '1000.0000']);
    expect(code(await change(collected.body, 'BOUNCED'))).toEqual([
      409,
      'CHEQUE_TRANSITION_INVALID',
    ]);
    const entry = await lastEntry();
    await l.reverse(entry.id).then(expectStatus(201));
    const list = (await l.browser.get(l.at('/cheques'))).body.data;
    expect(list[0].status).toBe('PORTFOLIO');
    expect((await balances())[0]).toEqual(['BANK TRY', '0.0000']);
    await change(list[0], 'COLLECTED', { treasuryAccountId: bank.id }).then(expectStatus(200));
    await expectReconciled();
  });

  it('ciro sonrası karşılıksız: borç müşteriye, alacak tedarikçiye geri döner', async () => {
    const customer = await l.card('Müşteri');
    const vendor = await l.card('Tedarikçi');
    const item = await register(cheque(customer.id));
    expect(code(await change(item, 'ENDORSED'))).toEqual([400, 'VALIDATION_FAILED']);
    const same = await change(item, 'ENDORSED', { endorsedToCounterpartyId: customer.id });
    expect(code(same)).toEqual([400, 'VALIDATION_FAILED']);
    const endorsed = await change(item, 'ENDORSED', { endorsedToCounterpartyId: vendor.id }).then(
      expectStatus(200),
    );
    expect(endorsed.body).toMatchObject({
      status: 'ENDORSED',
      endorsedToCounterpartyName: 'Tedarikçi',
    });
    expect(await l.balance(vendor.id)).toBe('1000.0000');
    const registration = (await l.sql<{ id: string }>(
      'SELECT journal_entry_id AS id FROM cheque_movements WHERE seq = 1',
    )) as [{ id: string }];
    expect(code(await l.reverse(registration[0].id))).toEqual([409, 'CHEQUE_HAS_LATER_MOVEMENT']);
    await change(endorsed.body, 'BOUNCED').then(expectStatus(200));
    expect(await l.balance(customer.id)).toBe('0.0000');
    expect(await l.balance(vendor.id)).toBe('0.0000');
    expect(await l.ledgerTotal('101')).toBe('0.0000');
  });

  it.each([
    ['CHEQUE', 'INCOMING', 'RETURNED', '101'],
    ['PROMISSORY_NOTE', 'INCOMING', 'BOUNCED', '121'],
    ['CHEQUE', 'OUTGOING', 'RETURNED', '103'],
    ['PROMISSORY_NOTE', 'OUTGOING', 'BOUNCED', '321'],
  ])('%s %s → %s: cari ve %s hesabı sıfırlanır', async (type, direction, status, account) => {
    const card = await l.card('Cari');
    const item = await register(cheque(card.id, { type, direction }));
    const sign = direction === 'INCOMING' ? '' : '-';
    expect(await l.ledgerTotal(account)).toBe(`${sign}1000.0000`);
    await change(item, status).then(expectStatus(200));
    expect(await l.ledgerTotal(account)).toBe('0.0000');
    expect(await l.balance(card.id)).toBe('0.0000');
  });

  it('dövizli verilen çek ödenince kur farkı zarara yazılır, 103 tam kapanır', async () => {
    await l.rate('USD', '40', '2026-03-01');
    await l.rate('USD', '42.5', '2026-03-15');
    const vendor = await l.card('Tedarikçi');
    const usd = await l.treasury('BANK', 'USD');
    const lira = await l.treasury('BANK', 'TRY');
    const item = await register(
      cheque(vendor.id, { direction: 'OUTGOING', currency: 'USD', amount: '100' }),
    );
    expect(code(await change(item, 'PAID', { treasuryAccountId: lira.id }))).toEqual([
      400,
      'VALIDATION_FAILED',
    ]);
    await change(item, 'PAID', { treasuryAccountId: usd.id }).then(expectStatus(200));
    expect(await l.ledgerTotal('103')).toBe('0.0000');
    expect(await l.ledgerTotal('656')).toBe('250.0000');
    await expectReconciled();
  });

  it('finans personelinin işlemi onay bekler; onayla uygulanır, silinince kalkar', async () => {
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const customer = await l.card('Müşteri');
    const item = await register(cheque(customer.id), staff.browser);
    expect(item).toMatchObject({ status: 'PORTFOLIO', pendingStatus: 'PORTFOLIO' });
    expect(await l.balance(customer.id)).toBe('0.0000');
    expect(code(await change(item, 'RETURNED'))).toEqual([409, 'CHEQUE_PENDING_APPROVAL']);
    await l.approve(await lastEntry()).then(expectStatus(200));
    const pending = await change(item, 'RETURNED', {}, staff.browser).then(expectStatus(200));
    expect(pending.body).toMatchObject({ status: 'PORTFOLIO', pendingStatus: 'RETURNED' });
    await l.browser
      .send('delete', l.at(`/journal-entries/${(await lastEntry()).id}`))
      .then(expectStatus(204));
    await change(item, 'RETURNED', {}, staff.browser).then(expectStatus(200));
    await l.approve(await lastEntry()).then(expectStatus(200));
    expect((await l.browser.get(l.at('/cheques'))).body.data[0]).toMatchObject({
      status: 'RETURNED',
      pendingStatus: null,
    });
    const second = await register(cheque(customer.id, { serialNo: 'A-2' }), staff.browser);
    const [draft] = await l.sql<{ id: string }>(
      'SELECT journal_entry_id AS id FROM cheque_movements WHERE cheque_id = $1',
      [second.id],
    );
    await l.browser.send('delete', l.at(`/journal-entries/${draft?.id}`)).then(expectStatus(204));
    expect((await l.browser.get(l.at('/cheques'))).body.page.totalItems).toBe(1);
  });

  it('vadeye göre sıralanır ve süzülür', async () => {
    const card = await l.card('Cari');
    await register(cheque(card.id, { serialNo: 'geç', dueDate: '2026-09-01' }));
    await register(cheque(card.id, { serialNo: 'erken', dueDate: '2026-04-01' }));
    await register(cheque(card.id, { serialNo: 'verilen', direction: 'OUTGOING' }));
    const serials = async (filter: string) =>
      (await l.browser.get(l.at(`/cheques${filter}`)).then(expectStatus(200))).body.data.map(
        (row: Cheque) => row.serialNo,
      );
    expect(await serials('')).toEqual(['erken', 'verilen', 'geç']);
    expect(await serials('?dueTo=2026-04-01')).toEqual(['erken']);
    expect(await serials('?direction=OUTGOING&status=PORTFOLIO')).toEqual(['verilen']);
    const early = await l.browser.post(
      l.at('/cheques'),
      cheque(card.id, { dueDate: '2026-02-01' }),
    );
    expect(code(early)).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('aynı sürümle gelen iki eşzamanlı tahsilden biri uygulanır', async () => {
    const card = await l.card('Cari');
    const bank = await l.treasury('BANK');
    const item = await register(cheque(card.id));
    const collect = () => change(item, 'COLLECTED', { treasuryAccountId: bank.id });
    const responses = await Promise.all([collect(), collect()]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect((await balances())[0]).toEqual(['BANK TRY', '1000.0000']);
  });
});

describe('cari bakiye', () => {
  it('liste ve kart aynı bakiyeyi gösterir; hareketli kart silinemez', async () => {
    const customer = await l.card('Müşteri');
    const idle = await l.card('Boş');
    const cash = await l.treasury('CASH');
    const card = { counterpartyId: customer.id };
    await l.posted([
      l.line('DEBIT', l.account('120'), '120', card),
      l.line('CREDIT', l.account('600'), '100'),
      l.line('CREDIT', l.account('391'), '20'),
    ]);
    await l.posted([
      l.line('DEBIT', cash.accountId, '45.50'),
      l.line('CREDIT', l.account('120'), '45.50', card),
    ]);
    const list = await l.browser.post(l.at('/counterparties/search'), {}).then(expectStatus(200));
    expect(
      list.body.data.map((row: { name: string; balance: string }) => [row.name, row.balance]),
    ).toEqual([
      ['Boş', '0.0000'],
      ['Müşteri', '74.5000'],
    ]);
    expect(await l.balance(customer.id)).toBe('74.5000');
    const remove = (id: string) => l.browser.send('delete', l.at(`/counterparties/${id}`));
    expect(code(await remove(customer.id))).toEqual([409, 'COUNTERPARTY_IN_USE']);
    await remove(idle.id).then(expectStatus(204));
  });
});

describe('yetki ve izolasyon', () => {
  it('kasa tanımı ve işlemler matrise göre; başka tenant 404', async () => {
    const cash = await l.treasury('CASH');
    const bank = await l.treasury('BANK');
    const customer = await l.card('Müşteri');
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const auditor = await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR');
    const other = await createOwner(app);
    const definition = { type: 'CASH', currency: 'TRY', name: 'Kasa', bankName: null, iban: null };
    const update = { name: 'Kasa', bankName: null, iban: null, isActive: true, version: 1 };
    const move = { fromId: cash.id, toId: bank.id, amount: '1', transactionDate: '2026-03-10' };
    const item = {
      ...{ type: 'CHEQUE', direction: 'INCOMING', serialNo: '1', bankName: null },
      ...{ counterpartyId: customer.id, issueDate: '2026-03-01', dueDate: '2026-06-01' },
      ...{ amount: '10', currency: 'TRY' },
    };
    const existing = (await l.browser.post(l.at('/cheques'), item).then(expectStatus(201))).body;
    const status = { status: 'RETURNED', transactionDate: '2026-03-15', version: 1 };
    const routes = [
      ['get', '/treasury-accounts', undefined, 200, 200],
      ['post', '/treasury-accounts', definition, 403, 403],
      ['patch', `/treasury-accounts/${cash.id}`, update, 403, 403],
      ['post', '/treasury-transfers', move, 201, 403],
      ['get', '/cheques', undefined, 200, 200],
      ['post', '/cheques', item, 201, 403],
      ['post', `/cheques/${existing.id}/status`, status, 200, 403],
    ] as const;
    for (const [method, path, body, asStaff, asAuditor] of routes) {
      const results = [];
      for (const { browser } of [staff, auditor, other]) {
        results.push((await browser.send(method, l.at(path), body)).status);
      }
      expect([method, path, ...results]).toEqual([method, path, asStaff, asAuditor, 404]);
    }
  });
});
