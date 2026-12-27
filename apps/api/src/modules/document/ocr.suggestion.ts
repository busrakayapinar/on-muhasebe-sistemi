import {
  blankReviewFields,
  calculateDocument,
  CURRENCIES,
  type Currency,
  isoDateSchema,
  isValidTckn,
  isValidVkn,
  MIN_CONFIDENCE,
  money,
  type OcrField,
  type OcrResult,
  type OcrStatus,
  type ReviewFields,
  sameAmount,
  type TaxRate,
  totalsAgree,
} from '@on-muhasebe/shared';
import type { OcrSuggestion } from '../../infrastructure/database/schema';

/** Toplamları birbirini tutmayan belgede genel toplamın alabileceği en yüksek güven. */
const DOUBTFUL = 0.5;

interface Context {
  currency: Currency;
  /** Belge tarihinde geçerli KDV oranları. */
  rates: TaxRate[];
  /** Vergi numarası eşleşen etkin cari kart. */
  counterpartyId: string | null;
}
type Line = ReviewFields['lines'][number];

/** "1475.00" → "1475". Ekran da böyle yazar; değişmeyen tutar düzeltme sayılmaz. */
const plain = (value: string) => (/^\d+\.\d+$/.test(value) ? value.replace(/\.?0+$/, '') : value);

const isCurrency = (value: string): value is Currency =>
  (CURRENCIES as readonly string[]).includes(value);

/**
 * Worker'ın sonucunu inceleme formuna çevirir. Değerler belgeden gelen güvenilmeyen metindir:
 * yalnızca alanlara yazılır, hiçbir yerde komut veya sorgu olarak kullanılmaz.
 */
export function buildSuggestion(
  raw: OcrResult,
  context: Context,
): { suggestion: OcrSuggestion; overall: number; status: OcrStatus } {
  const confidences: Record<string, number> = {};
  /** Denetimi geçmeyen değer öneri olarak kalabilir ama güveni düşer; boş değerin güveni sıfırdır. */
  const take = (name: OcrField, valid: (value: string) => boolean = () => true): string => {
    const { value, confidence } = raw.fields[name];
    const text = value?.trim() ?? '';
    confidences[name] = text === '' ? 0 : valid(text) ? confidence : Math.min(confidence, 0.3);
    return text;
  };

  const documentDate = take('documentDate', (value) => isoDateSchema.safeParse(value).success);
  const currency = take('currency', isCurrency);
  const documentType = take('documentType', (value) => ['INVOICE', 'RECEIPT'].includes(value));
  const header = {
    documentType: documentType === 'RECEIPT' ? ('RECEIPT' as const) : ('INVOICE' as const),
    supplierName: take('supplierName'),
    supplierTaxId: take('supplierTaxId', (value) => isValidVkn(value) || isValidTckn(value)),
    documentNo: take('documentNo'),
    documentDate: isoDateSchema.safeParse(documentDate).success ? documentDate : '',
    currency: isCurrency(currency) ? currency : context.currency,
    payableTotal: plain(take('payableTotal')),
  };
  const { netTotal, vatTotal, payableTotal } = raw.fields;
  const consistent = totalsAgree(netTotal.value, vatTotal.value, payableTotal.value);
  if (!consistent) confidences.payableTotal = Math.min(confidences.payableTotal ?? 0, DOUBTFUL);

  const { lines, scores } = suggestLines(raw, context.rates);
  scores.forEach((score, index) => {
    confidences[`lines.${index}`] = score;
  });
  const overall = Math.min(...Object.values(confidences));
  const ready = overall >= MIN_CONFIDENCE && consistent && !raw.withholding;
  return {
    suggestion: {
      fields: {
        ...blankReviewFields(context.currency),
        ...header,
        counterpartyId: context.counterpartyId ?? '',
        withholding: raw.withholding,
        lines,
      },
      confidences,
    },
    overall,
    status: ready ? 'READY' : 'NEEDS_REVIEW',
  };
}

/**
 * Kalemler ancak belgenin toplamını tutturuyorsa kullanılır. Tutturmuyorsa KDV dökümünden oran
 * başına bir satır, o da yoksa tek satır önerilir.
 */
function suggestLines(raw: OcrResult, rates: TaxRate[]): { lines: Line[]; scores: number[] } {
  const find = (rate: string | null) =>
    rate !== null && /^\d{1,2}(\.\d+)?$/.test(rate)
      ? rates.find((item) => money(item.rate).eq(money(rate)))
      : undefined;
  const positive = (value: string | null): value is string =>
    value !== null && /^\d/.test(value) && money(value).gt(0);
  const line = (
    description: string,
    quantity: string,
    unitPrice: string,
    rate?: TaxRate,
  ): Line => ({
    description: description.slice(0, 300),
    accountId: '',
    quantity: plain(quantity),
    unitPrice: plain(unitPrice),
    taxCode: rate?.code ?? null,
    vatExemptionReason: '',
  });

  const usable =
    raw.lines.length > 0 &&
    raw.lines.every(
      ({ quantity, unitPrice, vatRate }) =>
        positive(quantity) && positive(unitPrice) && find(vatRate),
    );
  if (usable) {
    const { total } = calculateDocument(
      raw.lines.map((item) => ({ ...item, rate: find(item.vatRate)?.rate ?? null })),
      false,
    );
    if (sameAmount(raw.fields.payableTotal.value ?? '', total)) {
      return {
        lines: raw.lines.map((item) =>
          line(item.description, item.quantity, item.unitPrice, find(item.vatRate)),
        ),
        scores: raw.lines.map(({ confidence }) => confidence),
      };
    }
  }

  const name = raw.fields.supplierName.value?.trim() || 'Belge toplamı';
  const groups = raw.vatLines.filter(({ net }) => positive(net));
  if (groups.length > 0) {
    return {
      lines: groups.map(({ rate, net }) =>
        line(`${name.slice(0, 280)} – KDV %${rate}`, '1', net ?? '', find(rate)),
      ),
      // Oranı bulunamayan satır KDV'siz görünür; kullanıcı mutlaka bakmalı.
      scores: groups.map(({ rate, confidence }) => (find(rate) ? confidence : 0)),
    };
  }
  const net = raw.fields.netTotal.value;
  return { lines: [line(name, '1', positive(net) ? net : '')], scores: [0] };
}
