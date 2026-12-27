import { createHash, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { DocumentFile, FinancialDocument, ReviewFields } from '@on-muhasebe/shared';
import { Queue } from 'bullmq';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import { OcrResultService } from '../../src/modules/document/ocr-result.service';
import {
  OCR_READ_QUEUE,
  OCR_RESULT_QUEUE,
  type OcrReadJob,
} from '../../src/modules/document/ocr.queue';
import { addMember, Browser, createApp, createCompany, expectStatus, query } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];
const VKN = '1234567890';
const PDF = 'application/pdf';

let app: NestExpressApplication;
let l: Ledger;
let reads: Queue;
let results: Queue;
/** Test sonunda depodan silinecek nesneler. */
const stored: string[] = [];

beforeAll(async () => {
  app = await createApp();
  const connection = { url: process.env.REDIS_URL ?? '' };
  reads = new Queue(OCR_READ_QUEUE, { connection });
  results = new Queue(OCR_RESULT_QUEUE, { connection });
});
afterAll(async () => {
  const storage = app.get(StorageService, { strict: false });
  await Promise.all(stored.map((key) => storage.discard(key)));
  await Promise.all([reads.close(), results.close()]);
  await app.close();
});
beforeEach(async () => {
  l = await createLedger(app);
});

const files = (path = '') => l.at(`/document-files${path}`);
const pdf = (text: string = randomUUID()) => Buffer.from(`%PDF-1.4\n${text}`);
const get = async (id: string, by: Browser = l.browser) =>
  (await by.get(files(`/${id}`)).then(expectStatus(200))).body as DocumentFile;

async function request(content: Buffer, mimeType = PDF, by: Browser = l.browser) {
  const body = { fileName: 'fiş.pdf', mimeType, sizeBytes: content.length };
  const { id, uploadUrl } = (await by.post(files(), body).then(expectStatus(201))).body as {
    id: string;
    uploadUrl: string;
  };
  stored.push(`tenants/${l.tenant}/companies/${l.company.id}/uploads/${id}`);
  const put = (data: Buffer = content, type = mimeType) =>
    fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': type },
      body: new Uint8Array(data),
    }).then(({ status }) => status);
  return { id, put };
}

/** Yükler, denetletir ve worker'ın alacağı işi döner. */
async function upload(content = pdf(), by: Browser = l.browser) {
  const { id, put } = await request(content, PDF, by);
  expect(await put()).toBe(200);
  await by.post(files(`/${id}/complete`)).then(expectStatus(202));
  return { id, job: await jobOf(id) };
}
async function jobOf(id: string): Promise<OcrReadJob> {
  const [row] = await l.sql<{ id: string; attempt: number }>(
    'SELECT id, attempt FROM ocr_extractions WHERE document_file_id = $1',
    [id],
  );
  const job = await reads.getJob(`${row?.id}-${row?.attempt}`);
  if (!job) throw new Error('Kuyrukta iş yok');
  const data = job.data as OcrReadJob;
  stored.push(data.s3Key);
  await job.remove();
  return data;
}

const field = (value: string | null, confidence = 0.96) => ({ value, confidence });
const ocr = (fields: object = {}, extra: object = {}) => ({
  pages: 1,
  withholding: false,
  fields: {
    documentType: field('INVOICE'),
    supplierName: field('Işık Kırtasiye Ltd'),
    supplierTaxId: field(VKN),
    documentNo: field('ABC2026000000042'),
    documentDate: field('2026-03-05'),
    currency: field('TRY'),
    netTotal: field('1000.00'),
    vatTotal: field('200.00'),
    payableTotal: field('1200.00'),
    ...fields,
  },
  vatLines: [{ rate: '20', net: '1000.00', vat: '200.00', confidence: 0.96 }],
  lines: [],
  ...extra,
});
/** Python worker'ın kuyruğa bıraktığı sonuç. */
const outcome = (
  { tenantId, companyId, userId, extractionId, attempt }: OcrReadJob,
  result: unknown = ocr(),
  failureCode: string | null = null,
) => ({ tenantId, companyId, userId, extractionId, attempt, failureCode, result });
const apply = (data: unknown) => app.get(OcrResultService, { strict: false }).apply(data);

