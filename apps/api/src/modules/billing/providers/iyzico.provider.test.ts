import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { IyzicoProvider } from './iyzico.provider';

const settings = {
  baseUrl: 'https://sandbox-api.iyzipay.com',
  apiKey: 'deneme-anahtar',
  secretKey: 'deneme-gizli',
  merchantId: '42',
  callbackUrl: (id: string) => `https://ornek.test/${id}`,
};
const hmac = (text: string) =>
  createHmac('sha256', settings.secretKey).update(text, 'utf8').digest('hex');
const answer = (body: unknown) =>
  vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body))));

const payload = {
  iyziEventType: 'subscription.order.success',
  subscriptionReferenceCode: 'abonelik',
  orderReferenceCode: 'siparis',
  customerReferenceCode: 'musteri',
  iyziReferenceCode: 'imzasiz',
};
const sign = (body: typeof payload) =>
  hmac(
    `${settings.merchantId}${settings.secretKey}${body.iyziEventType}${body.subscriptionReferenceCode}${body.orderReferenceCode}${body.customerReferenceCode}`,
  );
const read = (body: unknown, signature?: string) =>
  new IyzicoProvider(settings).readWebhook(
    Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
    signature === undefined ? {} : { 'x-iyz-signature-v3': signature },
  );

describe('iyzico bildirimi', () => {
  it('imzalı başarı ve başarısızlığı okur', () => {
    const expected = { subscriptionRef: 'abonelik', orderRef: 'siparis' };
    expect(read(payload, sign(payload))).toEqual({ type: 'PAYMENT_SUCCEEDED', ...expected });
    const failed = { ...payload, iyziEventType: 'subscription.order.failure' };
    expect(read(failed, sign(failed))).toEqual({ type: 'PAYMENT_FAILED', ...expected });
  });

  it('imzasız, yanlış imzalı, değiştirilmiş veya bozuk bildirimi reddeder', () => {
    expect(read(payload)).toBe('invalid');
    expect(read(payload, 'a'.repeat(64))).toBe('invalid');
    expect(read({ ...payload, orderReferenceCode: 'baska' }, sign(payload))).toBe('invalid');
    expect(read('{bozuk', sign(payload))).toBe('invalid');
  });

  it('ilgisiz ama imzalı olayı yok sayar', () => {
    const other = { ...payload, iyziEventType: 'subscription.created' };
    expect(read(other, sign(other))).toBe('ignored');
  });
});

describe('iyzico isteği', () => {
  it('yolu ve gövdeyi IYZWSv2 ile imzalar', async () => {
    const request = answer({ status: 'success' });
    await new IyzicoProvider(settings, request).cancel('ref/1');
    const [url, init] = request.mock.calls[0] ?? [];
    const path = '/v2/subscription/subscriptions/ref%2F1/cancel';
    expect(url).toBe(settings.baseUrl + path);
    const headers = init?.headers as Record<string, string>;
    const random = headers['x-iyzi-rnd'] ?? '';
    const [scheme, encoded = ''] = (headers.Authorization ?? '').split(' ');
    expect(scheme).toBe('IYZWSv2');
    expect(Buffer.from(encoded, 'base64').toString()).toBe(
      `apiKey:${settings.apiKey}&randomKey:${random}&signature:${hmac(`${random}${path}{}`)}`,
    );
  });

  it('tamamlanmamış formu bağlamaz, reddi hata olarak döner', async () => {
    const pending = answer({
      status: 'success',
      data: { referenceCode: 'abonelik', subscriptionStatus: 'PENDING' },
    });
    expect(await new IyzicoProvider(settings, pending).checkoutResult('t')).toBeNull();
    const refused = new IyzicoProvider(settings, answer({ status: 'failure', errorCode: '1' }));
    await expect(refused.cancel('ref')).rejects.toMatchObject({ code: 'BILLING_UNAVAILABLE' });
  });
});
