import type { IncomingHttpHeaders } from 'node:http';
import type { EInvoiceKind, EInvoiceProviderName } from '@on-muhasebe/shared';
import { AppException } from '../../../common/errors/app.exception';

export interface EInvoiceParty {
  name: string;
  taxNumber: string;
  taxOffice: string | null;
}

/** Entegratörden bağımsız belge. Tutarlar ondalıklı metindir; adaptör bunları UBL-TR'ye çevirir. */
export interface EInvoiceDraft {
  /** ETTN. Aynı değerle yeniden gönderim, entegratörde ikinci belge oluşturmamalıdır. */
  ettn: string;
  kind: EInvoiceKind;
  documentNo: string;
  issueDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: string;
  seller: EInvoiceParty;
  buyer: EInvoiceParty;
  lines: {
    description: string;
    quantity: string;
    unitPrice: string;
    netAmount: string;
    vatRate: string | null;
    vatAmount: string;
    vatExemptionReason: string | null;
  }[];
  netTotal: string;
  vatTotal: string;
  payableTotal: string;
}

/** Yalnızca sağlayıcının imzaladığı alanlar. */
export interface EInvoiceEvent {
  ettn: string;
  /** Aynı bildirimin tekrarında değişmeyen kod. */
  eventRef: string;
  status: 'SENT' | 'ACCEPTED' | 'REJECTED';
  failureCode: string | null;
}

/** Özel entegratör sınırı. Seçilen sağlayıcı bu arayüzü uygulayan tek bir sınıfla bağlanır. */
export interface EInvoiceProviderInterface {
  readonly name: Exclude<EInvoiceProviderName, 'disabled'>;
  /** Belgeyi teslim alır; sonuç bildirimle gelir. Ulaşılamazsa `einvoiceUnavailable` atar. */
  send(invoice: EInvoiceDraft): Promise<void>;
  /** İmza geçersizse `invalid`, bizi ilgilendirmeyen olaysa `ignored`. */
  readWebhook(body: Buffer, headers: IncomingHttpHeaders): EInvoiceEvent | 'invalid' | 'ignored';
}

export const einvoiceUnavailable = () =>
  new AppException(
    503,
    'EINVOICE_UNAVAILABLE',
    'e-Fatura hizmetine şu anda ulaşılamıyor. Biraz sonra tekrar deneyin.',
  );