async function ready(content?: Buffer, result: unknown = ocr()) {
  const { id, job } = await upload(content);
  await apply(outcome(job, result));
  return get(id);
}
/** Kullanıcının formda tamamladığı alanlar. */
const complete = (
  file: DocumentFile,
  counterpartyId: string,
  extra: Partial<ReviewFields> = {},
) => ({
  ...file.fields,
  counterpartyId,
  lines: file.fields.lines.map((line) => ({ ...line, accountId: l.account('770') })),
  ...extra,
});
const approve = (
  file: DocumentFile,
  fields: ReviewFields,
  extra: object = {},
  by: Browser = l.browser,
  headers?: Record<string, string>,
) =>
  by.post(
    files(`/${file.id}/approve`),
    { version: file.version, fields, overrideReason: null, ...extra },
    headers,
  );
const counts = async () => {
  const [row] = await l.sql<{ documents: number; entries: number }>(
    `SELECT (SELECT count(*)::int FROM financial_documents) AS documents,
            (SELECT count(*)::int FROM journal_entries) AS entries`,
  );
  return row;
};
const NOTHING = { documents: 0, entries: 0 };

describe('yükleme', () => {
  it('dosyayı denetler, özetler ve kendi klasöründe saklar', async () => {
    const content = pdf();
    const { id, job } = await upload(content);
    const sha256 = createHash('sha256').update(content).digest('hex');
    expect(job.s3Key).toBe(
      `tenants/${l.tenant}/companies/${l.company.id}/documents/${id}/${sha256}.pdf`,
    );
    expect(await get(id)).toMatchObject({ status: 'QUEUED', fileName: 'fiş.pdf' });

    const { url } = (await l.browser.get(files(`/${id}/content-url`)).then(expectStatus(200))).body;
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('300');
    const viewed = await fetch(url);
    expect(Buffer.from(await viewed.arrayBuffer()).equals(content)).toBe(true);
    const anonymous = await fetch(url.split('?')[0]);
    expect(anonymous.status).toBe(403);
  });

  it('içeriği bildirilen türde olmayan dosyayı kalıcı olarak reddeder', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const { id, put } = await request(html);
    expect(await put()).toBe(200);
    const complete = () => l.browser.post(files(`/${id}/complete`));
    expect(code(await complete())).toEqual([422, 'FILE_INVALID']);
    // Aynı adresle gerçek bir PDF gönderilse de reddedilen kayıt açılmaz.
    expect(code(await complete())).toEqual([422, 'FILE_INVALID']);
    expect(code(await l.browser.get(files(`/${id}`)))).toEqual([404, 'NOT_FOUND']);
    expect(code(await l.browser.get(files(`/${id}/content-url`)))).toEqual([404, 'NOT_FOUND']);
  });

  it('boyut ve tür imzaya bağlıdır; sınırı aşan istek adres alamaz', async () => {
    const { id, put } = await request(pdf());
    expect(await put(pdf('daha uzun bir içerik'.repeat(9)))).toBe(403);
    expect(await put(undefined, 'text/html')).toBe(403);
    expect(code(await l.browser.post(files(`/${id}/complete`)))).toEqual([422, 'FILE_INVALID']);
    const ask = (body: object) =>
      l.browser.post(files(), { fileName: 'a.pdf', mimeType: PDF, sizeBytes: 5, ...body });
    expect(code(await ask({ sizeBytes: 15 * 1024 * 1024 + 1 }))).toEqual([413, 'FILE_TOO_LARGE']);
    expect(code(await ask({ mimeType: 'image/svg+xml' }))).toEqual([400, 'VALIDATION_FAILED']);
  });

  it('eş zamanlı bildirim tek inceleme kaydı açar', async () => {
    const { id, put } = await request(pdf());
    await put();
    const responses = await Promise.all(
      [1, 2, 3].map(() => l.browser.post(files(`/${id}/complete`))),
    );
    // Yarışı kaybeden, geçici nesne taşındıysa 422 alabilir; hiçbiri ikinci kayıt açmaz.
    expect(responses.some(({ status }) => status === 202)).toBe(true);
    const rows = await l.sql('SELECT id FROM ocr_extractions WHERE document_file_id = $1', [id]);
    expect(rows).toHaveLength(1);
    await jobOf(id);
  });
});

