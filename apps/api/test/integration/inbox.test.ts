import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { InboxOverview } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import { OCR_READ_QUEUE } from '../../src/modules/document/ocr.queue';
import { signMail } from '../../src/modules/inbox/inbound-mail';
import { addMember, type Browser, createApp, endTrial, expectStatus } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const SIGNING = process.env.INBOX_WEBHOOK_SECRET ?? '';
let app: NestExpressApplication;
let l: Ledger;
let address: string;
let reads: Queue;
/** Test sonunda depodan silinecek nesneler. */
const stored = new Set<string>();

beforeAll(async () => {
  app = await createApp();
  reads = new Queue(OCR_READ_QUEUE, { connection: { url: process.env.REDIS_URL ?? '' } });
});
afterAll(async () => {
  const storage = app.get(StorageService, { strict: false });
  await Promise.all([...stored].map((key) => storage.discard(key)));
  await reads.close();
  await app.close();
});
beforeEach(async () => {
  l = await createLedger(app);
  address = await renew();
});

const renew = async (by: Browser = l.browser): Promise<string> =>
  (await by.post(l.at('/inbox/address')).then(expectStatus(201))).body.address;
const overview = async (by: Browser = l.browser): Promise<InboxOverview> =>
  (await by.get(l.at('/inbox')).then(expectStatus(200))).body;
const pdf = (text: string = randomUUID()) => Buffer.from(`%PDF-1.4\n${text}`);
const attachment = (content: Buffer, fileName = 'fatura.pdf') => ({
  fileName,
  contentBase64: content.toString('base64'),
});
const mail = (attachments: object[], extra: object = {}) => ({
  messageId: randomUUID(),
  recipient: address,
  sender: 'tedarikci@example.test',
  subject: 'Fatura',
  attachments,
  ...extra,
});
/** Posta sağlayıcısının sunucusu gibi: oturum yok, Origin yok. */
async function deliver(data: object, forge: { at?: number; signature?: string } = {}) {
  const body = JSON.stringify(data);
  const timestamp = String(forge.at ?? Math.floor(Date.now() / 1000));
  const response = await request(app.getHttpServer())
    .post('/api/v1/inbox/webhook')
    .set({
      'Content-Type': 'application/json',
      'x-inbox-timestamp': timestamp,
      'x-inbox-signature': forge.signature ?? signMail(SIGNING, timestamp, Buffer.from(body)),
    })
    .send(body);
  const files = await l.sql<{ s3_key: string | null }>('SELECT s3_key FROM document_files');
  files.forEach(({ s3_key: key }) => key && stored.add(key));
  return response;
}

