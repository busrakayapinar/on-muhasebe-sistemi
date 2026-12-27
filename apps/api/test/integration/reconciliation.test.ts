import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  BankLine,
  BankRule,
  BankRulePreview,
  Counterparty,
  FinancialDocument,
  JournalEntry,
  ParsedStatement,
  Suggestion,
  TreasuryAccount,
} from '@on-muhasebe/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addMember, type Browser, createApp, createCompany, expectStatus } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];

let app: NestExpressApplication;
let l: Ledger;
let bank: TreasuryAccount;
let card: Counterparty;

beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  l = await createLedger(app);
  bank = await l.treasury('BANK');
  card = await l.card('Çınar Kırtasiye Ltd');
});

const row = (date: string, description: string, amount: string, extra: object = {}) => ({
  date,
  description,
  amount,
  ...extra,
});
const statement = (values: object[], extra: object = {}) => ({
  treasuryAccountId: bank.id,
  fileName: 'ekstre.csv',
  format: 'TABLE',
  rows: values.map((value, index) => ({ row: index + 2, values: value })),
  ...extra,
});
const send = (values: object[], extra: object = {}, by: Browser = l.browser) =>
  by.post(l.at('/bank-statements/commit'), statement(values, extra));
const lines = async (query = '', by: Browser = l.browser): Promise<BankLine[]> =>
  (await by.get(l.at(`/bank-lines${query}`)).then(expectStatus(200))).body.data;
/** Tek hareketlik ekstre yükler ve hareketi döner. */
async function load(description: string, amount: string, date = '10.03.2026'): Promise<BankLine> {
  await send([row(date, description, amount)]).then(expectStatus(201));
  const found = (await lines('?status=OPEN')).find((item) => item.description === description);
  if (!found) throw new Error('Hareket yok');
  return found;
}
/** Banka hesabının defterdeki alt hesabı. */
const bankCode = () => bank.accountCode;
const act = (line: BankLine, action: string, body: object, by: Browser = l.browser) =>
  by.post(l.at(`/bank-lines/${line.id}/${action}`), body);
let number = 0;
const invoice = async (extra: object = {}): Promise<FinancialDocument> =>
  (
    await l.browser
      .post(l.at('/documents'), {
        direction: 'OUTGOING',
        documentType: 'INVOICE',
        documentNo: `CNR2026${(number += 1)}`,
        documentDate: '2026-03-09',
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
        ...extra,
      })
      .then(expectStatus(201))
  ).body;
const receipt = (extra: object = {}) => ({
  kind: 'RECEIPT',
  accountId: l.account('770'),
  description: 'Telefon faturası',
  taxCode: 'KDV_GENEL',
  ...extra,
});
const suggestion = (line: BankLine, kind: Suggestion['kind']) =>
  line.suggestions.find((item) => item.kind === kind);
