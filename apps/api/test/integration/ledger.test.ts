import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { JournalEntry } from '@on-muhasebe/shared';
import { Client } from 'pg';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addMember, createApp, createCompany, createOwner, expectStatus, query } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const DENIED = /row-level security|permission denied/;
const code = (response: Response) => [response.status, response.body.code];

let app: NestExpressApplication;
let l: Ledger;
/** 770 borç, 500 alacak: cari ve kasa gerektirmeyen en yalın dengeli fiş. */
const simple = (amount = '100.00') => [
  l.line('DEBIT', l.account('770'), amount),
  l.line('CREDIT', l.account('500'), amount),
];

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  l = await createLedger(app);
});

describe('borç = alacak', () => {
  it('bir kuruş farklı fiş API ile yazılamaz, veritabanında iz kalmaz', async () => {
    const response = await l.browser.post(
      l.at('/journal-entries'),
      l.entryBody([
        l.line('DEBIT', l.account('770'), '100.00'),
        l.line('CREDIT', l.account('500'), '99.99'),
      ]),
    );
    expect(code(response)).toEqual([422, 'JOURNAL_UNBALANCED']);
    expect(response.body.details[0].meta).toEqual({ difference: '0.0100' });
    expect(await l.sql('SELECT 1 FROM journal_entries')).toEqual([]);
    expect(await l.sql('SELECT 1 FROM journal_lines')).toEqual([]);
  });

  it('dengesiz fiş doğrudan SQL ile taslak olarak bile yazılamaz', async () => {
    const insert = (credit: string) =>
      l
        .sql(
          `WITH e AS (
           INSERT INTO journal_entries
             (tenant_id, company_id, transaction_date, description, source_type, idempotency_key, created_by)
           VALUES ($1, $2, '2026-03-10', 'sql', 'MANUAL', gen_random_uuid(), $3) RETURNING id
         ) SELECT id FROM e`,
          [l.tenant, l.company.id, l.owner.id],
        )
        .then(async ([entry]) =>
          l.sql(
            `INSERT INTO journal_lines (tenant_id, company_id, journal_entry_id, line_no, account_id,
             debit, credit, currency, exchange_rate, rate_date, rate_source, base_debit, base_credit)
           VALUES ($1, $2, $3, 1, $4, 100, 0, 'TRY', 1, '2026-03-10', 'BASE', 100, 0),
                  ($1, $2, $3, 2, $5, 0, $6, 'TRY', 1, '2026-03-10', 'BASE', 0, $6)`,
            [
              ...[l.tenant, l.company.id, (entry as { id: string }).id],
              ...[l.account('770'), l.account('500'), credit],
            ],
          ),
        );
    await expect(insert('99.9999')).rejects.toThrow('eşit değil');
    expect(await l.sql('SELECT 1 FROM journal_lines')).toEqual([]);
    await insert('100');
    expect(await l.sql('SELECT 1 FROM journal_lines')).toHaveLength(2);
  });

  it('satırsız taslak onaylanamaz; onaylı fiş doğrudan eklenemez', async () => {
    const insert = (status: string) =>
      l.sql(
        `INSERT INTO journal_entries
           (tenant_id, company_id, transaction_date, description, status, source_type, idempotency_key, created_by)
         VALUES ($1, $2, '2026-03-10', 'sql', $4, 'MANUAL', gen_random_uuid(), $3)`,
        [l.tenant, l.company.id, l.owner.id, status],
      );
    await expect(insert('POSTED')).rejects.toThrow('taslak');
    await insert('DRAFT');
    await expect(l.sql(`UPDATE journal_entries SET status = 'POSTED'`)).rejects.toThrow(
      'eşit değil',
    );
  });

  it('dövizli fişte kur, tarihi ve kaynağı saklanır; denge ana para birimindedir', async () => {
    await l.rate('USD', '40.12345678', '2026-03-09');
    const customer = await l.card('Dış müşteri');
    const receivable = { currency: 'USD', counterpartyId: customer.id };
    const entry = await l.posted([
      l.line('DEBIT', l.account('120'), '100', receivable),
      l.line('CREDIT', l.account('601'), '4012.35'),
    ]);
    expect(entry.lines[0]).toMatchObject({
      debit: '100.0000',
      baseDebit: '4012.3500',
      exchangeRate: '40.12345678',
      rateDate: '2026-03-09',
      rateSource: 'MANUAL',
    });
    expect(await l.balance(customer.id)).toBe('4012.3500');
  });

  it('kuru olmayan veya 10 günden eski kurlu gün kabul edilmez', async () => {
    await l.rate('USD', '40', '2026-02-01');
    const lines = [
      l.line('DEBIT', l.account('770'), '1', { currency: 'USD' }),
      l.line('CREDIT', l.account('500'), '1', { currency: 'USD' }),
    ];
    const response = await l.browser.post(l.at('/journal-entries'), l.entryBody(lines));
    expect(code(response)).toEqual([422, 'EXCHANGE_RATE_MISSING']);
    const manual = lines.map((line) => ({ ...line, exchangeRate: '41.5' }));
    expect((await l.draft(manual)).total).toBe('41.5000');
  });
});