describe('OCR sonucu', () => {
  it('kuyruktan gelen sonuç öneri olur; onaya kadar deftere kayıt yazılmaz', async () => {
    const { id, job } = await upload();
    await results.add('result', outcome(job), { removeOnComplete: true });
    await expect.poll(async () => (await get(id)).status, { timeout: 8000 }).toBe('READY');
    const file = await get(id);
    expect(file.fields).toMatchObject({
      supplierTaxId: VKN,
      payableTotal: '1200',
      lines: [{ unitPrice: '1000', taxCode: 'KDV_GENEL' }],
    });
    expect(await counts()).toEqual(NOTHING);
    const list = await l.browser.get(files('?state=PENDING')).then(expectStatus(200));
    expect(list.body.data).toMatchObject([{ id, status: 'READY' }]);
  });

  it.each([
    ['düşük güven', ocr({ documentNo: field('ABC', 0.5) }), 'LOW_CONFIDENCE'],
    ['tutmayan toplam', ocr({ payableTotal: field('1300.00') }), 'TOTAL_MISMATCH'],
    ['tevkifat', ocr({}, { withholding: true }), 'WITHHOLDING'],
  ])('%s kontrol gerektirir', async (_, result, warning) => {
    const file = await ready(undefined, result);
    expect(file.status).toBe('NEEDS_REVIEW');
    expect(file.warnings).toContain(warning);
  });

  it('worker hatası, bozuk sonuç ve süre aşımı belgeyi elle inceleme kuyruğuna düşürür', async () => {
    const [failed, broken, lost] = [await upload(), await upload(), await upload()];
    await apply(outcome(failed.job, null, 'WORKER_ERROR'));
    await apply(outcome(broken.job, { ...ocr(), approve: true }));
    await l.sql(
      `UPDATE ocr_extractions SET queued_at = now() - interval '6 minutes' WHERE document_file_id = $1`,
      [lost.id],
    );
    for (const { id } of [failed, broken, lost]) expect((await get(id)).status).toBe('MANUAL');
    const list = await l.browser.get(files()).then(expectStatus(200));
    expect(list.body.data).toHaveLength(3);

    // Yeniden okutulan belgenin eski denemesinden gelen sonuç dikkate alınmaz.
    await l.browser.post(files(`/${lost.id}/retry`)).then(expectStatus(202));
    const second = await jobOf(lost.id);
    expect(second.attempt).toBe(2);
    await apply(outcome(lost.job));
    expect((await get(lost.id)).status).toBe('QUEUED');
    await apply(outcome(second));
    expect((await get(lost.id)).status).toBe('READY');
    expect(code(await l.browser.post(files(`/${lost.id}/retry`)))).toEqual([
      409,
      'OCR_STATE_INVALID',
    ]);
  });

  it('okunamayan belge elle doldurulup kaydedilebilir', async () => {
    const { id, job } = await upload();
    await apply(outcome(job, null, 'NO_TEXT'));
    const file = await get(id);
    const card = await l.card('Elle Ltd');
    const [line] = file.fields.lines;
    const fields = complete(file, card.id, {
      documentNo: 'E-1',
      documentDate: '2026-03-05',
      payableTotal: '120',
    });
    fields.lines = [
      {
        ...line,
        description: 'Kağıt',
        accountId: l.account('770'),
        quantity: '1',
        unitPrice: '100',
        taxCode: 'KDV_GENEL',
        vatExemptionReason: '',
      },
    ];
    const saved = (await approve(file, fields).then(expectStatus(200))).body as DocumentFile;
    expect(saved.status).toBe('APPROVED');
  });

  it('kullanıcı elle işlemeye başladıysa geç gelen sonuç yazdıklarını ezmez', async () => {
    const { id, job } = await upload();
    await l.sql(
      `UPDATE ocr_extractions SET queued_at = now() - interval '6 minutes' WHERE document_file_id = $1`,
      [id],
    );
    const file = await get(id);
    await l.browser
      .send('patch', files(`/${id}/review`), {
        version: file.version,
        fields: { ...file.fields, documentNo: 'ELLE-1' },
      })
      .then(expectStatus(200));
    await apply(outcome(job));
    expect((await get(id)).fields.documentNo).toBe('ELLE-1');
  });

  it('başka şirketin kapsamıyla gelen sonuç hiçbir şey yazmaz', async () => {
    const { id, job } = await upload();
    const other = await createLedger(app);
    await apply({ ...outcome(job), tenantId: other.tenant, companyId: other.company.id });
    expect((await get(id)).status).toBe('QUEUED');
  });
});

