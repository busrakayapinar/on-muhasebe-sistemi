import type { NestExpressApplication } from '@nestjs/platform-express';
import { type ImportResult, MAX_IMPORT_ROWS } from '@on-muhasebe/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addMember, type Browser, createApp, expectStatus } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

let app: NestExpressApplication;
let l: Ledger;
beforeAll(async () => {
  app = await createApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  l = await createLedger(app);
});

const upload = (content: Buffer | string, by: Browser = l.browser) =>
  request(app.getHttpServer())
    .post(`/api/v1${l.at('/imports/parse')}`)
    .set({ Origin: 'http://localhost:3000', Cookie: by.cookie })
    .attach('file', Buffer.from(content), 'dosya.csv');
const rowsOf = (values: object[]) =>
  values.map((item, index) => ({ row: index + 2, values: item }));
const run = (step: 'preview' | 'commit', kind: string, values: object[], by: Browser = l.browser) =>
  by.post(l.at(`/imports/${step}`), { kind, rows: rowsOf(values) });
const errors = async (kind: string, values: object[]) =>
  ((await run('preview', kind, values).then(expectStatus(200))).body as ImportResult).errors.map(
    ({ row, field, issue }) => [row, field, issue],
  );
const invoice = (extra: object = {}) => ({
  direction: 'Gider',
  documentDate: '10.03.2026',
  counterparty: 'ÇINAR LTD',
  documentNo: 'A-1',
  description: 'Kırtasiye',
  accountCode: '770',
  netAmount: '1.250,50',
  vatRate: '%20',
  ...extra,
});
const count = async (table: string) =>
  Number((await l.sql<{ total: string }>(`SELECT count(*) AS total FROM ${table}`))[0]?.total);

describe('dosya yükleme', () => {
  it('CSV ve Excel dosyasını satır numarasıyla okur', async () => {
    const csv = await upload('Ad;Tür\nAyşe Ltd;Müşteri\n').then(expectStatus(200));
    expect(csv.body).toEqual({
      columns: ['Ad', 'Tür'],
      rows: [{ row: 2, cells: ['Ayşe Ltd', 'Müşteri'] }],
    });
    const { default: write } = await import('write-excel-file/node');
    const xlsx = await write([
      ['Tutar', 'Tarih', 'No'],
      [
        { type: Number, value: 1250.1 },
        { type: Date, value: new Date('2026-03-10T00:00:00Z'), format: 'dd.mm.yyyy' },
        '0012',
      ],
    ]).toBuffer();
    expect((await upload(xlsx).then(expectStatus(200))).body.rows).toEqual([
      { row: 2, cells: ['1250.10', '2026-03-10', '0012'] },
    ]);
  });
  it('büyük, boş ve okunamayan dosyayı reddeder', async () => {
    expect((await upload(Buffer.alloc(2 * 1024 * 1024 + 1, 97))).body.code).toBe('FILE_TOO_LARGE');
    expect((await upload('Ad\n')).body.code).toBe('IMPORT_FILE_INVALID');
    expect((await upload(Buffer.from([1, 0, 2]))).body.code).toBe('IMPORT_FILE_INVALID');
  });
});

describe('cari kart aktarma', () => {
  it('hataları satır numarasıyla bildirir, hatasız dosyayı kaydeder', async () => {
    await l.card('Çınar Ltd');
    const good = { name: 'Defne A.Ş.', type: 'Müşteri', paymentTermDays: '30' };
    expect(
      await errors('COUNTERPARTIES', [
        good,
        { name: 'çınar ltd', type: 'Müşteri' },
        { name: 'DEFNE A.Ş.', type: 'belki' },
        { name: '', type: 'Müşteri', taxNumber: '123' },
      ]),
    ).toEqual([
      [3, 'name', 'DUPLICATE'],
      [4, 'type', 'INVALID'],
      [4, 'name', 'DUPLICATE'],
      [5, 'name', 'REQUIRED'],
      [5, 'taxNumber', 'INVALID'],
    ]);
    await run('commit', 'COUNTERPARTIES', [good]).then(expectStatus(201));
    expect(await count('counterparties')).toBe(2);
  });
});

