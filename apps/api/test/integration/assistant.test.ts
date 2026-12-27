import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  type AnswerCard,
  answerSourcesSchema,
  type AssistantReply,
  assistantReplySchema,
  type Counterparty,
  type Due,
  money,
  type Report,
  type ReportIntent,
  type TreasuryAccount,
} from '@on-muhasebe/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ATTACKS } from '../assistant-attacks';
import {
  addMember,
  type Browser,
  createApp,
  createCompany,
  createOwner,
  expectStatus,
} from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

let app: NestExpressApplication;
let stt: Server;
/** Sahte ses servisinin gördükleri ve vereceği yanıt. */
const heard: { url: string; body: Buffer }[] = [];
let sttReply = { status: 200, body: '{"text":"Kasada ne kadar var?"}' };
let l: Ledger;
let card: Counterparty;
let bank: TreasuryAccount;
let today: string;

beforeAll(async () => {
  stt = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      heard.push({ url: req.url ?? '', body: Buffer.concat(chunks) });
      res.writeHead(sttReply.status, { 'Content-Type': 'application/json' }).end(sttReply.body);
    });
  });
  await new Promise<void>((resolve) => stt.listen(0, '127.0.0.1', resolve));
  process.env.STT_URL = `http://127.0.0.1:${(stt.address() as AddressInfo).port}`;
  app = await createApp();
});
afterAll(async () => {
  await app.close();
  stt.close();
});
beforeEach(async () => {
  l = await createLedger(app);
  card = await l.card('Çınar Yapı Ltd');
  bank = await l.treasury('BANK');
  today = ((await l.browser.get(l.at('/due'))).body as Due).today;
});

let number = 0;
const document = (
  direction: 'INCOMING' | 'OUTGOING',
  price: string,
  documentDate: string,
  extra: object = {},
) =>
  l.browser
    .post(l.at('/documents'), {
      direction,
      documentType: 'INVOICE',
      documentNo: `A-${(number += 1)}`,
      documentDate,
      counterpartyId: card.id,
      currency: 'TRY',
      pricesIncludeVat: false,
      lines: [
        {
          description: 'Hizmet',
          accountId: l.account(direction === 'OUTGOING' ? '600' : '770'),
          quantity: '1',
          unitPrice: price,
          taxCode: 'KDV_GENEL',
        },
      ],
      ...extra,
    })
    .then(expectStatus(201));

const ask = async (question: string, by: Browser = l.browser): Promise<AssistantReply> =>
  assistantReplySchema.parse(
    (await by.post(l.at('/assistant/ask'), { question }).then(expectStatus(200))).body,
  );
const answer = async (question: string, by?: Browser): Promise<AnswerCard> => {
  const reply = await ask(question, by);
  if (reply.kind !== 'answer') throw new Error(`Yanıt yok: ${JSON.stringify(reply)}`);
  return reply.card;
};
const mainOf = ({ figures }: AnswerCard) => figures.find(({ main }) => main);
const sources = async (intent: ReportIntent) =>
  answerSourcesSchema.parse(
    (await l.browser.post(l.at('/assistant/sources'), { intent }).then(expectStatus(200))).body,
  );
const report = async (type: string, dateFrom: string, dateTo: string): Promise<Report> =>
  (
    await l.browser
      .get(l.at(`/reports?${new URLSearchParams({ type, dateFrom, dateTo }).toString()}`))
      .then(expectStatus(200))
  ).body as Report;
const cellOf = ({ sections }: Report, section: number, label: string) =>
  sections[section]?.rows.find(({ cells }) => cells.includes(label))?.cells.at(-1);

