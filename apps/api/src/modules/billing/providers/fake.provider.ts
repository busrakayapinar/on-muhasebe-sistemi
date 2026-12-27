import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { sameText } from '../../../common/crypto/tokens';
import type { BillingEvent, BillingProvider } from './provider';

export const FAKE_SIGNATURE_HEADER = 'x-test-signature';
const eventSchema = z
  .object({
    type: z.enum(['PAYMENT_SUCCEEDED', 'PAYMENT_FAILED']),
    subscriptionRef: z.string().uuid(),
    orderRef: z.string().uuid(),
  })
  .strict();

/** Yerel geliştirme ve testler için; para hareketi yoktur ve production'da açılamaz. */
export class FakeProvider implements BillingProvider {
  readonly name = 'fake';

  constructor(private readonly sign: (value: string) => string) {}

  startCheckout() {
    return Promise.resolve({ token: randomUUID(), html: null });
  }

  checkoutResult(token: string) {
    return Promise.resolve({ subscriptionRef: token });
  }

  cancel(): Promise<void> {
    return Promise.resolve();
  }

  /** Test ödemesi de gerçek bildirimle aynı yoldan, imzalı olarak geçer. */
  createWebhook(event: BillingEvent): { body: Buffer; headers: Record<string, string> } {
    const text = JSON.stringify(event);
    return { body: Buffer.from(text), headers: { [FAKE_SIGNATURE_HEADER]: this.sign(text) } };
  }

  readWebhook(body: Buffer, headers: Record<string, unknown>): BillingEvent | 'invalid' {
    const text = body.toString('utf8');
    if (!sameText(headers[FAKE_SIGNATURE_HEADER], this.sign(text))) return 'invalid';
    return eventSchema.parse(JSON.parse(text));
  }
}
