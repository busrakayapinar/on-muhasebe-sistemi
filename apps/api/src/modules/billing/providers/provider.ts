import type { CheckoutInput } from '@on-muhasebe/shared';
import type { IncomingHttpHeaders } from 'node:http';
import { AppException } from '../../../common/errors/app.exception';

export interface CheckoutRequest {
  agreementId: string;
  /** Sağlayıcıdaki fiyat planı. */
  planRef: string | null;
  email: string;
  customer: CheckoutInput;
}

/** Yalnızca sağlayıcının imzaladığı alanlar. İmzasız alana (zaman, olay kimliği) güvenilmez. */
export interface BillingEvent {
  type: 'PAYMENT_SUCCEEDED' | 'PAYMENT_FAILED';
  subscriptionRef: string;
  /** Tahsilatın kodu; aynı ödemenin bütün bildirimlerinde aynıdır. */
  orderRef: string;
}

/** Ödeme sağlayıcısı sınırı. Kart bilgisi hiçbir zaman bu uygulamadan geçmez. */
export interface BillingProvider {
  readonly name: 'fake' | 'iyzico';
  startCheckout(request: CheckoutRequest): Promise<{ token: string; html: string | null }>;
  /** Tamamlanan formun abonelik kodu; tamamlanmadıysa `null`. */
  checkoutResult(token: string): Promise<{ subscriptionRef: string } | null>;
  cancel(subscriptionRef: string): Promise<void>;
  /** İmza geçersizse `invalid`, bizi ilgilendirmeyen olaysa `ignored`. */
  readWebhook(body: Buffer, headers: IncomingHttpHeaders): BillingEvent | 'invalid' | 'ignored';
}

export const billingUnavailable = () =>
  new AppException(
    503,
    'BILLING_UNAVAILABLE',
    'Ödeme hizmetine şu anda ulaşılamıyor. Biraz sonra tekrar deneyin.',
  );