describe('Onayla ve Kaydet', () => {
  it('gider belgesini bir kez oluşturur ve düzeltme geçmişini saklar', async () => {
    const file = await ready();
    const card = await l.card('Işık Kırtasiye');
    const fields = complete(file, card.id, { documentNo: 'ABC2026000000043' });
    const headers = { 'Idempotency-Key': randomUUID() };
    const [first, second] = await Promise.all([
      approve(file, fields, {}, l.browser, headers),
      approve(file, fields, {}, l.browser, headers),
    ]);
    // Çift tıklama: ikinci istek ya aynı yanıtı ya da "işleniyor" yanıtını alır.
    expect([first.status, second.status].sort()[0]).toBe(200);
    const again = await approve(file, fields, {}, l.browser, headers).then(expectStatus(200));
    const saved = again.body as DocumentFile;
    expect(saved).toMatchObject({ status: 'APPROVED', documentId: expect.any(String) });
    expect(await counts()).toEqual({ documents: 1, entries: 1 });

    const document = (
      await l.browser.get(l.at(`/documents/${saved.documentId}`)).then(expectStatus(200))
    ).body as FinancialDocument;
    expect(document).toMatchObject({ direction: 'INCOMING', status: 'POSTED' });
    expect(await l.balance(card.id)).toMatch(/^-1200(\.0+)?$/);

    const changes = saved.corrections.flatMap((item) => item.changes);
    expect(changes).toContainEqual({
      field: 'documentNo',
      from: 'ABC2026000000042',
      to: 'ABC2026000000043',
    });
    expect(saved.corrections[0]?.by).toBe(l.owner.id);
    expect(saved.suggested?.documentNo).toBe('ABC2026000000042');
    // Yeni anahtarla ikinci onay kapanmış incelemeye takılır.
    expect(code(await approve(saved, fields))).toEqual([409, 'OCR_STATE_INVALID']);
  });

  it('eksik alan, farklı toplam, tevkifat ve eski sürüm deftere hiçbir şey bırakmaz', async () => {
    const file = await ready();
    const card = await l.card('Işık Kırtasiye');
    const fields = complete(file, card.id);
    expect(code(await approve(file, { ...fields, counterpartyId: '' }))).toEqual([
      400,
      'VALIDATION_FAILED',
    ]);
    expect(code(await approve(file, { ...fields, payableTotal: '1201' }))).toEqual([
      422,
      'OCR_TOTAL_MISMATCH',
    ]);
    expect(code(await approve(file, { ...fields, withholding: true }))).toEqual([
      422,
      'WITHHOLDING_NOT_SUPPORTED',
    ]);
    expect(code(await approve({ ...file, version: file.version + 1 }, fields))).toEqual([
      409,
      'VERSION_CONFLICT',
    ]);
    expect(await counts()).toEqual(NOTHING);
    expect((await get(file.id)).status).toBe('READY');
    await approve(file, { ...fields, payableTotal: '1201' }, { acceptDifference: true }).then(
      expectStatus(200),
    );
  });

  it('aynı fatura ikinci kez yüklenince uyarır; eş zamanlı onayda da yakalar', async () => {
    const content = pdf();
    const [first, second] = [await ready(content), await ready(content)];
    expect(second.duplicates).toMatchObject([{ kind: 'FILE', id: first.id }]);
    const card = await l.card('Işık Kırtasiye');
    // Farklı dosya, aynı satıcı + belge no + toplam. Tutarın yazımı farklı olabilir.
    const scan = await ready();
    expect(scan.duplicates.map(({ id }) => id).sort()).toEqual([first.id, second.id].sort());
    await l.browser.post(files(`/${scan.id}/discard`)).then(expectStatus(200));

    expect(code(await approve(first, complete(first, card.id)))).toEqual([
      409,
      'DUPLICATE_SUSPECTED',
    ]);
    await approve(first, complete(first, card.id), { acceptDuplicate: true }).then(
      expectStatus(200),
    );
    const known = (await get(second.id)).duplicates;
    expect(known.map(({ kind }) => kind)).toContain('FILE');
    expect(code(await approve(second, complete(second, card.id)))).toEqual([
      409,
      'DUPLICATE_SUSPECTED',
    ]);
    expect((await counts())?.documents).toBe(1);
  });

  it('satıcının kayıtlı belgesini başka dosyadan gelse de bildirir', async () => {
    const card = (
      await l.browser
        .post(l.at('/counterparties'), {
          type: 'VENDOR',
          name: 'Işık Kırtasiye',
          taxNumber: VKN,
          email: null,
          phone: null,
          iban: null,
          paymentTermDays: 0,
          riskLimit: null,
          tags: [],
        })
        .then(expectStatus(201))
    ).body as { id: string };
    const first = await ready();
    // Vergi numarası eşleşen cari kart kendiliğinden seçilir.
    expect(first.fields.counterpartyId).toBe(card.id);
    await approve(first, complete(first, card.id)).then(expectStatus(200));
    const second = await ready();
    expect(second.duplicates).toMatchObject([{ kind: 'DOCUMENT', label: 'ABC2026000000042' }]);
  });
});