describe('satır kuralları', () => {
  it.each([
    ['cari zorunlu', '120', false, 400, 'VALIDATION_FAILED'],
    ['gelir hesabında cari yok', '600', true, 400, 'VALIDATION_FAILED'],
    ['grup hesabı', '77', false, 422, 'ACCOUNT_NOT_POSTABLE'],
    ['kasa ana hesabı', '100', false, 422, 'ACCOUNT_NOT_POSTABLE'],
  ])('%s', async (_, accountCode, withCard, status, error) => {
    const card = withCard ? { counterpartyId: (await l.card('Cari')).id } : {};
    const response = await l.browser.post(
      l.at('/journal-entries'),
      l.entryBody([
        l.line('DEBIT', l.account(accountCode), '10', card),
        l.line('CREDIT', l.account('500'), '10'),
      ]),
    );
    expect(code(response)).toEqual([status, error]);
    expect(response.body.details[0].field).toMatch(/^lines\.0\./);
  });

  it.each(['0', '-5', '1.005', 10])('geçersiz tutar reddedilir: %s', async (amount) => {
    const lines = [
      { ...l.line('DEBIT', l.account('770'), '1'), amount },
      { ...l.line('CREDIT', l.account('500'), '1'), amount },
    ];
    const response = await l.browser.post(l.at('/journal-entries'), l.entryBody(lines));
    expect(code(response)).toEqual([400, 'VALIDATION_FAILED']);
  });
});

describe('taslak', () => {
  it('düzenlenir, eski sürüm reddedilir, silinir; bakiyeye etkisi yoktur', async () => {
    const customer = await l.card('Müşteri');
    const lines = (amount: string) => [
      l.line('DEBIT', l.account('120'), amount, { counterpartyId: customer.id }),
      l.line('CREDIT', l.account('600'), amount),
    ];
    const entry = await l.draft(lines('50'));
    expect(entry).toMatchObject({ status: 'DRAFT', entryNo: null, version: 1 });
    const path = l.at(`/journal-entries/${entry.id}`);
    const change = { ...l.entryBody(lines('75.25')), version: 1 };
    const updated = await l.browser.send('patch', path, change).then(expectStatus(200));
    expect(updated.body).toMatchObject({ total: '75.2500', version: 2 });
    expect(updated.body.lines).toHaveLength(2);
    expect(code(await l.browser.send('patch', path, change))).toEqual([409, 'VERSION_CONFLICT']);
    expect(code(await l.approve(entry))).toEqual([409, 'VERSION_CONFLICT']);
    expect(await l.balance(customer.id)).toBe('0.0000');
    await l.browser.send('delete', path).then(expectStatus(204));
    await l.browser.get(path).then(expectStatus(404));
    expect(await l.sql('SELECT 1 FROM journal_lines')).toEqual([]);
  });
});