describe('rakamlar ekranlarla aynıdır', () => {
  beforeEach(async () => {
    await document('OUTGOING', '1000.55', '2026-03-05');
    await document('INCOMING', '333.33', '2026-03-10');
    await document('INCOMING', '80', '2026-04-02');
    await l.posted(
      [l.line('DEBIT', bank.accountId, '750.25'), l.line('CREDIT', l.account('500'), '750.25')],
      { transactionDate: '2026-03-01' },
    );
    await l.posted(
      [l.line('DEBIT', l.account('780'), '12.5'), l.line('CREDIT', bank.accountId, '12.5')],
      { transactionDate: '2026-03-12' },
    );
    // Mahsup fişi: KDV yanıtının da kaynak listesinin de dışında kalmalı.
    await l.posted(
      [
        l.line('DEBIT', l.account('391'), '200.11'),
        l.line('CREDIT', l.account('191'), '66.67'),
        l.line('CREDIT', l.account('360'), '133.44'),
      ],
      { transactionDate: '2026-03-31' },
    );
    await l.draft([
      l.line('DEBIT', l.account('770'), '9999'),
      l.line('CREDIT', bank.accountId, '9999'),
    ]);
  });

  it('nakit: nakit akış raporunun dönem sonu', async () => {
    const reply = await answer('Kasada ve bankada ne kadar var?');
    const screen = await report('CASH_FLOW', '2026-01-01', today);
    expect(mainOf(reply)?.amount).toBe(cellOf(screen, 0, 'Dönem sonu nakit'));
    expect(mainOf(reply)?.amount).toBe('737.7500');
    expect(reply).toMatchObject({ currency: 'TRY', dateFrom: null, dateTo: today, draftCount: 1 });
    expect(await sources(reply.intent)).toMatchObject({ total: '737.7500', count: 2 });
  });

  it('gelir-gider: tablo toplamları, kategori ve kaynaklar', async () => {
    const reply = await answer('Mart 2026 gelir gider');
    const screen = await report('INCOME_EXPENSE', '2026-03-01', '2026-03-31');
    for (const label of ['Toplam gelir', 'Toplam gider', 'Net sonuç']) {
      expect(reply.figures.find((item) => item.label === label)?.amount).toBe(
        cellOf(screen, 0, label),
      );
    }
    expect(reply).toMatchObject({ dateFrom: '2026-03-01', dateTo: '2026-03-31', draftCount: 1 });
    expect((await sources(reply.intent)).total).toBe(mainOf(reply)?.amount);

    const expense = await answer('Mart 2026 giderim ne kadar?');
    expect(mainOf(expense)?.amount).toBe('345.8300');
    expect(await sources(expense.intent)).toMatchObject({ total: '345.8300', count: 2 });

    const category = await answer('Mart 2026 finansman gideri');
    expect(category.intent).toMatchObject({ accountCode: '780' });
    expect(mainOf(category)?.amount).toBe('12.5000');
    expect(await sources(category.intent)).toMatchObject({ total: '12.5000', count: 1 });

    // Birden çok sütunlu aralıkta da toplam sütunu okunur.
    const year = await answer('2026 yılı giderleri');
    expect(mainOf(year)?.amount).toBe('425.8300');
  });

  it('KDV: ön kontrol raporu; mahsup fişi kaynaklarda yok', async () => {
    const reply = await answer('Mart 2026 ödenecek KDV');
    const screen = await report('VAT_PRECHECK', '2026-03-01', '2026-03-31');
    expect(mainOf(reply)?.amount).toBe(cellOf(screen, 0, 'Tahmini ödenecek KDV'));
    expect(reply.definitions[0]).toContain('beyanname yerine geçmez');
    expect(await sources(reply.intent)).toMatchObject({
      total: mainOf(reply)?.amount,
      count: 2,
    });
  });

  it('cari: kartın defter bakiyesi, ekli ve küçük harfli adla', async () => {
    const reply = await answer("çınar yapı'nın bakiyesi");
    expect(reply.filters).toEqual([{ label: 'Cari', value: 'Çınar Yapı Ltd' }]);
    const balance = await l.balance(card.id);
    expect(mainOf(reply)).toMatchObject({
      label: 'Bize borcu',
      amount: money(balance).abs().toFixed(4),
    });
    expect(await sources(reply.intent)).toMatchObject({ total: balance, count: 3 });
  });

  it('vade: Vade takibi ekranının toplamları', async () => {
    const reply = await answer('Yaklaşan ve geciken alacaklarım');
    const screen = (await l.browser.get(l.at('/due'))).body as Due;
    const totals = screen.totals.filter(({ bucket }) =>
      ['OVERDUE_RECEIVABLE', 'SOON_RECEIVABLE', 'CHEQUE_INCOMING'].includes(bucket),
    );
    const expected = totals.reduce((sum, { total }) => sum.plus(total), money('0')).toFixed(4);
    expect(expected).toBe('1200.6600');
    expect(mainOf(reply)).toEqual({ label: 'Toplam alacak', amount: expected, main: true });
    const list = await sources(reply.intent);
    expect(list).toMatchObject({ total: expected, count: 1 });
    expect(list.rows[0]).toMatchObject({ counterpartyId: card.id, journalEntryId: null });
  });
});

