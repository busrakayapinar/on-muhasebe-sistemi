import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { sameText } from '../../../common/crypto/tokens';
import {
  type BillingEvent,
  type BillingProvider,
  billingUnavailable,
  type CheckoutRequest,
} from './provider';

export interface IyzicoSettings {
  baseUrl: string;
  apiKey: string;
  secretKey: string;
  merchantId: string;
  /** Formun sonucu bu adrese döner. */
  callbackUrl: (agreementId: string) => string;
}

const TIMEOUT_MS = 10_000;
const reference = z.string().min(1).max(100);
const webhookSchema = z.object({
  iyziEventType: z.string().min(1).max(100),
  subscriptionReferenceCode: reference,
  orderReferenceCode: reference,
  customerReferenceCode: reference,
});
const EVENTS: Record<string, BillingEvent['type']> = {
  'subscription.order.success': 'PAYMENT_SUCCEEDED',
  'subscription.order.failure': 'PAYMENT_FAILED',
};
const checkoutSchema = z.object({
  status: z.literal('success'),
  token: reference,
  checkoutFormContent: z.string().min(1),
});
const resultSchema = z.object({
  status: z.literal('success'),
  data: z.object({ referenceCode: reference, subscriptionStatus: z.string() }).optional(),
});

/** iyzico abonelik API'si (docs.iyzico.com, IYZWSv2 kimlik doğrulaması ve X-IYZ-SIGNATURE-V3). */
export class IyzicoProvider implements BillingProvider {
  readonly name = 'iyzico';
  private readonly logger = new Logger(IyzicoProvider.name);

  constructor(
    private readonly settings: IyzicoSettings,
    private readonly request: typeof fetch = fetch,
  ) {}

  async startCheckout({ agreementId, planRef, email, customer }: CheckoutRequest) {
    if (!planRef) throw billingUnavailable();
    const body = await this.call('POST', '/v2/subscription/checkoutform/initialize', {
      locale: 'tr',
      conversationId: agreementId,
      callbackUrl: this.settings.callbackUrl(agreementId),
      pricingPlanReferenceCode: planRef,
      subscriptionInitialStatus: 'ACTIVE',
      customer: {
        name: customer.firstName,
        surname: customer.lastName,
        email,
        gsmNumber: customer.phone,
        identityNumber: customer.identityNumber,
        billingAddress: {
          address: customer.address,
          contactName: `${customer.firstName} ${customer.lastName}`,
          city: customer.city,
          country: 'Türkiye',
        },
      },
    });
    const { token, checkoutFormContent } = this.parse(checkoutSchema, body);
    return { token, html: checkoutFormContent };
  }

  async checkoutResult(token: string) {
    const path = `/v2/subscription/checkoutform/${encodeURIComponent(token)}`;
    const { data } = this.parse(resultSchema, await this.call('GET', path));
    return data?.subscriptionStatus === 'ACTIVE' ? { subscriptionRef: data.referenceCode } : null;
  }

  async cancel(subscriptionRef: string): Promise<void> {
    const path = `/v2/subscription/subscriptions/${encodeURIComponent(subscriptionRef)}/cancel`;
    this.parse(z.object({ status: z.literal('success') }), await this.call('POST', path, {}));
  }

  readWebhook(body: Buffer, headers: IncomingHttpHeaders): BillingEvent | 'invalid' | 'ignored' {
    let json: unknown;
    try {
      json = JSON.parse(body.toString('utf8'));
    } catch {
      return 'invalid';
    }
    const event = webhookSchema.safeParse(json);
    if (!event.success) return 'invalid';
    const {
      iyziEventType,
      subscriptionReferenceCode: subscriptionRef,
      orderReferenceCode: orderRef,
      customerReferenceCode,
    } = event.data;
    const { merchantId, secretKey } = this.settings;
    const expected = this.hmac(
      merchantId + secretKey + iyziEventType + subscriptionRef + orderRef + customerReferenceCode,
    );
    if (!sameText(headers['x-iyz-signature-v3'], expected)) return 'invalid';
    const type = EVENTS[iyziEventType];
    return type ? { type, subscriptionRef, orderRef } : 'ignored';
  }

  private hmac(text: string): string {
    return createHmac('sha256', this.settings.secretKey).update(text, 'utf8').digest('hex');
  }

  private async call(method: 'GET' | 'POST', path: string, payload?: object): Promise<unknown> {
    const { baseUrl, apiKey } = this.settings;
    const body = payload ? JSON.stringify(payload) : '';
    const random = `${Date.now()}${randomBytes(8).toString('hex')}`;
    const signature = this.hmac(random + path + body);
    const credentials = `apiKey:${apiKey}&randomKey:${random}&signature:${signature}`;
    try {
      const response = await this.request(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `IYZWSv2 ${Buffer.from(credentials).toString('base64')}`,
          'Content-Type': 'application/json',
          'x-iyzi-rnd': random,
        },
        ...(payload ? { body } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return await response.json();
    } catch (err) {
      this.logger.error({ err }, 'iyzico yanıt vermedi');
      throw billingUnavailable();
    }
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const result = schema.safeParse(body);
    if (result.success) return result.data;
    // Yanıt kişisel veri taşıyabilir; yalnızca sağlayıcının hata kodu loglanır.
    const errorCode = (body as { errorCode?: unknown } | null)?.errorCode;
    this.logger.error({ errorCode }, 'iyzico isteği kabul etmedi');
    throw billingUnavailable();
  }
}