describe('onaylı fiş değişmez', () => {
  it('API ile düzenleme ve silme 409 döner', async () => {
    const entry = await l.posted(simple());
    const path = l.at(`/journal-entries/${entry.id}`);
    const body = { ...l.entryBody(simple('5')), version: entry.version };
    for (const response of [
      await l.browser.send('patch', path, body),
      await l.browser.send('delete', path),
      await l.approve(entry),
    ]) {
      expect(code(response)).toEqual([409, 'JOURNAL_ENTRY_IMMUTABLE']);
    }
    expect((await l.browser.get(path)).body).toEqual(entry);
  });

  it('uygulama rolü SQL ile de değiştiremez', async () => {
    await l.posted(simple());
    for (const statement of [
      `UPDATE journal_entries SET description = 'x'`,
      `UPDATE journal_entries SET status = 'DRAFT'`,
      'DELETE FROM journal_entries',
      'DELETE FROM journal_lines',
    ]) {
      await expect(l.sql(statement), statement).rejects.toThrow('Onaylı fiş');
    }
    for (const statement of [
      'UPDATE journal_lines SET debit = 1',
      'UPDATE journal_entries SET entry_no = 9',
      'TRUNCATE journal_entries, journal_lines',
    ]) {
      await expect(l.sql(statement), statement).rejects.toThrow(DENIED);
    }
    await expect(
      l.sql(
        `INSERT INTO journal_lines (tenant_id, company_id, journal_entry_id, line_no, account_id,
           debit, credit, currency, exchange_rate, rate_date, rate_source, base_debit, base_credit)
         SELECT tenant_id, company_id, journal_entry_id, line_no + 10, account_id, debit, credit,
           currency, exchange_rate, rate_date, rate_source, base_debit, base_credit FROM journal_lines`,
      ),
    ).rejects.toThrow('Onaylı fiş');
  });

  it(
    'tablo sahibi (migration rolü) bile onaylı fişi değiştiremez',
    { timeout: 100_000 },
    async () => {
      await l.posted(simple());
      const client = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
      await client.connect();
      try {
        await client.query(
          `SELECT set_config('app.current_tenant_id', $1, false), set_config('app.current_company_id', $2, false)`,
          [l.tenant, l.company.id],
        );
        for (const statement of [
          'UPDATE journal_lines SET debit = debit + 1, base_debit = base_debit + 1 WHERE debit > 0',
          `UPDATE journal_entries SET description = 'x'`,
        ]) {
          await expect(client.query(statement), statement).rejects.toThrow('Onaylı fiş');
        }
        // TRUNCATE bütün tabloyu kilitler. Paralel çalışan dosyalardaki uzun kaydı beklerken diğer
        // okumaları da bekletmesin diye kısa sürede vazgeçip yeniden dener; toplam süre, en büyük
        // dosyayı tek işlemde aktaran testin sınırından (60 sn) uzundur.
        await client.query(`SET lock_timeout = '100ms'`);
        const truncate = () =>
          client.query('TRUNCATE journal_lines').then(
            () => 'silindi',
            (error: Error) => error.message,
          );
        await expect
          .poll(truncate, { timeout: 90_000, interval: 200 })
          .toContain('Yevmiye toplu silinemez');
      } finally {
        await client.end();
      }
    },
  );
});

