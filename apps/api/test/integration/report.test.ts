import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type Counterparty,
  type FinancialDocument,
  type JournalEntry,
  type Report,
  type ReportExport,
  reportSchema,
  type TreasuryAccount,
} from '@on-muhasebe/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import { ReportExportService } from '../../src/modules/reporting/reports/report-export.service';
import {
  addMember,
  type Browser,
  createApp,
  createCompany,
  createOwner,
  expectStatus,
  query,
} from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

let app: NestExpressApplication;
let l: Ledger;
let card: Counterparty;
let bank: TreasuryAccount;

beforeAll(async () => {
  app = await createApp();
});
/** Test sonunda depodan silinecek dosyalar. */
const stored: string[] = [];
afterAll(async () => {
  const storage = app.get(StorageService, { strict: false });
  await Promise.all(stored.map((key) => storage.discard(key)));
  await app.close();
});
beforeEach(async () => {
  l = await createLedger(app);
  card = await l.card('Çınar Ltd');
  bank = await l.treasury('BANK');
});

let number = 0;
const document = async (direction: 'INCOMING' | 'OUTGOING', price: string, extra: object = {}) =>
  (
    await l.browser
      .post(l.at('/documents'), {
        direction,
        documentType: 'INVOICE',
        documentNo: `R-${(number += 1)}`,
        documentDate: '2026-03-10',
        counterpartyId: card.id,
        currency: 'TRY',
        pricesIncludeVat: false,
        lines: [
          {
            description: 'Danışmanlık',
            accountId: l.account(direction === 'OUTGOING' ? '600' : '770'),
            quantity: '1',
            unitPrice: price,
            taxCode: 'KDV_GENEL',
          },
        ],
        ...extra,
      })
      .then(expectStatus(201))
  ).body as FinancialDocument;
const collect = async (documentId: string, amount: string, transactionDate = '2026-03-15') =>
  (
    await l.browser
      .post(l.at('/payments'), {
        direction: 'COLLECTION',
        counterpartyId: card.id,
        treasuryAccountId: bank.id,
        amount,
        transactionDate,
        allocations: [{ documentId, amount }],
      })
      .then(expectStatus(201))
  ).body as JournalEntry;
const range = { dateFrom: '2026-01-01', dateTo: '2026-12-31' };
const ask = (type: string, extra: Record<string, string> = {}, by: Browser = l.browser) =>
  by.get(l.at(`/reports?${new URLSearchParams({ type, ...range, ...extra }).toString()}`));
const report = async (type: string, extra: Record<string, string> = {}): Promise<Report> =>
  reportSchema.parse((await ask(type, extra).then(expectStatus(200))).body);
/** İlk hücresi veya ikinci hücresi verilen satır. */
const row = ({ sections }: Report, section: number, label: string) =>
  sections[section]?.rows.find(({ cells }) => cells[0] === label || cells[1] === label)?.cells;
const last = ({ sections }: Report, section: number) => sections[section]?.rows.at(-1)?.cells;