describe('gelir ve gider aktarma', () => {
  beforeEach(async () => {
    await l.card('Çınar Ltd');
  });

  it('geçersiz tarih, eksi tutar ve bilinmeyen kayıtları tek tek bildirir', async () => {
    expect(
      await errors('DOCUMENTS', [
        invoice(),
        invoice({ documentNo: 'A-2', documentDate: '31.02.2026' }),
        invoice({ documentNo: 'A-3', netAmount: '-5' }),
        invoice({ documentNo: 'A-4', counterparty: 'Yok' }),
        invoice({ documentNo: 'A-5', accountCode: '600' }),
        invoice({ documentNo: 'A-6', vatRate: '18' }),
        invoice({ documentNo: 'A-7', vatRate: '' }),
        invoice({ documentNo: 'a-1' }),
        invoice({ documentNo: 'A-9', dueDate: '01.03.2026' }),
        invoice({ counterparty: '' }),
      ]),
    ).toEqual([
      [3, 'documentDate', 'INVALID_DATE'],
      [4, 'netAmount', 'NOT_POSITIVE'],
      [5, 'counterparty', 'NOT_FOUND'],
      [6, 'accountCode', 'NOT_ALLOWED'],
      [7, 'vatRate', 'RATE_NOT_FOUND'],
      [8, 'vatRate', 'RATE_OR_REASON'],
      [9, 'documentNo', 'DUPLICATE'],
      [10, 'dueDate', 'BEFORE_DOCUMENT'],
      [11, 'counterparty', 'CARD_OR_TREASURY'],
    ]);
    expect(await count('financial_documents')).toBe(0);
  });

  it('tek hatalı satır bütün dosyayı durdurur; hiçbir şey yazılmaz', async () => {
    const invalid = await run('commit', 'DOCUMENTS', [invoice(), invoice({ netAmount: 'x' })]);
    expect([invalid.status, invalid.body.code]).toEqual([422, 'IMPORT_HAS_ERRORS']);
    // İlk satırı yazılabilen, ikincisi kapalı döneme düşen dosya
    await l.period('soft-close', 2).then(expectStatus(200));
    const failed = await run('commit', 'DOCUMENTS', [
      invoice(),
      invoice({ documentNo: 'A-2', documentDate: '10.02.2026' }),
    ]);
    expect([failed.status, failed.body.code, failed.body.details]).toEqual([
      422,
      'IMPORT_ROW_FAILED',
      [{ field: 'rows.3', issue: 'PERIOD_OVERRIDE_REQUIRED' }],
    ]);
    expect(await count('financial_documents')).toBe(0);
    expect(await count('journal_entries')).toBe(0);
  });

  it('kaydedilen satırlar cari ve kasa ile tutar; aynı dosya ikinci kez girilemez', async () => {
    const cash = await l.treasury('CASH', 'TRY', 'Merkez kasa');
    const rows = [
      invoice(),
      invoice({
        direction: 'Gelir',
        accountCode: '600',
        counterparty: '',
        treasury: 'merkez KASA',
        netAmount: '100',
      }),
      invoice({ documentNo: 'A-3', vatRate: '', vatExemptionReason: 'İstisna', netAmount: '10' }),
    ];
    await run('commit', 'DOCUMENTS', rows).then(expectStatus(201));
    expect(await count('financial_documents')).toBe(3);
    expect(await l.ledgerTotal('320')).toBe('-1510.6000');
    const [account] = await l.treasuries();
    expect([account?.id, account?.currentBalance]).toEqual([cash.id, '120.0000']);
    const again = await run('commit', 'DOCUMENTS', rows);
    expect(again.body.details.map(({ field }: { field: string }) => field)).toEqual([
      'rows.2',
      'rows.4',
    ]);
  });

  it('aynı istek kimliği bir kez kaydeder', async () => {
    const key = { 'Idempotency-Key': '9b2f4b52-7a94-4d9c-8d3f-2f6b8a1f7c33' };
    const payload = { kind: 'DOCUMENTS', rows: rowsOf([invoice()]) };
    await l.browser.post(l.at('/imports/commit'), payload, key).then(expectStatus(201));
    await l.browser.post(l.at('/imports/commit'), payload, key).then(expectStatus(201));
    expect(await count('financial_documents')).toBe(1);
  });

  it('salt okunur denetçi aktaramaz; finans personelinin aktardığı taslak kalır', async () => {
    const { browser: auditor } = await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR');
    expect((await run('preview', 'DOCUMENTS', [invoice()], auditor)).status).toBe(403);
    expect((await upload('Ad\nx', auditor)).status).toBe(403);
    const { browser: staff } = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    await run('commit', 'DOCUMENTS', [invoice()], staff).then(expectStatus(201));
    expect(await l.ledgerTotal('320')).toBe('0.0000');
  });

  it('izin verilen en büyük dosya tek seferde kaydedilir', async () => {
    const rows = Array.from({ length: MAX_IMPORT_ROWS }, (_, index) =>
      invoice({ documentNo: `B-${index}` }),
    );
    await run('commit', 'DOCUMENTS', rows).then(expectStatus(201));
    expect(await count('financial_documents')).toBe(MAX_IMPORT_ROWS);
  }, 60_000);
});