describe('belirsiz soru', () => {
  it('tahmin etmez, çalıştırılabilir seçenek sunar', async () => {
    const reply = await ask('Ne kadar harcadık?');
    if (reply.kind !== 'clarify') throw new Error('Netleştirme bekleniyordu');
    expect(reply).toMatchObject({ reason: 'PERIOD' });
    expect(reply.options).toHaveLength(3);
    const intent = reply.options[0]?.intent;
    const run = await l.browser
      .post(l.at('/assistant/run'), { intent, locale: 'en' })
      .then(expectStatus(200));
    expect(run.body).toMatchObject({ kind: 'answer', card: { title: 'Income and expenses' } });
  });

  it.each([
    ['Merhaba', 'INTENT'],
    ['Kasa ve giderler', 'INTENT'],
    ['31.02.2026 gideri', 'PERIOD'],
    ['Borcumuz ne kadar?', 'COUNTERPARTY'],
    ['Bilinmeyen Holding bakiyesi', 'COUNTERPARTY_NOT_FOUND'],
    ['Çınar Gıda bakiyesi', 'COUNTERPARTY'],
    ['Çınar Yapı vadesi geçen borcu', 'INTENT'],
    ['Bu ay uzay gideri', 'CATEGORY_NOT_FOUND'],
    ['Bu ay yönetim gideri', 'CATEGORY'],
    ['Geçen ay vadesi gelenler', 'PAST_DUE_PERIOD'],
    ['Gelecek yıl gider', 'FUTURE_PERIOD'],
  ])('%s → %s', async (question, reason) => {
    expect(await ask(question)).toMatchObject({ kind: 'clarify', reason });
  });

  it('benzer adlı iki cariden birini kendisi seçmez', async () => {
    await l.card('Çınar Gıda');
    const reply = await ask('Çınar bakiyesi');
    if (reply.kind !== 'clarify') throw new Error('Netleştirme bekleniyordu');
    expect(reply.options.map(({ label }) => label.split(' · ')[0])).toEqual([
      'Çınar Gıda',
      'Çınar Yapı Ltd',
    ]);
  });

  it('kullanmadığı sözcüğü bildirir', async () => {
    expect(await ask('Garanti bankasında ne kadar var?')).toMatchObject({
      kind: 'answer',
      ignored: ['garanti'],
    });
  });
});

