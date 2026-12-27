import type { IncomingHttpHeaders } from 'node:http';
import { z } from 'zod';
import { sameText } from '../../../common/crypto/tokens';
import type { EInvoiceDraft, EInvoiceEvent, EInvoiceProviderInterface } from './provider';

const SIGNATURE_HEADER = 'x-test-signature';
const eventSchema = z
  .object({
    ettn: z.string().uuid(),
    eventRef: z.string().min(1).max(100),
    status: z.enum(['SENT', 'ACCEPTED', 'REJECTED']),
    failureCode: z
      .string()
      .regex(/^[A-Z0-9_]{1,40}$/)
      .nullable(),
  })
  .strict();

/** Yerel geliştirme ve testler için; hiçbir yere belge göndermez ve production'da açılamaz. */
export class FakeEInvoiceProvider implements EInvoiceProviderInterface {
  readonly name = 'fake';
  readonly sent: EInvoiceDraft[] = [];

  constructor(private readonly sign: (value: string) => string) {}

  send(invoice: EInvoiceDraft): Promise<void> {
    this.sent.push(invoice);
    if (this.sent.length > 100) this.sent.shift();
    return Promise.resolve();
  }

  createWebhook(event: EInvoiceEvent): { body: string; headers: Record<string, string> } {
    const body = JSON.stringify(event);
    return { body, headers: { [SIGNATURE_HEADER]: this.sign(body) } };
  }

  readWebhook(body: Buffer, headers: IncomingHttpHeaders): EInvoiceEvent | 'invalid' {
    const text = body.toString('utf8');
    if (!sameText(headers[SIGNATURE_HEADER], this.sign(text))) return 'invalid';
    return eventSchema.parse(JSON.parse(text));
  }
}