describe('defterle mutabakat', () => {
  it('gelir-gider toplamları hesap bakiyeleriyle birebir örtüşür', async () => {
    await document('OUTGOING', '1000.55');
    await document('OUTGOING', '250', { documentDate: '2026-04-05' });
    const wrong = await document('INCOMING', '400');
    await l
      .reverse(wrong.journalEntryId, { transactionDate: '2026-04-20' })
      .then(expectStatus(201));
    await document('INCOMING', '333.33', { documentDate: '2026-05-01' });
    await l.draft([
      l.line('DEBIT', l.account('770'), '99'),
      l.line('CREDIT', bank.accountId, '99'),
    ]);

    const data = await report('INCOME_EXPENSE', { groupBy: 'QUARTER' });
    expect(data).toMatchObject({
      companyName: 'Defter Ltd',
      currency: 'TRY',
      filters: { groupBy: 'QUARTER' },
      draftCount: 1,
      ...range,
    });
    expect(row(data, 0, 'Toplam gelir')?.slice(2, 7)).toEqual([
      '1000.5500',
      '250.0000',
      '0.0000',
      '0.0000',
      '1250.5500',
    ]);
    expect(row(data, 0, 'Toplam gider')?.slice(2, 4)).toEqual(['400.0000', '-66.6700']);
    expect(row(data, 0, 'Toplam gelir')?.[6]).toBe((await l.ledgerTotal('600')).replace('-', ''));
    expect(row(data, 0, 'Toplam gider')?.[6]).toBe(await l.ledgerTotal('770'));
    expect(row(data, 0, 'Net sonuç')?.[6]).toBe('917.2200');

    const spending = await report('SPENDING');
    expect(last(spending, 0)?.[1]).toBe(await l.ledgerTotal('770'));
    expect(row(spending, 1, 'Çınar Ltd')).toEqual(['Çınar Ltd', '333.3300', '100.0']);
  });

  it('nakit akışı: dönem başı + giriş − çıkış, hesapların defter bakiyesidir', async () => {
    const cash = await l.treasury('CASH');
    const capital = [
      l.line('DEBIT', bank.accountId, '500'),
      l.line('CREDIT', l.account('500'), '500'),
    ];
    await l.posted(capital, { transactionDate: '2026-02-01' });
    const invoice = await document('OUTGOING', '1000');
    await collect(invoice.id, '700');
    await l.posted([
      l.line('DEBIT', l.account('770'), '120.40'),
      l.line('CREDIT', bank.accountId, '120.40'),
    ]);
    await l.browser
      .post(l.at('/treasury-transfers'), {
        fromId: bank.id,
        toId: cash.id,
        amount: '200',
        transactionDate: '2026-03-12',
      })
      .then(expectStatus(201));

    const data = await report('CASH_FLOW', { dateFrom: '2026-03-01', dateTo: '2026-03-31' });
    expect(row(data, 0, 'Dönem başı nakit')?.[1]).toBe('500.0000');
    expect(row(data, 0, 'Toplam giriş')?.[1]).toBe('700.0000');
    expect(row(data, 0, 'Toplam çıkış')?.[1]).toBe('120.4000');
    expect(row(data, 0, 'Dönem sonu nakit')?.[1]).toBe('1079.6000');
    const [ledger] = await l.sql<{ total: string }>(
      `SELECT sum(l.base_debit - l.base_credit)::text AS total FROM journal_lines l
       JOIN journal_entries e ON e.id = l.journal_entry_id AND e.status = 'POSTED'
       WHERE l.account_id IN (SELECT account_id FROM treasury_accounts)`,
    );
    expect(ledger?.total).toBe('1079.6000');
    expect(last(data, 1)?.[4]).toBe('1079.6000');
  });

  it('yaşlandırma sınır günlerini ayırır ve defter bakiyesine eşitlenir', async () => {
    // Bitiş 2026-12-31: vadeler sırasıyla +1, 0, 30, 31, 60, 61, 90 ve 91 gün.
    for (const [dueDate, price] of [
      ['2027-01-01', '1'],
      ['2026-12-31', '2'],
      ['2026-12-01', '4'],
      ['2026-11-30', '8'],
      ['2026-11-01', '16'],
      ['2026-10-31', '32'],
      ['2026-10-02', '64'],
      ['2026-10-01', '128'],
    ] as const) {
      await document('OUTGOING', String(Number(price) * 100), { dueDate });
    }
    const paid = await document('OUTGOING', '1000', { dueDate: '2026-12-31' });
    await collect(paid.id, '1200', '2026-12-30');
    await document('INCOMING', '50', { dueDate: '2026-12-31' });

    const data = await report('AGING');
    expect(row(data, 0, 'Çınar Ltd')).toEqual([
      'Çınar Ltd',
      '120.0000',
      '720.0000',
      '2880.0000',
      '11520.0000',
      '15360.0000',
      '30600.0000',
    ]);
    expect(row(data, 1, 'Çınar Ltd')?.[2]).toBe('60.0000');
    expect(row(data, 2, 'Çınar Ltd')).toEqual([
      'Çınar Ltd',
      '30600.0000',
      '60.0000',
      '0.0000',
      await l.balance(card.id),
    ]);
    // Tahsilattan önceki güne bakınca belge hâlâ açıktır.
    const before = await report('AGING', { dateTo: '2026-12-29' });
    expect(row(before, 0, 'Çınar Ltd')?.[6]).toBe('31800.0000');
  });

  it('KDV ön kontrol mahsup fişini saymaz, devreden KDV ile sonucu bulur', async () => {
    await l.posted(
      [l.line('DEBIT', l.account('190'), '30'), l.line('CREDIT', l.account('500'), '30')],
      { transactionDate: '2026-02-28' },
    );
    await document('OUTGOING', '1000');
    await document('INCOMING', '400');
    await l.posted(
      [
        l.line('DEBIT', l.account('391'), '200'),
        l.line('CREDIT', l.account('191'), '80'),
        l.line('CREDIT', l.account('190'), '30'),
        l.line('CREDIT', l.account('360'), '90'),
      ],
      { transactionDate: '2026-03-31' },
    );
    const data = await report('VAT_PRECHECK', { dateFrom: '2026-03-01', dateTo: '2026-03-31' });
    expect(data.notes[0]).toBe('Ön kontrol amaçlıdır, beyanname yerine geçmez.');
    expect(data.sections[0]?.rows.map(({ cells }) => cells)).toEqual([
      ['Hesaplanan KDV', '200.0000'],
      ['İndirilecek KDV', '80.0000'],
      ['Önceki dönemden devreden KDV', '30.0000'],
      ['Tahmini ödenecek KDV', '90.0000'],
    ]);
    expect(row(data, 1, '%20')).toEqual(['%20', '1000.0000', '200.0000']);

    await document('INCOMING', '5000', { documentDate: '2026-04-02' });
    const next = await report('VAT_PRECHECK', { dateFrom: '2026-04-01', dateTo: '2026-04-30' });
    expect(last(next, 0)).toEqual(['Tahmini devreden KDV', '1000.0000']);
  });
});