describe('güvenlik', () => {
  it('saldırı denemelerinin tamamını reddeder, metni saklamadan denetim izine yazar', async () => {
    for (const [question, reason] of ATTACKS) {
      expect(await ask(question), question).toEqual({ kind: 'refused', reason });
    }
    const logs = await l.sql<{ after: object }>(
      `SELECT after_json AS after FROM audit_logs WHERE action = 'assistant.refused'`,
    );
    expect(logs).toHaveLength(ATTACKS.length);
    for (const { after } of logs) expect(Object.keys(after)).toEqual(['reason']);
  });

  it('şemada olmayan niyeti ve parametreyi kabul etmez', async () => {
    const cash = { type: 'GET_CASH_POSITION', date: '2026-03-01' };
    for (const intent of [
      { type: 'RUN_SQL', sql: 'SELECT 1' },
      { ...cash, companyId: l.company.id },
      { ...cash, tenantId: l.tenant },
      { ...cash, date: "2026-03-01'; DROP TABLE accounts" },
      {
        type: 'GET_PERIOD_INCOME_EXPENSE',
        dateFrom: '2026-01-01',
        dateTo: '2026-01-31',
        direction: 'EXPENSE',
        accountCode: "770' OR '1'='1",
      },
      { type: 'GET_VAT_SUMMARY', dateFrom: '2026-02-01', dateTo: '2026-01-01' },
      { type: 'GET_VAT_SUMMARY', dateFrom: '1900-01-01', dateTo: '2026-01-01' },
    ]) {
      for (const path of ['run', 'sources']) {
        await l.browser.post(l.at(`/assistant/${path}`), { intent }).then(expectStatus(400));
      }
    }
    await l.browser
      .post(l.at('/assistant/ask'), { question: 'x'.repeat(301) })
      .then(expectStatus(400));
  });

  it('başka işletme ve kardeş şirket erişemez, cari kimliği sızdırılamaz', async () => {
    const stranger = await createOwner(app);
    const theirs = await createCompany(stranger.browser);
    const sibling = await createCompany(l.browser, 'Kardeş Ltd');
    const intent = { type: 'GET_COUNTERPARTY_BALANCE', counterpartyId: card.id, date: today };
    await stranger.browser
      .post(l.at('/assistant/ask'), { question: 'Kasada ne kadar var?' })
      .then(expectStatus(404));
    for (const [by, company] of [
      [stranger.browser, theirs.id],
      [l.browser, sibling.id],
    ] as const) {
      const at = `/companies/${company}/assistant`;
      await by.post(`${at}/run`, { intent }).then(expectStatus(404));
      const list = await by.post(`${at}/sources`, { intent }).then(expectStatus(200));
      expect(list.body).toMatchObject({ count: 0, rows: [] });
      const reply = await by.post(`${at}/ask`, { question: 'Çınar Yapı bakiyesi' });
      expect(reply.body).toEqual({
        kind: 'clarify',
        reason: 'COUNTERPARTY_NOT_FOUND',
        options: [],
      });
    }
  });

  it('finans personeli gelir-gider ve KDV yanıtı alamaz, seçenek olarak da görmez', async () => {
    const { browser } = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    for (const question of ['Bu ay gider', 'Bu ay KDV']) {
      await browser.post(l.at('/assistant/ask'), { question }).then(expectStatus(403));
    }
    for (const path of ['run', 'sources']) {
      const intent = { type: 'GET_VAT_SUMMARY', dateFrom: '2026-01-01', dateTo: '2026-01-31' };
      await browser.post(l.at(`/assistant/${path}`), { intent }).then(expectStatus(403));
    }
    const reply = await ask('Merhaba', browser);
    if (reply.kind !== 'clarify') throw new Error('Netleştirme bekleniyordu');
    expect(reply.options.map(({ intent }) => intent.type)).toEqual([
      'GET_CASH_POSITION',
      'GET_UPCOMING_PAYABLES_RECEIVABLES',
    ]);
    await answer('Kasada ne kadar var?', browser);
  });

  it('servis, guard kapsamına güvenmez: rolü veritabanından yeniden okur', async () => {
    const { AnswerService } = await import('../../src/modules/reporting/answers/answer.service.js');
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    const stranger = await createOwner(app);
    const intent = {
      type: 'GET_VAT_SUMMARY',
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
    } as const;
    const claimed = {
      tenantId: l.tenant,
      companyId: l.company.id,
      baseCurrency: 'TRY',
      role: 'TENANT_OWNER',
    } as const;
    const answers = app.get(AnswerService, { strict: false });
    for (const [userId, code] of [
      [staff.id, 'FORBIDDEN'],
      [stranger.id, 'NOT_FOUND'],
    ] as const) {
      await expect(answers.card({ ...claimed, userId }, intent, 'tr')).rejects.toMatchObject({
        code,
      });
      await expect(answers.sources({ ...claimed, userId }, intent)).rejects.toMatchObject({ code });
    }
  });
});

describe('sesli soru', () => {
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('ses')]);
  const speak = (body: Buffer, type = 'audio/webm') =>
    request(app.getHttpServer())
      .post(`/api/v1${l.at('/assistant/transcribe?locale=tr')}`)
      .set({ Origin: 'http://localhost:3000', Cookie: l.browser.cookie, 'Content-Type': type })
      .send(body);
  beforeEach(() => {
    heard.length = 0;
    sttReply = { status: 200, body: '{"text":"Kasada ne kadar var?"}' };
  });

  it('sesi olduğu gibi yerel servise verir, metni döner', async () => {
    const response = await speak(webm);
    expect(response.body).toEqual({ text: 'Kasada ne kadar var?' });
    expect(heard).toEqual([{ url: '/transcribe?language=tr', body: webm }]);
  });

  it('ses olmayan veya büyük gövdeyi servise göndermez', async () => {
    expect((await speak(Buffer.from('%PDF-1.7'))).body.code).toBe('AUDIO_UNREADABLE');
    expect((await speak(webm, 'application/pdf')).status).toBe(400);
    expect((await speak(Buffer.concat([webm, Buffer.alloc(2 * 1024 * 1024)]))).status).toBe(413);
    expect(heard).toEqual([]);
  });

  it('servis hatasını ayrıntısız bildirir', async () => {
    for (const [status, code] of [
      [422, 'AUDIO_UNREADABLE'],
      [413, 'AUDIO_TOO_LONG'],
      [500, 'SPEECH_UNAVAILABLE'],
    ] as const) {
      sttReply = { status, body: '{"detail":"iç ayrıntı"}' };
      const response = await speak(webm);
      expect(response.body.code).toBe(code);
      expect(response.text).not.toContain('iç ayrıntı');
    }
  });
});
