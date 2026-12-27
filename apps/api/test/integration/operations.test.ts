import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  Cheque,
  Counterparty,
  Dashboard,
  Due,
  FinancialDocument,
  JournalEntry,
  Statement,
  TreasuryAccount,
} from '@on-muhasebe/shared';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addMember, type Browser, createApp, createOwner, expectStatus } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];
const issue = (response: Response) => [response.status, response.body.details?.[0]?.issue];

let app: NestExpressApplication;
let l: Ledger;
let card: Counterparty;
let bank: TreasuryAccount;

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  l = await createLedger(app);
  card = await l.card('Çınar Ltd');
  bank = await l.treasury('BANK');
});

const line = (unitPrice = '1000', extra: object = {}) => ({
  description: 'Danışmanlık',
  accountId: l.account('600'),
  quantity: '1',
  unitPrice,
  taxCode: 'KDV_GENEL',
  ...extra,
});
let number = 0;
const body = (extra: object = {}) => ({
  direction: 'OUTGOING',
  documentType: 'INVOICE',
  documentNo: `F-${(number += 1)}`,
  documentDate: '2026-03-10',
  counterpartyId: card.id,
  currency: 'TRY',
  pricesIncludeVat: false,
  lines: [line()],
  ...extra,
});
const send = (extra: object = {}, by: Browser = l.browser) =>
  by.post(l.at('/documents'), body(extra));
const create = async (extra: object = {}, by: Browser = l.browser) =>
  (await send(extra, by).then(expectStatus(201))).body as FinancialDocument;
const purchase = (extra: object = {}) =>
  create({
    direction: 'INCOMING',
    lines: [line('1000', { accountId: l.account('770') })],
    ...extra,
  });
const read = async (id: string) =>
  (await l.browser.get(l.at(`/documents/${id}`)).then(expectStatus(200))).body as FinancialDocument;
const pay = (extra: object = {}, by: Browser = l.browser) =>
  by.post(l.at('/payments'), {
    direction: 'COLLECTION',
    counterpartyId: card.id,
    treasuryAccountId: bank.id,
    amount: '1200',
    transactionDate: '2026-03-15',
    ...extra,
  });
const collect = async (documentId: string, amount: string) =>
  (await pay({ amount, allocations: [{ documentId, amount }] }).then(expectStatus(201)))
    .body as JournalEntry;
const sides = async (entryId: string) =>
  ((await l.browser.get(l.at(`/journal-entries/${entryId}`))).body as JournalEntry).lines.map(
    (row) => [row.accountCode, row.baseDebit, row.baseCredit],
  );
const dashboard = async (month = '2026-03', by: Browser = l.browser) =>
  (await by.get(l.at(`/dashboard?month=${month}`)).then(expectStatus(200))).body as Dashboard;
const statement = async (query = 'dateFrom=2026-01-01&dateTo=2026-12-31') =>
  (
    await l.browser
      .get(l.at(`/counterparties/${card.id}/statement?${query}`))
      .then(expectStatus(200))
  ).body as Statement;