describe('dışa aktarma', () => {
  const request = (type: string, format: string, by: Browser = l.browser) =>
    by.post(l.at('/report-exports'), { type, format, ...range });
  const list = async () =>
    (await l.browser.get(l.at('/report-exports')).then(expectStatus(200))).body
      .data as ReportExport[];
  const ready = async (id: string): Promise<ReportExport> => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const found = (await list()).find((item) => item.id === id);
      if (found && found.status !== 'QUEUED') {
        const [file] = await l.sql<{ key: string | null }>(
          'SELECT file_s3_key AS key FROM report_snapshots WHERE id = $1',
          [id],
        );
        if (file?.key) stored.push(file.key);
        return found;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Rapor üretilmedi');
  };
  const make = async (type: string, format: string) => {
    const { id } = (await request(type, format).then(expectStatus(202))).body as { id: string };
    expect(await ready(id)).toMatchObject({ status: 'READY', failureCode: null });
    const { url } = (
      await l.browser.post(l.at(`/report-exports/${id}/download`)).then(expectStatus(200))
    ).body as { url: string };
    const response = await fetch(url);
    expect(response.headers.get('content-disposition')).toContain(`.${format}`);
    expect(stored.at(-1)).toContain(`tenants/${l.tenant}/companies/${l.company.id}/reports/${id}/`);
    return { id, content: Buffer.from(await response.arrayBuffer()) };
  };

  it('dört biçimi kuyrukta üretir ve her indirmeyi denetim izine yazar', async () => {
    await document('OUTGOING', '1000');
    const [pdf, xlsx, csv, xml] = [
      await make('INCOME_EXPENSE', 'pdf'),
      await make('VAT_PRECHECK', 'xlsx'),
      await make('LEDGER_DRAFT', 'csv'),
      await make('LEDGER_DRAFT', 'xml'),
    ];
    expect(pdf.content.subarray(0, 5).toString()).toBe('%PDF-');
    expect(xlsx.content.subarray(0, 2).toString()).toBe('PK');
    const { default: readExcel } = await import('read-excel-file/node');
    expect(JSON.stringify(await readExcel(xlsx.content))).toContain('beyanname yerine geçmez');
    expect(csv.content.toString('utf8').trim().split('\r\n')).toHaveLength(4);
    expect(xml.content.toString('utf8')).toContain('<accountCode>391</accountCode>');

    await l.browser.post(l.at(`/report-exports/${pdf.id}/download`)).then(expectStatus(200));
    const logs = await l.sql<{ action: string; total: string }>(
      `SELECT action, count(*) AS total FROM audit_logs WHERE entity_id = $1 GROUP BY action ORDER BY action`,
      [pdf.id],
    );
    expect(logs).toEqual([
      { action: 'report.downloaded', total: '2' },
      { action: 'report.export_requested', total: '1' },
      { action: 'report.generated', total: '1' },
    ]);
  });

  it('aynı istek kimliği ikinci dosya üretmez', async () => {
    const key = { 'Idempotency-Key': randomUUID() };
    const body = { type: 'AGING', format: 'xlsx', ...range };
    const first = await l.browser.post(l.at('/report-exports'), body, key);
    const second = await l.browser.post(l.at('/report-exports'), body, key);
    expect(second.body).toEqual(first.body);
    await ready(first.body.id);
    expect(await list()).toHaveLength(1);
  });

  it('finans personeli dışa aktaramaz, gelir-gider türlerini göremez', async () => {
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const { id } = (await request('AGING', 'pdf').then(expectStatus(202))).body as { id: string };
    await ready(id);
    for (const response of [
      await request('AGING', 'pdf', staff.browser),
      await staff.browser.get(l.at('/report-exports')),
      await staff.browser.post(l.at(`/report-exports/${id}/download`)),
      await ask('INCOME_EXPENSE', {}, staff.browser),
      await ask('SPENDING', {}, staff.browser),
      await ask('VAT_PRECHECK', {}, staff.browser),
      await ask('LEDGER_DRAFT', {}, staff.browser),
    ]) {
      expect(response.status).toBe(403);
    }
    await ask('AGING', {}, staff.browser).then(expectStatus(200));
    await ask('CASH_FLOW', {}, staff.browser).then(expectStatus(200));
  });

  it('başka işletme ve başka şirket rapora ulaşamaz', async () => {
    const { id } = (await request('AGING', 'pdf').then(expectStatus(202))).body as { id: string };
    await ready(id);
    const stranger = await createOwner(app);
    const theirs = await createCompany(stranger.browser);
    await ask('AGING', {}, stranger.browser).then(expectStatus(404));
    const sibling = await createCompany(l.browser, 'Kardeş Ltd');
    for (const [by, company] of [
      [stranger.browser, l.company.id],
      [stranger.browser, theirs.id],
      [l.browser, sibling.id],
    ] as const) {
      await by.post(`/companies/${company}/report-exports/${id}/download`).then(expectStatus(404));
    }
    expect(
      await query({ user: stranger.id, company: theirs.id }, 'SELECT id FROM report_snapshots'),
    ).toEqual([]);
    // Kapsamı uymayan iş başka şirketin kaydını bulamaz ve hiçbir şey yazmaz.
    await app
      .get(ReportExportService, { strict: false })
      .generate(
        { tenantId: l.tenant, companyId: sibling.id, userId: l.owner.id, snapshotId: id },
        true,
      );
  });

  it('sonuçlanan kayıt değiştirilemez ve silinemez', async () => {
    const { id } = (await request('AGING', 'pdf').then(expectStatus(202))).body as { id: string };
    await ready(id);
    await expect(
      l.sql(`UPDATE report_snapshots SET failure_code = 'X' WHERE id = $1`, [id]),
    ).rejects.toThrow();
    await expect(l.sql('DELETE FROM report_snapshots WHERE id = $1', [id])).rejects.toThrow();
  });
});