it('onay sürerken eklenen satır onaylı fişe sızmaz', async () => {
  const entry = await l.draft(simple());
  const connect = async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.current_user_id', $1, true), set_config('app.current_tenant_id', $2, true),
              set_config('app.current_company_id', $3, true)`,
      [l.owner.id, l.tenant, l.company.id],
    );
    return client;
  };
  const approver = await connect();
  const writer = await connect();
  try {
    await approver.query(`UPDATE journal_entries SET status = 'POSTED' WHERE id = $1`, [entry.id]);
    // Onay henüz commit edilmedi; satır yazan onun sonucunu beklemelidir.
    const insert = expect(
      writer.query(
        `INSERT INTO journal_lines (tenant_id, company_id, journal_entry_id, line_no, account_id,
           debit, credit, currency, exchange_rate, rate_date, rate_source, base_debit, base_credit)
         SELECT tenant_id, company_id, journal_entry_id, line_no + 10, account_id, debit, credit,
           currency, exchange_rate, rate_date, rate_source, base_debit, base_credit FROM journal_lines`,
      ),
    ).rejects.toThrow('Onaylı fiş');
    await approver.query('COMMIT');
    await insert;
  } finally {
    await approver.end();
    await writer.end();
  }
  expect(await l.sql('SELECT 1 FROM journal_lines')).toHaveLength(2);
});

describe('ters kayıt', () => {
  it('bakiyeleri sıfırlar, orijinale dokunmaz ve onu gösterir', async () => {
    await l.rate('USD', '40.5', '2026-03-10');
    // Ters kayıt günündeki kur farklı olsa da orijinal kur korunur.
    await l.rate('USD', '45', '2026-03-20');
    const customer = await l.card('Müşteri');
    const bank = await l.treasury('BANK', 'USD');
    const entry = await l.posted([
      l.line('DEBIT', bank.accountId, '10', { currency: 'USD' }),
      l.line('CREDIT', l.account('120'), '10', { currency: 'USD', counterpartyId: customer.id }),
    ]);
    expect(await l.balance(customer.id)).toBe('-405.0000');
    const reversal = (await l.reverse(entry.id).then(expectStatus(201))).body as JournalEntry;
    expect(reversal).toMatchObject({
      status: 'POSTED',
      sourceType: 'REVERSAL',
      reversalOfId: entry.id,
      entryNo: 2,
      total: '405.0000',
    });
    expect(await l.balance(customer.id)).toBe('0.0000');
    expect(await l.treasuries()).toMatchObject([
      { currentBalance: '0.0000', ledgerBalance: '0.0000' },
    ]);
    expect(await l.ledgerTotal('120')).toBe('0.0000');
    const original = (await l.browser.get(l.at(`/journal-entries/${entry.id}`))).body;
    expect(original).toEqual({ ...entry, status: 'REVERSED', reversedById: reversal.id });
    const [stored] = await l.sql<{ status: string }>(
      'SELECT status FROM journal_entries WHERE id = $1',
      [entry.id],
    );
    expect(stored?.status).toBe('POSTED');
  });

  it('eşzamanlı iki istekten yalnızca biri ters çevirir', async () => {
    const entry = await l.posted(simple());
    const responses = await Promise.all([l.reverse(entry.id), l.reverse(entry.id)]);
    expect(responses.map(code).sort()).toEqual([
      [201, undefined],
      [409, 'ALREADY_REVERSED'],
    ]);
    expect(await l.ledgerTotal('770')).toBe('0.0000');
  });

  it('taslağın, ters kaydın ve önceki tarihe ters kayıt alınmaz', async () => {
    expect(code(await l.reverse((await l.draft(simple())).id))).toEqual([409, 'ENTRY_NOT_POSTED']);
    const entry = await l.posted(simple());
    const early = await l.reverse(entry.id, { transactionDate: '2026-03-09' });
    expect(code(early)).toEqual([400, 'VALIDATION_FAILED']);
    const reversal = await l.reverse(entry.id).then(expectStatus(201));
    expect(code(await l.reverse(reversal.body.id))).toEqual([409, 'REVERSAL_NOT_REVERSIBLE']);
  });
});

describe('Idempotency-Key', () => {
  it('çift tıklama ikinci fişi oluşturmaz, onay bakiyeyi bir kez değiştirir', async () => {
    const bank = await l.treasury('BANK');
    const lines = [
      l.line('DEBIT', bank.accountId, '100'),
      l.line('CREDIT', l.account('500'), '100'),
    ];
    const headers = { 'Idempotency-Key': randomUUID() };
    const create = () => l.browser.post(l.at('/journal-entries'), l.entryBody(lines), headers);
    const first = await create().then(expectStatus(201));
    const second = await create().then(expectStatus(201));
    expect(second.headers['idempotency-replayed']).toBe('true');
    expect(second.body.id).toBe(first.body.id);
    const postHeaders = { 'Idempotency-Key': randomUUID() };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await l.browser
        .post(l.at(`/journal-entries/${first.body.id}/post`), { version: 1 }, postHeaders)
        .then(expectStatus(200));
    }
    expect((await l.treasuries())[0]?.currentBalance).toBe('100.0000');
  });

  it('24 saatlik kayıt silinse bile aynı anahtar ikinci fiş oluşturmaz', async () => {
    const headers = { 'Idempotency-Key': randomUUID() };
    const create = () => l.browser.post(l.at('/journal-entries'), l.entryBody(simple()), headers);
    await create().then(expectStatus(201));
    await l.sql('DELETE FROM idempotency_records WHERE key = $1', [headers['Idempotency-Key']]);
    expect(code(await create())).toEqual([422, 'IDEMPOTENCY_KEY_REUSED']);
    expect(await l.sql('SELECT 1 FROM journal_entries')).toHaveLength(1);
  });

  it('anahtarsız istek reddedilir', async () => {
    const response = await l.browser.post(l.at('/journal-entries'), l.entryBody(simple()), {
      'Idempotency-Key': '',
    });
    expect(code(response)).toEqual([400, 'IDEMPOTENCY_KEY_REQUIRED']);
  });
});

describe('fiş numarası', () => {
  it('eşzamanlı onaylarda boşluksuz ve tekrarsız, mali yıla göre ayrıdır', async () => {
    const drafts: JournalEntry[] = [];
    for (let index = 0; index < 6; index += 1) drafts.push(await l.draft(simple()));
    const responses = await Promise.all(drafts.map((entry) => l.approve(entry)));
    expect(responses.map(({ body }) => body.entryNo).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    const previous = await l.posted(simple(), { transactionDate: '2025-12-31' });
    expect([previous.fiscalYear, previous.entryNo]).toEqual([2025, 1]);
  });

  it('geri alınan onay numara tüketmez; sayaç elle değiştirilemez', async () => {
    await l.posted(simple());
    await l.period('soft-close', 2).then(expectStatus(200));
    const blocked = await l.draft(simple(), { transactionDate: '2026-02-05' });
    expect(code(await l.approve(blocked))).toEqual([422, 'PERIOD_OVERRIDE_REQUIRED']);
    expect((await l.posted(simple())).entryNo).toBe(2);
    await expect(l.sql('UPDATE entry_counters SET last_no = 50')).rejects.toThrow('fiş onayıyla');
  });
});

describe('dönem kilidi', () => {
  it('kapalı dönem: gerekçeyle açılır, yetkisize kapalıdır, kilitli dönem herkese kapalıdır', async () => {
    const admin = await addMember(app, l.browser, l.company.id, 'COMPANY_ADMIN');
    await l.period('soft-close', 3, admin.browser).then(expectStatus(200));
    const entry = await l.draft(simple());
    expect(code(await l.approve(entry, admin.browser, 'Geç gelen belge'))).toEqual([
      422,
      'PERIOD_CLOSED',
    ]);
    const approved = await l.approve(entry, l.browser, 'Geç gelen belge').then(expectStatus(200));
    const audit = await l.sql<{ after_json: Record<string, unknown> }>(
      `SELECT after_json FROM audit_logs WHERE action = 'journal.posted'`,
    );
    expect(audit[0]?.after_json).toMatchObject({
      overrideReason: 'Geç gelen belge',
      selfApproved: true,
    });

    expect(code(await l.period('lock', 3, admin.browser))).toEqual([403, 'FORBIDDEN']);
    await l.period('lock', 3).then(expectStatus(200));
    const late = await l.draft(simple());
    const response = await l.approve(late, l.browser, 'Geç gelen belge');
    expect(code(response)).toEqual([422, 'PERIOD_CLOSED']);
    expect(response.body.message).toContain('kapalı');
    // Kilitli dönemdeki hata açık döneme atılan ters kayıtla düzeltilir.
    expect(code(await l.reverse(approved.body.id))).toEqual([422, 'PERIOD_CLOSED']);
    await l.reverse(approved.body.id, { transactionDate: '2026-04-01' }).then(expectStatus(201));
  });

  it('SQL ile onay kapalı döneme giremez, kilit SQL ile de açılamaz', async () => {
    await l.draft(simple());
    await l.period('lock', 3).then(expectStatus(200));
    await expect(l.sql(`UPDATE journal_entries SET status = 'POSTED'`)).rejects.toThrow('kapalı');
    await expect(
      l.sql(`UPDATE fiscal_periods SET status = 'OPEN', closed_at = NULL, closed_by = NULL`),
    ).rejects.toThrow('Kilitli dönem');
    expect(code(await l.period('reopen', 3))).toEqual([409, 'PERIOD_LOCKED']);
  });

  it('yıl kapatma 12 ayı kapsar, kilitli ay açılmaz, bitmemiş ay kilitlenmez', async () => {
    await l.period('lock', 1).then(expectStatus(200));
    await l.period('soft-close', null).then(expectStatus(200));
    const statuses = async () => (await l.periods()).map(({ status }) => status);
    expect(await statuses()).toEqual(['LOCKED', ...Array<string>(11).fill('SOFT_CLOSED')]);
    await l.period('reopen', null).then(expectStatus(200));
    expect(await statuses()).toEqual(['LOCKED', ...Array<string>(11).fill('OPEN')]);
    const future = await l.browser.post(l.at('/fiscal-periods/lock'), { year: 2099, month: 1 });
    expect(code(future)).toEqual([422, 'PERIOD_NOT_ENDED']);
  });

  it('eşzamanlı onay ve kilitte kilitten sonra kayıt sızmaz', async () => {
    const drafts = [await l.draft(simple()), await l.draft(simple()), await l.draft(simple())];
    const [lock, ...approvals] = await Promise.all([
      l.period('lock', 3),
      ...drafts.map((entry) => l.approve(entry)),
    ]);
    expect(lock?.status).toBe(200);
    for (const response of approvals) {
      expect([
        [200, undefined],
        [422, 'PERIOD_CLOSED'],
      ]).toContainEqual(code(response));
    }
    expect(await l.sql(`SELECT 1 FROM journal_entries WHERE status = 'POSTED'`)).toHaveLength(
      approvals.filter(({ status }) => status === 200).length,
    );
  });
});

describe('liste', () => {
  it('cursor ile eksiksiz ve tekrarsız gezilir; filtre değişirse cursor reddedilir', async () => {
    const ids: string[] = [];
    for (const date of ['2026-03-01', '2026-03-05', '2026-03-05', '2026-03-05', '2026-03-09']) {
      ids.push((await l.draft(simple(), { transactionDate: date })).id);
    }
    const seen: JournalEntry[] = [];
    let cursor = '';
    do {
      const path = `/journal-entries?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const { body } = await l.browser.get(l.at(path)).then(expectStatus(200));
      seen.push(...body.data);
      cursor = body.page.nextCursor ?? '';
      expect(body.page.hasMore).toBe(cursor !== '');
    } while (cursor);
    expect(seen.map(({ id }) => id).sort()).toEqual([...ids].sort());
    expect(seen[0]?.transactionDate).toBe('2026-03-09');
    const { body } = await l.browser.get(l.at('/journal-entries?limit=2'));
    for (const suffix of [
      `&status=DRAFT&cursor=${body.page.nextCursor}`,
      `&cursor=${body.page.nextCursor.slice(0, -1)}`,
      '&bilinmeyen=1',
    ]) {
      expect(code(await l.browser.get(l.at(`/journal-entries?limit=2${suffix}`)))).toEqual([
        400,
        'VALIDATION_FAILED',
      ]);
    }
    const range = '/journal-entries?dateFrom=2026-03-05&dateTo=2026-03-05&status=DRAFT';
    expect((await l.browser.get(l.at(range))).body.data).toHaveLength(3);
  });
});