describe('gelir ve gider belgesi', () => {
  it('satış faturası dengeli fiş üretir; cari, KDV ve özet birlikte güncellenir', async () => {
    const before = await dashboard();
    const document = await create();
    expect(document).toMatchObject({
      status: 'POSTED',
      netTotal: '1000.0000',
      vatTotal: '200.0000',
      payableTotal: '1200.0000',
      openAmount: '1200.0000',
      dueDate: '2026-03-10',
    });
    expect(await sides(document.journalEntryId)).toEqual([
      ['600', '0.0000', '1000.0000'],
      ['391', '0.0000', '200.0000'],
      ['120', '1200.0000', '0.0000'],
    ]);
    expect(await l.balance(card.id)).toBe('1200.0000');
    const after = await dashboard();
    expect(before.receivable).toBe('0.0000');
    expect(after.receivable).toBe('1200.0000');
    expect(after.performance?.months.at(-1)).toEqual({
      month: '2026-03',
      income: '1000.0000',
      expense: '0.0000',
    });
  });

  it('gider faturası 320 ve 191 kullanır; vade carinin süresinden gelir', async () => {
    const { type, name, taxNumber, email, phone, iban, riskLimit, tags, isActive, version } = card;
    const fields = {
      type,
      name,
      taxNumber,
      email,
      phone,
      iban,
      riskLimit,
      tags,
      isActive,
      version,
    };
    await l.browser
      .send('patch', l.at(`/counterparties/${card.id}`), { ...fields, paymentTermDays: 30 })
      .then(expectStatus(200));
    const document = await purchase({ documentDate: '2026-01-31' });
    expect(document.dueDate).toBe('2026-03-02');
    expect(await sides(document.journalEntryId)).toEqual([
      ['770', '1000.0000', '0.0000'],
      ['191', '200.0000', '0.0000'],
      ['320', '0.0000', '1200.0000'],
    ]);
    expect(await l.balance(card.id)).toBe('-1200.0000');
  });

  it('peşin belge kasayı da günceller ve açık kalmaz', async () => {
    const withCard = await create({ treasuryAccountId: bank.id });
    const without = await create({
      documentType: 'RECEIPT',
      documentNo: null,
      counterpartyId: null,
      treasuryAccountId: bank.id,
      pricesIncludeVat: true,
      lines: [line('120')],
    });
    expect([withCard.openAmount, without.openAmount]).toEqual(['0.0000', '0.0000']);
    expect(without.netTotal).toBe('100.0000');
    expect(await l.balance(card.id)).toBe('0.0000');
    const [account] = await l.treasuries();
    expect([account?.currentBalance, account?.ledgerBalance]).toEqual(['1320.0000', '1320.0000']);
    expect((await dashboard()).cash).toMatchObject({ total: '1320.0000', monthIn: '1320.0000' });
  });

  it('oran belge tarihinden seçilir; istisna gerekçesiz kabul edilmez', async () => {
    expect((await create({ documentDate: '2023-07-09' })).vatTotal).toBe('180.0000');
    expect((await create({ documentDate: '2023-07-10' })).vatTotal).toBe('200.0000');
    const exempt = await create({
      lines: [line('50', { taxCode: null, vatExemptionReason: 'İhracat' })],
    });
    expect(exempt.lines[0]).toMatchObject({ vatRate: null, vatExemptionReason: 'İhracat' });
    expect(code(await send({ lines: [line('50', { taxCode: null })] }))[0]).toBe(400);
    expect(issue(await send({ lines: [line('50', { taxCode: 'YOK' })] }))).toEqual([
      400,
      'NOT_FOUND',
    ]);
  });

  it('dövizli belge, belge günü kuruyla ve kuruş farkı kapatılarak yazılır', async () => {
    await l.rate('USD', '33.3333', '2026-03-10');
    const document = await create({
      currency: 'USD',
      lines: [line('0.33'), line('0.33'), line('0.37')],
    });
    expect(document.exchangeRate).toBe('33.33330000');
    const rows = await sides(document.journalEntryId);
    const total = (index: 1 | 2) =>
      rows.reduce((sum, row) => sum + BigInt((row[index] as string).replace('.', '')), 0n);
    expect(total(1)).toBe(total(2));
    expect(code(await send({ currency: 'EUR' }))).toEqual([422, 'EXCHANGE_RATE_MISSING']);
  });

  it('aynı fatura iki kez girilemez; ters kayıttan sonra girilebilir', async () => {
    const document = await create({ documentNo: 'abc1' });
    const again = await send({ documentNo: 'ABC1' });
    expect(code(again)).toEqual([409, 'DOCUMENT_ALREADY_EXISTS']);
    await create({ documentNo: 'ABC1', counterpartyId: (await l.card('Başka')).id });
    await l.reverse(document.journalEntryId).then(expectStatus(201));
    expect(await read(document.id)).toMatchObject({ status: 'REVERSED', openAmount: '0.0000' });
    await create({ documentNo: 'ABC1' });
  });

  it('eşzamanlı aynı numaralı iki faturadan biri kaydedilir', async () => {
    const results = await Promise.all([send({ documentNo: 'X' }), send({ documentNo: 'X' })]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
  });

  it('yanlış hesap, kapalı dönem ve eksik alan hiçbir kayıt bırakmaz', async () => {
    expect(issue(await send({ lines: [line('1', { accountId: l.account('770') })] }))).toEqual([
      400,
      'NOT_ALLOWED',
    ]);
    await l.period('soft-close', 3).then(expectStatus(200));
    expect(code(await send())).toEqual([422, 'PERIOD_OVERRIDE_REQUIRED']);
    const counts = await l.sql<{ total: string }>(
      `SELECT (SELECT count(*) FROM financial_documents) + (SELECT count(*) FROM financial_document_lines)
         + (SELECT count(*) FROM journal_entries) AS total`,
    );
    expect(counts[0]?.total).toBe('0');
  });

  it('aynı istek kimliği tek belge oluşturur', async () => {
    const key = { 'Idempotency-Key': '3d4b7f5e-1c1a-4b0e-9f57-6f0f3c7c0a11' };
    const payload = body();
    const first = await l.browser.post(l.at('/documents'), payload, key).then(expectStatus(201));
    const second = await l.browser.post(l.at('/documents'), payload, key).then(expectStatus(201));
    expect(second.body.id).toBe(first.body.id);
    const list = await l.browser.get(l.at('/documents'));
    expect(list.body.data).toHaveLength(1);
  });

  it('liste süzülür ve imleçle eksiksiz gezilir', async () => {
    for (const day of ['01', '02', '03']) await create({ documentDate: `2026-03-${day}` });
    await purchase();
    const path = (cursor = '') => l.at(`/documents?direction=OUTGOING&limit=2${cursor}`);
    const first = (await l.browser.get(path())).body;
    const second = (await l.browser.get(path(`&cursor=${first.page.nextCursor}`))).body;
    const dates = [...first.data, ...second.data].map((row) => row.documentDate);
    expect(dates).toEqual(['2026-03-03', '2026-03-02', '2026-03-01']);
    expect(second.page.hasMore).toBe(false);
    const other = await l.browser.get(l.at(`/documents?limit=2&cursor=${first.page.nextCursor}`));
    expect(other.status).toBe(400);
  });
});

describe('tahsilat, ödeme ve eşleştirme', () => {
  it('kısmi tahsilat kalanı düşürür; fazlası avans kalır ve sonra eşleştirilir', async () => {
    const first = await create();
    await collect(first.id, '500');
    expect((await read(first.id)).openAmount).toBe('700.0000');
    const advance = (
      await pay({ amount: '1000', allocations: [{ documentId: first.id, amount: '700' }] }).then(
        expectStatus(201),
      )
    ).body as JournalEntry;
    expect((await read(first.id)).openAmount).toBe('0.0000');
    expect(await l.balance(card.id)).toBe('-300.0000');

    const second = await create();
    expect((await read(second.id)).matchable).toMatchObject([
      { journalEntryId: advance.id, available: '300.0000' },
    ]);
    const match = (amount: string) =>
      l.browser.post(l.at(`/documents/${second.id}/allocations`), {
        journalEntryId: advance.id,
        amount,
      });
    expect(code(await match('300.01'))).toEqual([422, 'ALLOCATION_EXCEEDS_ENTRY']);
    const matched = (await match('300').then(expectStatus(201))).body as FinancialDocument;
    expect(matched).toMatchObject({ openAmount: '900.0000', matchable: [] });
    const path = l.at(`/documents/${second.id}/allocations/${matched.allocations[0]?.id}`);
    const removed = (await l.browser.send('delete', path).then(expectStatus(200))).body;
    expect(removed.openAmount).toBe('1200.0000');
  });

  it('tedarikçi ödemesi 320 hesabını kapatır', async () => {
    await l.posted([
      l.line('DEBIT', bank.accountId, '5000'),
      l.line('CREDIT', l.account('500'), '5000'),
    ]);
    const document = await purchase();
    const allocations = [{ documentId: document.id, amount: '1200' }];
    const entry = (await pay({ direction: 'PAYMENT', allocations }).then(expectStatus(201))).body;
    expect(await sides(entry.id)).toEqual([
      ['102.01', '0.0000', '1200.0000'],
      ['320', '1200.0000', '0.0000'],
    ]);
    expect(await l.balance(card.id)).toBe('0.0000');
    expect(issue(await pay({ allocations }))).toEqual([400, 'MISMATCH']);
  });

  it('eşzamanlı iki tahsilat faturayı fazladan kapatamaz', async () => {
    const document = await create();
    const allocations = [{ documentId: document.id, amount: '1200' }];
    const results = await Promise.all([pay({ allocations }), pay({ allocations })]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 422]);
    expect(await l.balance(card.id)).toBe('0.0000');
  });

  it('tahsilatın ters kaydı faturayı yeniden açar; eşleşmiş faturanın ters kaydı alınamaz', async () => {
    const document = await create();
    const payment = await collect(document.id, '1200');
    expect(code(await l.reverse(document.journalEntryId))).toEqual([409, 'DOCUMENT_HAS_PAYMENTS']);
    await l.reverse(payment.id).then(expectStatus(201));
    expect(await read(document.id)).toMatchObject({
      openAmount: '1200.0000',
      allocations: [{ active: false }],
    });
    await l.reverse(document.journalEntryId).then(expectStatus(201));
    expect(await l.balance(card.id)).toBe('0.0000');
  });

  it('dövizli tahsilat, faturayı kendi kuruyla kapatır ve kur farkını ayırır', async () => {
    await l.rate('USD', '30', '2026-03-10');
    await l.rate('USD', '32', '2026-03-15');
    const usd = await l.treasury('BANK', 'USD');
    const document = await create({ currency: 'USD', lines: [line('100')] });
    const entry = (
      await pay({
        treasuryAccountId: usd.id,
        amount: '120',
        allocations: [{ documentId: document.id, amount: '120' }],
      }).then(expectStatus(201))
    ).body;
    expect(await sides(entry.id)).toEqual([
      ['102.02', '3840.0000', '0.0000'],
      ['120', '0.0000', '3600.0000'],
      ['646', '0.0000', '240.0000'],
    ]);
    expect(await l.balance(card.id)).toBe('0.0000');
  });

  it('çek faturayı kapatır, karşılıksız çıkınca fatura yeniden açılır', async () => {
    const document = await create();
    const cheque = (
      await l.browser
        .post(l.at('/cheques'), {
          type: 'CHEQUE',
          direction: 'INCOMING',
          serialNo: 'C1',
          bankName: null,
          counterpartyId: card.id,
          issueDate: '2026-03-12',
          dueDate: '2026-03-30',
          amount: '1200',
          currency: 'TRY',
        })
        .then(expectStatus(201))
    ).body as Cheque;
    const [option] = (await read(document.id)).matchable;
    await l.browser
      .post(l.at(`/documents/${document.id}/allocations`), {
        journalEntryId: option?.journalEntryId,
        amount: '1200',
      })
      .then(expectStatus(201));
    const move = {
      status: 'BOUNCED',
      transactionDate: '2026-03-30',
      treasuryAccountId: null,
      endorsedToCounterpartyId: null,
      version: cheque.version,
    };
    await l.browser.post(l.at(`/cheques/${cheque.id}/status`), move).then(expectStatus(200));
    expect((await read(document.id)).openAmount).toBe('1200.0000');
    // Fatura bu arada nakit kapandı; karşılıksız işlemi geri alınırsa fazla eşleşme oluşurdu.
    await collect(document.id, '1200');
    const [bounce] = await l.sql<{ id: string }>(
      `SELECT journal_entry_id AS id FROM cheque_movements WHERE to_status = 'BOUNCED'`,
    );
    const reversal = await l.reverse(bounce?.id ?? '', { transactionDate: '2026-03-31' });
    expect(code(reversal)).toEqual([422, 'ALLOCATION_EXCEEDS_DOCUMENT']);
  });
});