describe('gelen e-posta', () => {
  it('eki belge incelemeye alır, okuma kuyruğuna koyar; deftere yazmaz', async () => {
    expect((await deliver(mail([attachment(pdf())]))).status).toBe(200);
    const [message] = (await overview()).messages;
    expect(message).toMatchObject({
      sender: 'tedarikci@example.test',
      attachments: [{ fileName: 'fatura.pdf', status: 'ACCEPTED', reason: null }],
    });
    const id = message?.attachments[0]?.documentFileId ?? '';
    await l.browser.get(l.at(`/document-files/${id}`)).then(expectStatus(200));
    const [extraction] = await l.sql<{ id: string; attempt: number }>(
      'SELECT id, attempt FROM ocr_extractions WHERE document_file_id = $1',
      [id],
    );
    const job = await reads.getJob(`${extraction?.id}-${extraction?.attempt}`);
    expect(job).toBeDefined();
    await job?.remove();
    expect(await l.sql('SELECT id FROM journal_entries')).toEqual([]);
  });

  it('aynı e-posta tekrar gelirse bir kez işlenir; aynı ek kopya sayılır', async () => {
    const content = pdf();
    const data = mail([attachment(content), attachment(content, 'kopya.pdf')]);
    await deliver(data);
    expect((await deliver(data)).status).toBe(200);
    await deliver(mail([attachment(content)]));
    const { messages } = await overview();
    expect(messages.map(({ attachments }) => attachments.map(({ status }) => status))).toEqual([
      ['DUPLICATE'],
      ['ACCEPTED', 'DUPLICATE'],
    ]);
    expect(await l.sql('SELECT id FROM document_files')).toHaveLength(1);
  });

  it('eş zamanlı aynı bildirim tek belge oluşturur', async () => {
    const data = mail([attachment(pdf())]);
    const statuses = (await Promise.all([deliver(data), deliver(data)])).map((r) => r.status);
    expect(statuses).toEqual([200, 200]);
    expect(await l.sql('SELECT id FROM document_files')).toHaveLength(1);
  });

  it('belge olmayan eki ve imza logosunu nedeniyle birlikte reddeder', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await deliver(mail([attachment(Buffer.from('MZ'), 'fatura.pdf'), attachment(png, 'logo.png')]));
    const [message] = (await overview()).messages;
    expect(message?.attachments.map(({ reason }) => reason)).toEqual(['INVALID_TYPE', 'TOO_SMALL']);
  });

  it('kota dolunca e-posta listelenir, eki kaydedilmez', async () => {
    await endTrial(l.tenant);
    await l.sql(
      `INSERT INTO usage_counters (tenant_id, month, ocr_count)
       VALUES ($1, date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul')::date, 50)`,
      [l.tenant],
    );
    await deliver(mail([attachment(pdf())]));
    const [message] = (await overview()).messages;
    expect(message?.attachments[0]).toMatchObject({ status: 'REJECTED', reason: 'QUOTA_EXCEEDED' });
    expect(await l.sql('SELECT id FROM document_files')).toEqual([]);
  });
});

describe('güvenlik', () => {
  it('imzasız, yanlış imzalı ve eski bildirimi reddeder', async () => {
    const data = mail([attachment(pdf())]);
    expect((await deliver(data, { signature: 'a'.repeat(64) })).status).toBe(401);
    const old = Math.floor(Date.now() / 1000) - 600;
    expect((await deliver(data, { at: old })).status).toBe(401);
    const bare = await request(app.getHttpServer()).post('/api/v1/inbox/webhook').send(data);
    expect(bare.status).toBe(401);
    expect((await overview()).messages).toEqual([]);
  });

  it('uydurma ve yenilenmiş eski adres hiçbir şirkete yazmaz', async () => {
    const old = address;
    address = await renew();
    expect(address).not.toBe(old);
    const forged = address.replace(/\+.{4}/, '+0000');
    for (const recipient of [old, forged]) {
      expect((await deliver(mail([attachment(pdf())], { recipient }))).status).toBe(200);
    }
    expect((await overview()).messages).toEqual([]);
    expect((await overview()).address).toBe(address);
  });

  it('adresi denetçi görmez, personel yenileyemez; adres denetim izine yazılmaz', async () => {
    const auditor = await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR');
    expect((await overview(auditor.browser)).address).toBeNull();
    const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
    expect((await staff.browser.post(l.at('/inbox/address'))).status).toBe(403);
    const logs = JSON.stringify(await l.sql('SELECT * FROM audit_logs'));
    expect(logs).toContain('inbox_address.created');
    expect(logs).not.toContain(address.slice(7, 27));
  });

  it('A şirketinin adresine gelen e-postayı B göremez', async () => {
    await deliver(mail([attachment(pdf())]));
    const other = await createLedger(app);
    expect((await other.browser.get(l.at('/inbox'))).status).toBe(404);
    const own = (await other.browser.get(other.at('/inbox')).then(expectStatus(200))).body;
    expect(own).toMatchObject({ address: null, messages: [] });
    for (const table of ['inbox_addresses', 'inbox_messages', 'inbox_attachments']) {
      expect(await other.sql(`SELECT id FROM ${table}`)).toEqual([]);
    }
  });
});
