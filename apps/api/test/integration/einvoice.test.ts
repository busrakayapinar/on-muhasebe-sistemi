import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { EInvoiceSubmission, FinancialDocument } from '@on-muhasebe/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { EInvoiceProviders } from '../../src/modules/einvoice/einvoice.providers';
import type { FakeEInvoiceProvider } from '../../src/modules/einvoice/providers/fake.provider';
import {
  type EInvoiceEvent,
  einvoiceUnavailable,
} from '../../src/modules/einvoice/providers/provider';
import { addMember, type Browser, createApp, expectStatus } from './harness';
import { createLedger, type Ledger } from './ledger-fixture';

const code = (response: Response) => [response.status, response.body.code];
let app: NestExpressApplication;
let provider: FakeEInvoiceProvider;
let l: Ledger;
let document: FinancialDocument;

beforeAll(async () => {
  app = await createApp();
  provider = app.get(EInvoiceProviders, { strict: false }).current as FakeEInvoiceProvider;
});
afterAll(() => app.close());
beforeEach(async () => {
  l = await createLedger(app);
  await l.sql(`UPDATE companies SET tax_number = '1234567890' WHERE id = $1`, [l.company.id]);
  document = await invoice('1111111111');
});

async function invoice(taxNumber: string | null, extra: object = {}): Promise<FinancialDocument> {
  const card = await l.card(`Alıcı ${randomUUID()}`);
  await l.sql('UPDATE counterparties SET tax_number = $1 WHERE id = $2', [taxNumber, card.id]);
  const response = await l.browser
    .post(l.at('/documents'), {
      direction: 'OUTGOING',
      documentType: 'INVOICE',
      documentNo: `F-${randomUUID().slice(0, 8)}`,
      documentDate: '2026-03-10',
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
    .then(expectStatus(201));
  return response.body as FinancialDocument;
}
const send = (documentId = document.id, by: Browser = l.browser) =>
  by.post(l.at('/einvoices'), { documentId, kind: 'EINVOICE' });
const list = async (): Promise<EInvoiceSubmission[]> =>
  (await l.browser.get(l.at('/einvoices')).then(expectStatus(200))).body.data;
const event = (ettn: string, status: EInvoiceEvent['status'], extra: object = {}) => ({
  ettn,
  eventRef: randomUUID(),
  status,
  failureCode: null,
  ...extra,
});
/** Entegratörün sunucusu gibi: oturum yok, Origin yok. */
function notify(data: EInvoiceEvent, signature?: string) {
  const { body, headers } = provider.createWebhook(data);
  return request(app.getHttpServer())
    .post('/api/v1/einvoice/webhooks/fake')
    .set({ 'Content-Type': 'application/json', ...headers })
    .set(signature ? { 'x-test-signature': signature } : {})
    .send(body);
}

it('onaylı satış faturasını gönderir; ikinci gönderim reddedilir', async () => {
  const { body } = await send().then(expectStatus(202));
  expect(body).toMatchObject({ documentId: document.id, status: 'SENT' });
  expect(provider.sent.at(-1)).toMatchObject({
    ettn: body.id,
    seller: { taxNumber: '1234567890' },
    buyer: { taxNumber: '1111111111' },
    payableTotal: '1200.0000',
  });
  expect(code(await send())).toEqual([409, 'EINVOICE_ALREADY_SENT']);
  expect(await list()).toHaveLength(1);
});

it('sağlayıcıya ulaşılamazsa kayıt kalır, tekrar aynı ETTN ile gönderilir', async () => {
  const failing = vi.spyOn(provider, 'send').mockRejectedValueOnce(einvoiceUnavailable());
  expect(code(await send())).toEqual([503, 'EINVOICE_UNAVAILABLE']);
  failing.mockRestore();
  const [waiting] = await list();
  expect(waiting?.status).toBe('QUEUED');
  expect((await send().then(expectStatus(202))).body).toMatchObject({
    id: waiting?.id,
    status: 'SENT',
  });
});

it('eş zamanlı iki istek tek gönderim kaydı oluşturur', async () => {
  await Promise.all([send(), send()]);
  expect(await list()).toHaveLength(1);
});

it('bildirimi bir kez işler; geç gelen durum sonucu değiştirmez', async () => {
  const { id } = (await send().then(expectStatus(202))).body;
  const accepted = event(id, 'ACCEPTED');
  expect((await notify(accepted)).status).toBe(200);
  expect((await notify(accepted)).status).toBe(200);
  expect((await notify(event(id, 'REJECTED', { failureCode: 'GEC' }))).status).toBe(200);
  expect(await list()).toMatchObject([{ status: 'ACCEPTED', failureCode: null }]);
  expect(await l.sql('SELECT id FROM einvoice_events')).toHaveLength(2);
});

it('reddedilen fatura yeni ETTN ile yeniden gönderilebilir', async () => {
  const { id } = (await send().then(expectStatus(202))).body;
  await notify(event(id, 'REJECTED', { failureCode: 'VKN' }));
  expect(await list()).toMatchObject([{ status: 'REJECTED', failureCode: 'VKN' }]);
  expect((await send().then(expectStatus(202))).body.id).not.toBe(id);
});

it('sahte imzayı, bilinmeyen belgeyi ve ayarsız sağlayıcıyı reddeder', async () => {
  const { id } = (await send().then(expectStatus(202))).body;
  const forged = await notify(event(id, 'ACCEPTED'), 'a'.repeat(64));
  expect(code(forged)).toEqual([401, 'WEBHOOK_SIGNATURE_INVALID']);
  expect((await notify(event(randomUUID(), 'ACCEPTED'))).status).toBe(404);
  expect((await l.browser.post('/einvoice/webhooks/baska', {})).status).toBe(404);
  expect(await list()).toMatchObject([{ status: 'SENT' }]);
});

it('gönderilemeyecek belgeyi gerekçesiyle reddeder', async () => {
  const noTax = await invoice(null);
  const purchase = await invoice('2222222222', {
    direction: 'INCOMING',
    lines: [
      {
        description: 'Kira',
        accountId: l.account('770'),
        quantity: '1',
        unitPrice: '10',
        taxCode: 'KDV_GENEL',
      },
    ],
  });
  for (const { id } of [noTax, purchase]) {
    expect(code(await send(id))).toEqual([422, 'EINVOICE_NOT_READY']);
  }
  expect(await list()).toEqual([]);
});

it('personel gönderemez; başka işletme görmez ve gönderemez', async () => {
  const staff = await addMember(app, l.browser, l.company.id, 'FINANCE_STAFF');
  expect((await send(document.id, staff.browser)).status).toBe(403);
  await send().then(expectStatus(202));
  const other = await createLedger(app);
  expect((await other.browser.get(l.at('/einvoices'))).status).toBe(404);
  const body = { documentId: document.id, kind: 'EINVOICE' };
  expect((await other.browser.post(other.at('/einvoices'), body)).status).toBe(404);
  expect(await other.sql('SELECT id FROM einvoice_submissions')).toEqual([]);
  expect(await other.sql('SELECT id FROM einvoice_events')).toEqual([]);
});