describe('yetki ve izolasyon', () => {
  it('finans personeli yalnızca taslak yazar, denetçi yalnızca okur', async () => {
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const auditor = await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR');
    const body = l.entryBody(simple());
    const entry = (await staff.browser.post(l.at('/journal-entries'), body).then(expectStatus(201)))
      .body as JournalEntry;
    await l.approve(entry, staff.browser).then(expectStatus(403));
    await auditor.browser.post(l.at('/journal-entries'), body).then(expectStatus(403));
    await auditor.browser.get(l.at(`/journal-entries/${entry.id}`)).then(expectStatus(200));
    await l.approve(entry).then(expectStatus(200));
    const reverseBody = { transactionDate: '2026-03-20', description: 'x y' };
    for (const { browser } of [staff, auditor]) {
      await browser
        .post(l.at(`/journal-entries/${entry.id}/reverse`), reverseBody)
        .then(expectStatus(403));
      await l.period('soft-close', 1, browser).then(expectStatus(403));
    }
  });

  it('başka tenant ve başka şirket: her uç 404', async () => {
    const entry = await l.posted(simple());
    const other = await createOwner(app);
    const second = await createCompany(l.browser, 'İkinci');
    const member = await addMember(app, l.browser, second.id, 'ACCOUNTANT');
    const reverseBody = { transactionDate: '2026-03-20', description: 'x y' };
    const routes = [
      ['get', '/journal-entries', undefined],
      ['post', '/journal-entries', l.entryBody(simple())],
      ['get', `/journal-entries/${entry.id}`, undefined],
      ['patch', `/journal-entries/${entry.id}`, { ...l.entryBody(simple()), version: 1 }],
      ['delete', `/journal-entries/${entry.id}`, undefined],
      ['post', `/journal-entries/${entry.id}/post`, { version: 1 }],
      ['post', `/journal-entries/${entry.id}/reverse`, reverseBody],
      ['get', '/fiscal-periods?year=2026', undefined],
      ['post', '/fiscal-periods/soft-close', { year: 2026, month: 1 }],
      ['post', '/fiscal-periods/reopen', { year: 2026, month: 1 }],
      ['post', '/fiscal-periods/lock', { year: 2026, month: 1 }],
    ] as const;
    for (const outsider of [other.browser, member.browser]) {
      for (const [method, path, body] of routes) {
        const response = await outsider.send(method, l.at(path), body);
        expect([method, path, response.status]).toEqual([method, path, 404]);
      }
    }
    // Yetkili olduğu diğer şirketin yolundan da açılmaz; o şirketin fişinde bu hesap kullanılamaz.
    const wrong = `/companies/${second.id}/journal-entries`;
    await l.browser.get(`${wrong}/${entry.id}`).then(expectStatus(404));
    await l.browser.post(`${wrong}/${entry.id}/reverse`, reverseBody).then(expectStatus(404));
    await l.browser.post(wrong, l.entryBody(simple())).then(expectStatus(400));
  });

  it('RLS: defter tabloları bağlam dışında görünmez, başka şirkete yazılamaz', async () => {
    const customer = await l.card('Müşteri');
    await l.treasury('CASH');
    await l.browser
      .post(l.at('/cheques'), {
        ...{ type: 'CHEQUE', direction: 'INCOMING', serialNo: '1', bankName: null },
        ...{ counterpartyId: customer.id, issueDate: '2026-03-01', dueDate: '2026-06-01' },
        ...{ amount: '10', currency: 'TRY' },
      })
      .then(expectStatus(201));
    const second = await createCompany(l.browser, 'İkinci');
    for (const table of [
      ...['fiscal_periods', 'entry_counters', 'journal_entries', 'journal_lines'],
      ...['treasury_accounts', 'cheques_notes', 'cheque_movements'],
    ]) {
      const text = `SELECT 1 FROM ${table}`;
      expect((await l.sql(text)).length, table).toBeGreaterThan(0);
      for (const context of [
        {},
        { user: l.owner.id, tenant: l.tenant },
        { ...l.context, company: second.id },
        { ...l.context, tenant: randomUUID() },
      ]) {
        expect(await query(context, text), table).toEqual([]);
      }
    }
    await expect(
      query(
        { ...l.context, company: second.id },
        'INSERT INTO fiscal_periods (tenant_id, company_id, year, month) VALUES ($1, $2, 2026, 5)',
        [l.tenant, l.company.id],
      ),
    ).rejects.toThrow(DENIED);
  });
});