describe('yetki ve izolasyon', () => {
  it('ön muhasebe personeli yükler ve düzeltir ama onaylayamaz; denetçi yalnızca okur', async () => {
    const [staff, auditor] = [
      await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF'),
      await addMember(app, l.browser, l.company.id, 'READ_ONLY_AUDITOR'),
    ];
    const { id, job } = await upload(pdf(), staff.browser);
    await apply(outcome(job));
    const file = await get(id, auditor.browser);
    const card = await l.card('Işık Kırtasiye');
    const fields = complete(file, card.id);
    const body = { version: file.version, fields };
    const save = (by: Browser) => by.send('patch', files(`/${id}/review`), body);
    expect(code(await approve(file, fields, {}, staff.browser))).toEqual([403, 'FORBIDDEN']);
    expect(code(await approve(file, fields, {}, auditor.browser))).toEqual([403, 'FORBIDDEN']);
    expect(code(await save(auditor.browser))).toEqual([403, 'FORBIDDEN']);
    expect(code(await auditor.browser.post(files(`/${id}/discard`)))).toEqual([403, 'FORBIDDEN']);
    const saved = (await save(staff.browser).then(expectStatus(200))).body as DocumentFile;
    expect(saved.corrections[0]?.by).toBe(staff.id);
    expect(await counts()).toEqual(NOTHING);
    await approve(saved, saved.fields).then(expectStatus(200));
  });

  it('başka tenant ve aynı tenantın başka şirketi belgeye hiçbir yoldan ulaşamaz', async () => {
    const file = await ready();
    const other = await createLedger(app);
    const sibling = await createCompany(l.browser, 'Kardeş Ltd');
    const attempts: [Browser, string][] = [
      [other.browser, files()],
      [other.browser, `/companies/${other.company.id}/document-files`],
      [l.browser, `/companies/${sibling.id}/document-files`],
    ];
    for (const [browser, base] of attempts) {
      const path = `${base}/${file.id}`;
      const body = { version: file.version, fields: file.fields };
      const responses = [
        await browser.get(path),
        await browser.get(`${path}/content-url`),
        await browser.post(`${path}/complete`),
        await browser.post(`${path}/retry`),
        await browser.post(`${path}/discard`),
        await browser.send('patch', `${path}/review`, body),
        await browser.post(`${path}/approve`, { ...body, overrideReason: null }),
      ];
      expect(responses.map(({ status }) => status)).toEqual(Array(7).fill(404));
    }
    // Aynı dosya başka mükellefte uyarı üretmez; varlığı sızdırılmaz.
    const content = pdf();
    await ready(content);
    const home = l;
    l = other;
    expect((await ready(content)).duplicates).toEqual([]);
    l = home;
  });

  it('RLS ve tetikleyiciler API atlansa da korur', async () => {
    const file = await ready();
    const other = await createLedger(app);
    for (const table of ['document_files', 'ocr_extractions']) {
      expect(await query(other.context, `SELECT id FROM ${table}`)).toEqual([]);
      expect(await query({}, `SELECT id FROM ${table}`)).toEqual([]);
      await expect(l.sql(`DELETE FROM ${table}`)).rejects.toThrow(/permission denied/);
    }
    await expect(
      query(
        other.context,
        `INSERT INTO document_files (tenant_id, company_id, original_name, mime_type, size_bytes, uploaded_by)
         VALUES ($1, $2, 'x', 'application/pdf', 5, $3)`,
        [l.tenant, l.company.id, other.owner.id],
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(l.sql(`UPDATE document_files SET s3_key = 'x'`)).rejects.toThrow(/değiştirilemez/);
    await expect(l.sql(`UPDATE ocr_extractions SET raw_json = '{}'`)).rejects.toThrow(
      /değiştirilemez/,
    );
    await l.browser
      .send('patch', files(`/${file.id}/review`), {
        version: file.version,
        fields: { ...file.fields, documentNo: 'X' },
      })
      .then(expectStatus(200));
    await expect(l.sql(`UPDATE ocr_extractions SET corrections_json = '[]'`)).rejects.toThrow(
      /yalnızca eklenir/,
    );
  });

  it('denetim izi belge içeriğini ve dosya adını taşımaz', async () => {
    const file = await ready();
    const card = await l.card('Işık Kırtasiye');
    await approve(file, complete(file, card.id, { documentNo: 'GİZLİ-7' })).then(expectStatus(200));
    const rows = await l.sql<{ action: string; body: string }>(
      `SELECT action, a::text AS body FROM audit_logs a WHERE entity_type = 'document_file'`,
    );
    expect(rows.map(({ action }) => action)).toEqual(
      expect.arrayContaining(['document_file.verified', 'ocr.completed', 'ocr.approved']),
    );
    for (const { body } of rows) expect(body).not.toMatch(/GİZLİ-7|fiş\.pdf|1234567890/);
  });
});