describe('yetki ve şirket ayrımı', () => {
  it('finans personelinin kaydı taslak kalır, özeti sınırlıdır ve dışa aktaramaz', async () => {
    const { browser: staff } = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const document = await create({}, staff);
    expect(document.status).toBe('DRAFT');
    expect(await l.balance(card.id)).toBe('0.0000');
    expect(await dashboard('2026-03', staff)).toMatchObject({ performance: null, draftCount: 1 });
    const file = l.at(
      `/counterparties/${card.id}/statement/export?dateFrom=2026-01-01&dateTo=2026-12-31&format=pdf`,
    );
    expect((await staff.get(file)).status).toBe(403);

    // Onaylı faturaya taslak tahsilat tutarı ayırır; taslak silinince geri gelir.
    const posted = await create();
    const allocations = [{ documentId: posted.id, amount: '1200' }];
    const payment = (await pay({ allocations }, staff).then(expectStatus(201))).body;
    expect(payment.status).toBe('DRAFT');
    expect(code(await pay({ allocations }))).toEqual([422, 'ALLOCATION_EXCEEDS_DOCUMENT']);
    const remove = (id: string) => staff.send('delete', l.at(`/journal-entries/${id}`));
    await remove(payment.id).then(expectStatus(204));
    expect((await read(posted.id)).openAmount).toBe('1200.0000');
    await remove(document.journalEntryId).then(expectStatus(204));
    expect((await l.browser.get(l.at(`/documents/${document.id}`))).status).toBe(404);
  });

  it('salt okunur denetçi yazamaz ama raporu dışa aktarır', async () => {
    const { browser: auditor } = await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR');
    expect((await send({}, auditor)).status).toBe(403);
    expect((await pay({}, auditor)).status).toBe(403);
    expect((await dashboard('2026-03', auditor)).performance).not.toBeNull();
  });

  it('başka tenant hiçbir uçtan veri göremez ve kendi kaydına bağlayamaz', async () => {
    const document = await create();
    const stranger = await createOwner(app);
    for (const path of [
      '/documents',
      `/documents/${document.id}`,
      '/dashboard',
      '/due',
      `/counterparties/${card.id}/statement?dateFrom=2026-01-01&dateTo=2026-12-31`,
    ]) {
      expect((await stranger.browser.get(l.at(path))).status).toBe(404);
    }
    const other = await createLedger(app);
    const foreign = await other.browser.post(other.at('/documents'), {
      ...body(),
      lines: [line('1', { accountId: other.account('600') })],
    });
    expect(issue(foreign)).toEqual([400, 'NOT_FOUND']);
    const tables = ['financial_documents', 'financial_document_lines', 'document_states'];
    for (const table of tables) {
      expect(await other.sql(`SELECT 1 FROM ${table}`)).toEqual([]);
      expect(await l.sql(`SELECT 1 FROM ${table}`)).toHaveLength(1);
    }
  });

  it('onaylı belge ve satırı uygulama rolüyle değiştirilemez', async () => {
    const { id } = await create();
    await expect(
      l.sql('DELETE FROM financial_document_lines WHERE document_id = $1', [id]),
    ).rejects.toThrow();
    await expect(l.sql('DELETE FROM financial_documents WHERE id = $1', [id])).rejects.toThrow();
    await expect(l.sql('UPDATE financial_documents SET net_total = 1')).rejects.toThrow(
      /permission/,
    );
    await expect(l.sql('UPDATE payment_allocations SET amount = 1')).rejects.toThrow(/permission/);
  });
});

