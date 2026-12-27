import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { TenantExportList } from '@on-muhasebe/shared';
import { getTableName } from 'drizzle-orm';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fromBuffer } from 'yauzl';
import { StorageService } from '../../src/infrastructure/storage/storage.service';
import {
  COMPANY_TABLES,
  EXCLUDED_TABLES,
  TENANT_TABLES,
} from '../../src/modules/tenant-export/tenant-export.tables';
import { TenantExportService } from '../../src/modules/tenant-export/tenant-export.service';
import { addMember, type Browser, createApp, createCompany, expectStatus, query } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];
let app: NestExpressApplication;
const stored: string[] = [];

beforeAll(async () => {
  app = await createApp();
});
afterAll(async () => {
  const storage = app.get(StorageService, { strict: false });
  await Promise.all(stored.map((key) => storage.discard(key)));
  await app.close();
});

function unzip(content: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    const files = new Map<string, Buffer>();
    fromBuffer(content, { lazyEntries: true }, (error, zip) => {
      if (error) {
        reject(error);
        return;
      }
      zip.on('entry', (entry) => {
        zip.openReadStream(entry, (failure, stream) => {
          if (failure) {
            reject(failure);
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.on('error', reject);
      zip.on('end', () => resolve(files));
      zip.readEntry();
    });
  });
}

const PDF = Buffer.from(`%PDF-1.4\n${randomUUID()}`);
async function upload(l: Ledger, fileName: string) {
  const { id, uploadUrl } = (
    await l.browser
      .post(l.at('/document-files'), {
        fileName,
        mimeType: 'application/pdf',
        sizeBytes: PDF.length,
      })
      .then(expectStatus(201))
  ).body;
  await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/pdf' },
    body: new Uint8Array(PDF),
  });
  await l.browser.post(l.at(`/document-files/${id}/complete`)).then(expectStatus(202));
  const [row] = await l.sql<{ s3_key: string }>('SELECT s3_key FROM document_files WHERE id = $1', [
    id,
  ]);
  if (row) stored.push(row.s3_key);
  return id as string;
}
const list = async (browser: Browser) =>
  ((await browser.get('/tenant-exports').then(expectStatus(200))).body as TenantExportList).data;
async function prepare(l: Ledger): Promise<string> {
  const { id } = (await l.browser.post('/tenant-exports').then(expectStatus(202))).body;
  await expect
    .poll(async () => (await list(l.browser))[0]?.status, { timeout: 15_000, interval: 200 })
    .toBe('READY');
  const [row] = await query<{ file_s3_key: string }>(
    { tenant: l.tenant },
    'SELECT file_s3_key FROM tenant_exports WHERE id = $1',
    [id],
  );
  if (row) stored.push(row.file_s3_key);
  return id as string;
}

describe('veri paketi', () => {
  it('yalnızca kendi hesabının bütün verisini, tutarı bozmadan ve sırsız verir', async () => {
    const [mine, other] = [await createLedger(app), await createLedger(app)];
    const amount = '12345678901234.56';
    for (const l of [mine, other]) {
      await l.posted([
        l.line('DEBIT', l.account('770'), l === mine ? amount : '77.77'),
        l.line('CREDIT', l.account('500'), l === mine ? amount : '77.77'),
      ]);
    }
    await other.card('Yabancı Cari');
    await mine.card('=HYPERLINK("http://x")');
    const second = await createCompany(mine.browser, '../../Kaçak: Ltd');
    const document = await upload(mine, 'fiş.pdf');

    const id = await prepare(mine);
    const { url } = (
      await mine.browser.post(`/tenant-exports/${id}/download`).then(expectStatus(200))
    ).body;
    const files = await unzip(Buffer.from(await (await fetch(url)).arrayBuffer()));
    const names = [...files.keys()];
    const folder = `sirketler/Defter Ltd_${mine.company.id.slice(0, 8)}`;

    // Yol, klasör dışına çıkmaz.
    expect(names.every((name) => !name.split('/').includes('..'))).toBe(true);
    expect(names.some((name) => name.includes(second.id.slice(0, 8)))).toBe(true);
    for (const table of COMPANY_TABLES.map(getTableName)) {
      expect(names).toContain(`${folder}/json/${table}.json`);
      expect(names).toContain(`${folder}/excel/${table}.xlsx`);
    }
    expect(names).not.toContain('eksik-belgeler.json');
    expect(files.get(`${folder}/belgeler/${document}_fiş.pdf`)?.equals(PDF)).toBe(true);

    const lines = JSON.parse(files.get(`${folder}/json/journal_lines.json`)?.toString() ?? '');
    expect(lines).toHaveLength(2);
    expect(lines.map(({ debit }: { debit: string }) => debit)).toContain(`${amount}00`);

    const text = names
      .filter((name) => name.endsWith('.json'))
      .map((name) => files.get(name)?.toString())
      .join('\n');
    expect(text).toContain('HYPERLINK');
    for (const foreign of [other.tenant, other.company.id, 'Yabancı Cari', '77.7700']) {
      expect(text).not.toContain(foreign);
    }
    expect(text).not.toMatch(/password_hash|mfa_|token_hash|s3_key|ip_hash|argon2/);
  });

  it('yalnızca sahibi hazırlar ve indirir; başka hesap 404 alır', async () => {
    const [mine, other] = [await createLedger(app), await createLedger(app)];
    const member = await addMember(app, mine.browser, mine.company.id, 'COMPANY_ADMIN');
    expect((await member.browser.post('/tenant-exports')).status).toBe(403);
    const id = await prepare(mine);
    expect((await other.browser.post(`/tenant-exports/${id}/download`)).status).toBe(404);
    expect(await list(other.browser)).toEqual([]);
    const actions = await query<{ action: string }>(
      { tenant: mine.tenant },
      `SELECT action FROM audit_logs WHERE entity_type = 'tenant_export' ORDER BY created_at`,
    );
    expect(actions.map(({ action }) => action)).toEqual([
      'tenant_export.requested',
      'tenant_export.generated',
    ]);

    await query(
      { tenant: mine.tenant },
      `UPDATE tenant_exports SET expires_at = now() - interval '1 second'`,
    );
    expect((await mine.browser.post(`/tenant-exports/${id}/download`)).status).toBe(404);
    expect((await list(mine.browser))[0]?.status).toBe('EXPIRED');
    const [{ user_id: userId = '' } = {}] = await query<{ user_id: string }>(
      { tenant: mine.tenant },
      'SELECT requested_by AS user_id FROM tenant_exports',
    );
    await app
      .get(TenantExportService, { strict: false })
      .purge({ tenantId: mine.tenant, userId, exportId: id });
    const key = stored.at(-1) ?? '';
    expect(await app.get(StorageService, { strict: false }).read(key)).toBeNull();
  });

  it('hazırlanan paket varken ikincisi başlamaz', async () => {
    const l = await createLedger(app);
    await query(
      { tenant: l.tenant },
      `INSERT INTO tenant_exports (tenant_id, requested_by)
       SELECT tenant_id, user_id FROM tenant_memberships`,
    );
    expect(code(await l.browser.post('/tenant-exports'))).toEqual([409, 'EXPORT_IN_PROGRESS']);
  });

  it('depo yazılamazsa paket başarısız olur, bağlantı ve süreç açık kalmaz', async () => {
    const l = await createLedger(app);
    const [row] = await query<{ id: string; requested_by: string }>(
      { tenant: l.tenant },
      `INSERT INTO tenant_exports (tenant_id, requested_by)
       SELECT tenant_id, user_id FROM tenant_memberships RETURNING id, requested_by`,
    );
    const service = app.get(TenantExportService, { strict: false });
    const storage = app.get(StorageService, { strict: false });
    const original = storage.writeStream.bind(storage);
    storage.writeStream = () => ({
      done: Promise.reject(new Error('depo kapalı')),
      abort: () => Promise.resolve(undefined),
    });
    try {
      await expect(
        service.generate(
          { tenantId: l.tenant, userId: row?.requested_by, exportId: row?.id },
          true,
        ),
      ).rejects.toThrow('depo kapalı');
    } finally {
      storage.writeStream = original;
    }
    expect((await list(l.browser))[0]?.status).toBe('FAILED');
  });

  it('hesaba bağlı her tablo ya pakettedir ya bilerek dışarıdadır', async () => {
    const rows = await query<{ name: string }>(
      {},
      `SELECT c.relname AS name FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
         AND NOT c.relispartition AND a.attname = 'tenant_id' AND NOT a.attisdropped`,
    );
    const known = [...COMPANY_TABLES, ...TENANT_TABLES].map((table) => getTableName(table));
    expect(rows.map(({ name }) => name).sort()).toEqual([...known, ...EXCLUDED_TABLES].sort());
  });
});