const count = async (table: string) =>
  (await l.sql<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`))[0]?.n;

describe('ekstre yükleme', () => {
  const upload = (content: string) =>
    request(app.getHttpServer())
      .post(`/api/v1${l.at('/bank-statements/parse')}`)
      .set({ Origin: 'http://localhost:3000', Cookie: l.browser.cookie })
      .attach('file', Buffer.from(content), 'ekstre');

  it('üst bilgisi olan CSV ile MT940 dosyasını aynı biçimde okur', async () => {
    const csv = (
      await upload(
        'Örnek Bank\nHesap;1\nTarih;Açıklama;Borç;Alacak\n10.03.2026;MASRAF;5,25;\n',
      ).then(expectStatus(200))
    ).body as ParsedStatement;
    expect(csv).toMatchObject({
      format: 'TABLE',
      columns: ['Tarih', 'Açıklama', 'Borç', 'Alacak'],
    });
    expect(csv.rows).toEqual([{ row: 4, cells: ['10.03.2026', 'MASRAF', '5,25', ''] }]);
    const swift = [
      ':20:X',
      ':25:TR330006100519786457841326',
      ':60F:C260301TRY10,00',
      ':61:260310D5,25NCHGNONREF',
      ':86:MASRAF',
      ':62F:C260310TRY4,75',
    ].join('\n');
    expect((await upload(swift).then(expectStatus(200))).body).toMatchObject({
      format: 'MT940',
      currency: 'TRY',
      accountIban: 'TR330006100519786457841326',
      rows: [{ row: 4, cells: ['2026-03-10', 'MASRAF', '-5.25', '', ''] }],
    });
    expect(code(await upload(swift.replace('4,75', '4,76')))).toEqual([422, 'IMPORT_FILE_INVALID']);
  });

  it('önizleme yazmaz; kesişen ikinci ekstrede yalnızca yeni hareketler eklenir', async () => {
    const first = [
      row('10.03.2026', 'POS', '100,00'),
      // Aynı gün aynı tutarda iki gerçek hareket olabilir.
      row('10.03.2026', 'POS', '100,00'),
      row('11.03.2026', 'MASRAF', '-5,25'),
      row('', 'TOPLAM', ''),
    ];
    const preview = await l.browser
      .post(l.at('/bank-statements/preview'), statement(first))
      .then(expectStatus(200));
    const expected = {
      ...{ added: 3, duplicates: 0, skipped: 1, errors: [] },
      ...{ totalIn: '200.0000', totalOut: '5.2500' },
      ...{ dateFrom: '2026-03-10', dateTo: '2026-03-11' },
    };
    expect(preview.body).toEqual(expected);
    expect(await count('bank_statement_lines')).toBe(0);
    expect((await send(first).then(expectStatus(201))).body).toEqual(expected);
    expect(code(await send(first))).toEqual([409, 'STATEMENT_ALREADY_IMPORTED']);
    const second = await send([...first, row('12.03.2026', 'YENI', '7')]).then(expectStatus(201));
    expect(second.body).toMatchObject({ added: 1, duplicates: 3 });
    expect(await count('bank_statement_lines')).toBe(4);
    expect(await count('journal_entries')).toBe(0);
  });

  it('aynı istek iki kez gelse de tek ekstre oluşur', async () => {
    const key = { 'Idempotency-Key': randomUUID() };
    const body = statement([row('10.03.2026', 'POS', '100')]);
    const path = l.at('/bank-statements/commit');
    const first = await l.browser.post(path, body, key).then(expectStatus(201));
    const second = await l.browser.post(path, body, key).then(expectStatus(201));
    expect(second.body).toEqual(first.body);
    expect(await count('bank_statements')).toBe(1);
  });

  it('eş zamanlı iki yüklemede hareketler çoğalmaz', async () => {
    const values = [row('10.03.2026', 'POS', '100'), row('11.03.2026', 'POS', '50')];
    const statuses = (await Promise.all([send(values), send(values)])).map(({ status }) => status);
    expect(statuses.sort()).toEqual([201, 409]);
    expect(await count('bank_statement_lines')).toBe(2);
  });

  it('hatalı satırda hiçbir şey yazmaz; yanlış hesabı reddeder', async () => {
    const bad = await send([row('10.03.2026', 'A', '5'), row('32.03.2026', 'B', '5')]);
    expect(code(bad)).toEqual([422, 'IMPORT_HAS_ERRORS']);
    expect(bad.body.details).toEqual([{ field: 'rows.3', issue: 'INVALID_DATE' }]);
    const values = [row('10.03.2026', 'A', '5')];
    expect(code(await send(values, { currency: 'USD' }))).toEqual([
      422,
      'STATEMENT_ACCOUNT_MISMATCH',
    ]);
    const cash = await l.treasury('CASH');
    expect((await send(values, { treasuryAccountId: cash.id })).status).toBe(400);
    expect(await count('bank_statements')).toBe(0);
  });

  it('eşleşmesi olmayan ekstre silinir, olan silinmez', async () => {
    const line = await load('TURKCELL', '-120');
    const [saved] = (await l.browser.get(l.at('/bank-statements'))).body.data;
    expect(saved).toMatchObject({ lineCount: 1, openCount: 1, treasuryName: bank.name });
    await act(line, 'match', receipt()).then(expectStatus(200));
    const path = l.at(`/bank-statements/${saved.id}`);
    expect(code(await l.browser.send('delete', path))).toEqual([409, 'STATEMENT_IN_USE']);
    await act(line, 'unmatch', { overrideReason: null }).then(expectStatus(200));
    await l.browser.send('delete', path).then(expectStatus(204));
    expect(await lines()).toEqual([]);
  });
});

describe('eşleştirme', () => {
  it('açık faturayı önerir ve tahsilat olarak kaydeder', async () => {
    const document = await invoice();
    await invoice({ documentDate: '2026-01-05', dueDate: '2026-01-05' });
    const line = await load(`CINAR KIRTASIYE ${document.documentNo}`, '1.200,00');
    const payments = line.suggestions.filter(({ kind }) => kind === 'PAYMENT');
    expect(payments).toMatchObject([
      { documentId: document.id, score: 100, amount: '1200.0000' },
      { score: 70, reasons: ['AMOUNT', 'NAME'] },
    ]);
    const matched = await act(line, 'match', {
      kind: 'PAYMENT',
      counterpartyId: card.id,
      allocations: [{ documentId: document.id, amount: '1200' }],
    }).then(expectStatus(200));
    expect(matched.body).toMatchObject({
      status: 'MATCHED',
      match: { kind: 'PAYMENT', entryStatus: 'POSTED' },
      suggestions: [],
    });
    expect(await l.ledgerTotal(bankCode())).toBe('1200.0000');
    const paid = (await l.browser.get(l.at(`/documents/${document.id}`))).body as FinancialDocument;
    expect(paid.openAmount).toBe('0.0000');
  });

  it('hareketi aşan dağıtımı reddeder ve hareket açık kalır', async () => {
    const document = await invoice();
    const line = await load('CINAR KIRTASIYE', '1000');
    const response = await act(line, 'match', {
      kind: 'PAYMENT',
      counterpartyId: card.id,
      allocations: [{ documentId: document.id, amount: '1200' }],
    });
    expect(response.status).toBe(400);
    expect((await lines())[0]?.status).toBe('OPEN');
  });

  it('elle girilmiş ödemeyi önerir; eşleştirme ikinci kayıt oluşturmaz', async () => {
    await l.browser
      .post(l.at('/payments'), {
        direction: 'COLLECTION',
        counterpartyId: card.id,
        treasuryAccountId: bank.id,
        amount: '500',
        transactionDate: '2026-03-12',
      })
      .then(expectStatus(201));
    const line = await load('HAVALE', '500');
    const entry = suggestion(line, 'ENTRY');
    if (entry?.kind !== 'ENTRY') throw new Error('Öneri yok');
    expect(entry.score).toBe(85);
    const body = { kind: 'ENTRY', journalEntryId: entry.journalEntryId };
    await act(line, 'match', body).then(expectStatus(200));
    expect(await count('journal_entries')).toBe(1);
    // Aynı fiş ikinci harekete ne önerilir ne bağlanır.
    const other = await load('HAVALE 2', '500');
    expect(suggestion(other, 'ENTRY')).toBeUndefined();
    expect(code(await act(other, 'match', body))).toEqual([409, 'BANK_MATCH_INVALID']);
    // Bağ çözülünce fiş yerinde kalır.
    await act(line, 'unmatch', { overrideReason: null }).then(expectStatus(200));
    expect(await count('journal_entries')).toBe(1);
  });

  it('tutarı farklı fiş bağlanamaz', async () => {
    const entry = await l.posted([
      l.line('DEBIT', bank.accountId, '50'),
      l.line('CREDIT', l.account('600'), '50'),
    ]);
    const line = await load('X', '51');
    expect(code(await act(line, 'match', { kind: 'ENTRY', journalEntryId: entry.id }))).toEqual([
      409,
      'BANK_MATCH_INVALID',
    ]);
  });

  it('yeni masraf fişi KDV dahil yazılır; kaldırınca ters kaydı alınır', async () => {
    const line = await load('TURKCELL', '-120');
    await act(line, 'match', receipt()).then(expectStatus(200));
    expect(await l.ledgerTotal(bankCode())).toBe('-120.0000');
    expect(await l.ledgerTotal('770')).toBe('100.0000');
    const undone = await act(line, 'unmatch', { overrideReason: null }).then(expectStatus(200));
    expect(undone.body).toMatchObject({ status: 'OPEN', match: null });
    expect(await l.ledgerTotal(bankCode())).toBe('0.0000');
    // Onaylı fiş silinmez: asıl kayıt ve ters kaydı birlikte durur.
    expect(await count('journal_entries')).toBe(2);
    await act(line, 'match', receipt()).then(expectStatus(200));
    expect(await l.ledgerTotal(bankCode())).toBe('-120.0000');
  });

  it('fişin ters kaydı defterden alınırsa hareket yeniden açılır', async () => {
    const line = await load('TURKCELL', '-120');
    const { match } = (await act(line, 'match', receipt()).then(expectStatus(200)))
      .body as BankLine;
    await l.reverse(match?.journalEntryId ?? '').then(expectStatus(201));
    expect((await lines())[0]).toMatchObject({ status: 'OPEN', match: null });
    await act(line, 'match', receipt()).then(expectStatus(200));
  });

  it('eş zamanlı iki eşleştirmeden yalnızca biri kaydolur', async () => {
    const line = await load('TURKCELL', '-120');
    const responses = await Promise.all([
      act(line, 'match', receipt()),
      act(line, 'match', receipt()),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await count('journal_entries')).toBe(1);
  });

  it('yok sayılan hareket eşleştirilemez, geri açılabilir', async () => {
    const line = await load('VIRMAN', '-10');
    await act(line, 'ignore', { ignored: true }).then(expectStatus(200));
    expect(code(await act(line, 'match', receipt()))).toEqual([409, 'BANK_LINE_NOT_OPEN']);
    expect((await act(line, 'ignore', { ignored: false })).body.status).toBe('OPEN');
  });

  it('listeyi imleçle sayfalar', async () => {
    await send([1, 2, 3].map((day) => row(`0${day}.03.2026`, `H${day}`, '5')));
    const first = await l.browser.get(l.at('/bank-lines?limit=2')).then(expectStatus(200));
    const { nextCursor } = first.body.page;
    const rest = await lines(`?limit=2&cursor=${encodeURIComponent(nextCursor)}`);
    expect([...first.body.data, ...rest].map((line: BankLine) => line.description)).toEqual([
      'H3',
      'H2',
      'H1',
    ]);
  });
});

describe('kurallar', () => {
  const rule = (extra: object = {}) => ({
    name: 'Telefon',
    keyword: 'turkcell',
    direction: 'INCOMING',
    accountId: l.account('770'),
    taxCode: 'KDV_GENEL',
    ...extra,
  });
  const createRule = async (extra: object = {}): Promise<BankRule> =>
    (await l.browser.post(l.at('/bank-rules'), rule(extra)).then(expectStatus(201))).body;
  const preview = async (extra: object = {}): Promise<BankRulePreview> =>
    (
      await l.browser
        .post(l.at('/bank-rules/preview'), {
          keyword: 'turkcell',
          direction: 'INCOMING',
          ...extra,
        })
        .then(expectStatus(200))
    ).body;
  const apply = (id: string, lineIds: string[], by: Browser = l.browser) =>
    by.post(l.at(`/bank-rules/${id}/apply`), { lineIds });
  const seed = () =>
    send([
      row('10.03.2026', 'TURKCELL FATURA 1', '-120'),
      row('11.03.2026', 'TURKCELL FATURA 2', '-240'),
      row('11.03.2026', 'TURKCELL İADE', '10'),
      row('12.03.2026', 'KIRA', '-900'),
    ]).then(expectStatus(201));

  it('önizlemedeki satırlar kadar taslak oluşturur, onay vermez ve geri alınır', async () => {
    await seed();
    const { id } = await createRule();
    const { lines: affected } = await preview();
    expect(affected.map(({ description }) => description)).toEqual([
      'TURKCELL FATURA 1',
      'TURKCELL FATURA 2',
    ]);
    const run = await apply(
      id,
      affected.map((line) => line.id),
    ).then(expectStatus(201));
    expect(run.body).toMatchObject({ lineCount: 2, draftCount: 2, undoneAt: null });
    expect(await l.sql('SELECT DISTINCT status FROM journal_entries')).toEqual([
      { status: 'DRAFT' },
    ]);
    const matched = await lines('?status=MATCHED');
    expect(matched.map((line) => line.id).sort()).toEqual(affected.map((line) => line.id).sort());
    expect((await preview()).lines).toEqual([]);
    // Biri onaylanır; geri alma yalnızca taslağı siler.
    const entryId = matched[0]?.match?.journalEntryId ?? '';
    const entry = (await l.browser.get(l.at(`/journal-entries/${entryId}`)).then(expectStatus(200)))
      .body as JournalEntry;
    await l.approve(entry).then(expectStatus(200));
    const undo = () => l.browser.post(l.at(`/bank-rule-runs/${run.body.id}/undo`));
    expect((await undo().then(expectStatus(200))).body).toEqual({ removed: 1, kept: 1 });
    expect(code(await undo())).toEqual([409, 'RULE_RUN_UNDONE']);
    expect((await preview()).lines).toHaveLength(1);
  });

  it('önizleme eskidiyse hiçbir şey yazmaz', async () => {
    await seed();
    const { id } = await createRule();
    const { lines: affected } = await preview();
    const [first] = await lines('?status=OPEN').then((all) =>
      all.filter((line) => line.id === affected[0]?.id),
    );
    if (!first) throw new Error('Hareket yok');
    await act(first, 'ignore', { ignored: true }).then(expectStatus(200));
    expect(
      code(
        await apply(
          id,
          affected.map((line) => line.id),
        ),
      ),
    ).toEqual([409, 'RULE_PREVIEW_STALE']);
    expect(await count('journal_entries')).toBe(0);
    expect(await count('bank_rule_runs')).toBe(0);
  });

  it('kuralı öneri olarak gösterir; kapatılan kural önermez ve uygulanmaz', async () => {
    const created = await createRule();
    const line = await load('TURKCELL', '-120');
    expect(suggestion(line, 'RECEIPT')).toMatchObject({ ruleId: created.id, accountCode: '770' });
    const change = (version: number) =>
      l.browser.send('patch', l.at(`/bank-rules/${created.id}`), {
        ...rule(),
        ...{ isActive: false, version },
      });
    await change(created.version).then(expectStatus(200));
    expect(code(await change(created.version))).toEqual([409, 'VERSION_CONFLICT']);
    expect((await lines())[0]?.suggestions).toEqual([]);
    expect(code(await apply(created.id, [line.id]))).toEqual([409, 'BANK_RULE_INACTIVE']);
  });

  it('uygun olmayan hesabı reddeder', async () => {
    const response = await l.browser.post(
      l.at('/bank-rules'),
      rule({ accountId: l.account('102') }),
    );
    expect(response.status).toBe(400);
  });
});

describe('yetki ve izolasyon', () => {
  it('finans personelinin kaydı taslaktır; onaylı fişi geri alamaz, kural yazamaz', async () => {
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const line = await load('TURKCELL', '-120');
    const own = await act(line, 'match', receipt(), staff.browser).then(expectStatus(200));
    expect(own.body.match.entryStatus).toBe('DRAFT');
    await act(line, 'unmatch', { overrideReason: null }, staff.browser).then(expectStatus(200));
    expect(await count('journal_entries')).toBe(0);
    await act(line, 'match', receipt()).then(expectStatus(200));
    const undo = await act(line, 'unmatch', { overrideReason: null }, staff.browser);
    expect(code(undo)).toEqual([403, 'FORBIDDEN']);
    const rule = { name: 'Ab', keyword: 'abc', direction: 'INCOMING' };
    expect((await staff.browser.post(l.at('/bank-rules'), rule)).status).toBe(403);
  });

  it('denetçi görür ama değiştiremez', async () => {
    const line = await load('TURKCELL', '-120');
    const { browser } = await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR');
    expect(await lines('', browser)).toHaveLength(1);
    expect((await act(line, 'match', receipt(), browser)).status).toBe(403);
    expect((await send([row('10.03.2026', 'A', '5')], {}, browser)).status).toBe(403);
  });

  it('başka işletme ve aynı işletmenin başka şirketi hareketi göremez, işleyemez', async () => {
    const line = await load('TURKCELL', '-120');
    const other = await createLedger(app);
    expect((await other.browser.get(l.at('/bank-lines'))).status).toBe(404);
    const crossed = await other.browser.post(other.at(`/bank-lines/${line.id}/match`), {
      ...receipt(),
      accountId: other.account('770'),
    });
    expect(crossed.status).toBe(404);
    const sister = await createCompany(l.browser, 'Kardeş Ltd');
    const path = `/companies/${sister.id}`;
    expect((await l.browser.get(`${path}/bank-lines`)).body.data).toEqual([]);
    const ignore = { ignored: true };
    expect((await l.browser.post(`${path}/bank-lines/${line.id}/ignore`, ignore)).status).toBe(404);
    // Uygulama hata yapsa bile veritabanı satırları göstermez.
    expect(await other.sql('SELECT id FROM bank_statement_lines')).toEqual([]);
    expect(await other.sql('SELECT line_id FROM bank_line_states')).toEqual([]);
  });
});