describe('ekstre, vade ve özet', () => {
  it('ekstre devreden ve yürüyen bakiyeyi verir; sayfalar arasında bakiye kopmaz', async () => {
    await create({ documentDate: '2026-02-10' });
    const march = await create({ documentNo: 'MART' });
    await collect(march.id, '200');
    await l.draft([
      l.line('DEBIT', l.account('120'), '999', { counterpartyId: card.id }),
      l.line('CREDIT', l.account('600'), '999'),
    ]);
    const range = 'dateFrom=2026-03-01&dateTo=2026-03-31';
    const full = await statement(range);
    expect(full).toMatchObject({
      openingBalance: '1200.0000',
      totalDebit: '1200.0000',
      totalCredit: '200.0000',
      closingBalance: '2200.0000',
    });
    expect(full.data.map(({ balance }) => balance)).toEqual(['2400.0000', '2200.0000']);
    expect(full.data[0]?.documentNo).toBe('MART');
    expect(full.closingBalance).toBe(await l.balance(card.id));
    const first = await statement(`${range}&limit=1`);
    const second = await statement(`${range}&limit=1&cursor=${first.page.nextCursor}`);
    expect(second.data[0]).toEqual(full.data[1]);
    expect(await statement('dateFrom=2026-05-01&dateTo=2026-05-31')).toMatchObject({
      openingBalance: '2200.0000',
      closingBalance: '2200.0000',
      data: [],
    });
  });

  it('PDF ve Excel çıktısı açılır, denetim kaydı bırakır, formül çalıştırmaz', async () => {
    await create({ lines: [line('100', { description: '=HYPERLINK("x")' })] });
    const get = (format: string) =>
      l.browser
        .get(
          l.at(
            `/counterparties/${card.id}/statement/export?dateFrom=2026-01-01&dateTo=2026-12-31&format=${format}`,
          ),
        )
        .then(expectStatus(200));
    const pdf = await get('pdf');
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.headers['content-disposition']).not.toContain('Çınar');
    expect(pdf.headers['cache-control']).toBe('no-store');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const xlsx = await get('xlsx');
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    const [row] = await l.sql<{ total: string }>(
      `SELECT count(*) AS total FROM audit_logs WHERE action = 'report.exported'`,
    );
    expect(row?.total).toBe('2');
  });

  it('vade merkezi geciken, yaklaşan ve çekleri ayırır', async () => {
    const [{ today } = { today: '' }] = await l.sql<{ today: string }>(
      `SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date::text AS today`,
    );
    const day = (offset: number) => {
      const date = new Date(`${today}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    };
    const documentDate = day(-20);
    const late = await create({ documentDate, dueDate: day(-1) });
    await create({ documentDate, dueDate: day(0) });
    await purchase({ documentDate, dueDate: day(7) });
    await purchase({ documentDate, dueDate: day(8) });
    const settled = await create({ documentDate, dueDate: day(-5) });
    await pay({
      transactionDate: today,
      allocations: [{ documentId: settled.id, amount: '1200' }],
    }).then(expectStatus(201));
    await l.browser
      .post(l.at('/cheques'), {
        type: 'PROMISSORY_NOTE',
        direction: 'INCOMING',
        serialNo: 'S1',
        bankName: null,
        counterpartyId: card.id,
        issueDate: documentDate,
        dueDate: day(30),
        amount: '50',
        currency: 'TRY',
      })
      .then(expectStatus(201));
    const due = (await l.browser.get(l.at('/due')).then(expectStatus(200))).body as Due;
    expect(due.today).toBe(today);
    expect(due.totals.map(({ bucket, count, total }) => [bucket, count, total])).toEqual([
      ['OVERDUE_RECEIVABLE', 1, '1200.0000'],
      ['OVERDUE_PAYABLE', 0, '0.0000'],
      ['SOON_RECEIVABLE', 1, '1200.0000'],
      ['SOON_PAYABLE', 1, '1200.0000'],
      ['CHEQUE_INCOMING', 1, '50.0000'],
      ['CHEQUE_OUTGOING', 0, '0.0000'],
    ]);
    expect(due.items[0]).toMatchObject({ id: late.id, daysLate: 1 });
  });

  it('özet her onay ve ters kayıttan sonra yenilenir; virman nakit akışı sayılmaz', async () => {
    const document = await create();
    const payment = await collect(document.id, '1200');
    const cash = await l.treasury('CASH');
    await l.browser
      .post(l.at('/treasury-transfers'), {
        fromId: bank.id,
        toId: cash.id,
        amount: '300',
        transactionDate: '2026-03-16',
      })
      .then(expectStatus(201));
    const expected = { total: '1200.0000', monthIn: '1200.0000', monthOut: '0.0000' };
    expect((await dashboard()).cash).toMatchObject(expected);
    // İkinci okuma önbellekten gelir ve aynıdır.
    expect((await dashboard()).cash).toMatchObject(expected);
    await l.reverse(payment.id).then(expectStatus(201));
    expect((await dashboard()).cash).toMatchObject({ total: '0.0000', monthOut: '1200.0000' });
  });

  it('kategori dağılımı ve önceki aya göre değişim', async () => {
    await purchase({ documentDate: '2026-02-10' });
    await purchase({ lines: [line('1500', { accountId: l.account('770') })] });
    await purchase({ lines: [line('10', { accountId: l.account('760') })] });
    const { performance } = await dashboard();
    expect(performance?.categories.map((row) => [row.code, row.amount, row.change])).toEqual([
      ['770', '1500.0000', '50.0'],
      ['760', '10.0000', null],
    ]);
    expect(performance?.months).toHaveLength(6);
  });
});
