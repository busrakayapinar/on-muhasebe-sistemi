import { z } from 'zod';
import {
  CURRENCIES,
  type Currency,
  DOCUMENT_FILE_TYPES,
  ENTERABLE_DOCUMENT_TYPES,
  OCR_STATUSES,
} from './enums';
import { MAX_DOCUMENT_LINES } from './document';
import { cursorPageSchema, overrideReasonSchema } from './journal';
import { money, type MoneyInput } from './money';
import { isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
/** Python worker aynı sınırı uygular (`services/ocr-worker/app/document.py`). */
export const MAX_DOCUMENT_PAGES = 10;
/** Bunun altındaki alan kullanıcıya işaretlenir ve belge inceleme bekler (kural 04). */
export const MIN_CONFIDENCE = 0.85;
/** İmzalı yükleme ve görüntüleme adreslerinin ömrü. */
export const SIGNED_URL_SECONDS = 5 * 60;

// --- Yükleme ---
export const requestUploadSchema = z
  .object({
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.enum(DOCUMENT_FILE_TYPES),
    sizeBytes: z.number().int().positive(),
  })
  .strict();
export type RequestUploadInput = z.infer<typeof requestUploadSchema>;

export const uploadTicketSchema = z
  .object({ id: uuidSchema, uploadUrl: z.string().url() })
  .strict();
export type UploadTicket = z.infer<typeof uploadTicketSchema>;

export const contentUrlSchema = z.object({ url: z.string().url() }).strict();
export type ContentUrl = z.infer<typeof contentUrlSchema>;

// --- Worker'ın döndürdüğü sonuç. Belgeden okunan her değer güvenilmeyen metindir. ---
const confidenceSchema = z.number().min(0).max(1);
const candidate = (max: number) =>
  z.object({ value: z.string().max(max).nullable(), confidence: confidenceSchema }).strict();
const amount = moneyStringSchema.nullable();
const amountCandidate = z.object({ value: amount, confidence: confidenceSchema }).strict();

export const OCR_FIELDS = [
  'documentType',
  'supplierName',
  'supplierTaxId',
  'documentNo',
  'documentDate',
  'currency',
  'netTotal',
  'vatTotal',
  'payableTotal',
] as const;
export type OcrField = (typeof OCR_FIELDS)[number];

export const ocrResultSchema = z
  .object({
    pages: z.number().int().min(1).max(MAX_DOCUMENT_PAGES),
    /** Belgede tevkifat ifadesi geçiyor. */
    withholding: z.boolean(),
    fields: z
      .object({
        documentType: candidate(20),
        supplierName: candidate(200),
        supplierTaxId: candidate(11),
        documentNo: candidate(40),
        documentDate: candidate(10),
        currency: candidate(3),
        netTotal: amountCandidate,
        vatTotal: amountCandidate,
        payableTotal: amountCandidate,
      })
      .strict(),
    vatLines: z
      .array(
        z
          .object({
            rate: z.string().max(6),
            net: amount,
            vat: amount,
            confidence: confidenceSchema,
          })
          .strict(),
      )
      .max(10),
    lines: z
      .array(
        z
          .object({
            description: z.string().max(300),
            quantity: moneyStringSchema,
            unitPrice: moneyStringSchema,
            vatRate: z.string().max(6).nullable(),
            confidence: confidenceSchema,
          })
          .strict(),
      )
      .max(MAX_DOCUMENT_LINES),
  })
  .strict();
export type OcrResult = z.infer<typeof ocrResultSchema>;

// --- İnceleme formu. Yarım kalan inceleme de saklanabilsin diye alanlar boş olabilir. ---
const text = (max: number) => z.string().trim().max(max);
export const reviewLineSchema = z
  .object({
    description: text(300),
    accountId: text(36),
    quantity: text(20),
    unitPrice: text(20),
    /** `null`: KDV yok, gerekçe istenir. */
    taxCode: text(40).nullable(),
    vatExemptionReason: text(300),
  })
  .strict();
export const reviewFieldsSchema = z
  .object({
    documentType: z.enum(ENTERABLE_DOCUMENT_TYPES),
    supplierName: text(200),
    supplierTaxId: text(11),
    documentNo: text(40),
    documentDate: text(10),
    dueDate: text(10),
    counterpartyId: text(36),
    treasuryAccountId: text(36),
    currency: z.enum(CURRENCIES),
    pricesIncludeVat: z.boolean(),
    /** Belgenin üzerinde yazan toplam; satırlardan hesaplanan toplamla karşılaştırılır. */
    payableTotal: text(20),
    withholding: z.boolean(),
    lines: z.array(reviewLineSchema).min(1).max(MAX_DOCUMENT_LINES),
  })
  .strict();
export type ReviewFields = z.infer<typeof reviewFieldsSchema>;

export const blankReviewFields = (currency: Currency): ReviewFields => ({
  documentType: 'INVOICE',
  supplierName: '',
  supplierTaxId: '',
  documentNo: '',
  documentDate: '',
  dueDate: '',
  counterpartyId: '',
  treasuryAccountId: '',
  currency,
  pricesIncludeVat: false,
  payableTotal: '',
  withholding: false,
  lines: [
    {
      description: '',
      accountId: '',
      quantity: '1',
      unitPrice: '',
      taxCode: null,
      vatExemptionReason: '',
    },
  ],
});

/**
 * İnceleme formunu gider belgesine çevirir. Sonucu ekran da sunucu da `createDocumentSchema` ile
 * denetler. Yön sabittir: okunan taraf satıcıdır.
 */
export function reviewToDocument(fields: ReviewFields, overrideReason: string | null) {
  return {
    direction: 'INCOMING' as const,
    documentType: fields.documentType,
    documentNo: fields.documentNo || null,
    documentDate: fields.documentDate,
    dueDate: fields.dueDate || null,
    counterpartyId: fields.counterpartyId || null,
    treasuryAccountId: fields.treasuryAccountId || null,
    currency: fields.currency,
    pricesIncludeVat: fields.pricesIncludeVat,
    overrideReason,
    lines: fields.lines.map(({ vatExemptionReason, ...line }) => ({
      ...line,
      vatExemptionReason: line.taxCode === null ? vatExemptionReason : null,
    })),
  };
}

const asMoney = (value: string | null) =>
  value !== null && moneyStringSchema.safeParse(value).success ? money(value) : null;

/** Ara toplam + KDV = genel toplam. Eksik değer tutarlı sayılmaz. */
export function totalsAgree(net: string | null, vat: string | null, total: string | null): boolean {
  const [a, b, c] = [asMoney(net), asMoney(vat), asMoney(total)];
  return a !== null && b !== null && c !== null && a.plus(b).eq(c);
}

export function sameAmount(value: string, calculated: MoneyInput): boolean {
  return asMoney(value)?.eq(money(calculated)) ?? false;
}

/** Değişen alanların yolu, eski ve yeni değeri. Satır sayısı değişirse satır bütün olarak yazılır. */
export interface FieldChange {
  field: string;
  from: string | null;
  to: string | null;
}
export function reviewChanges(before: ReviewFields, after: ReviewFields): FieldChange[] {
  const flat = ({ lines, ...header }: ReviewFields) => {
    const entries: [string, unknown][] = Object.entries(header);
    lines.forEach((line, index) => {
      for (const [name, value] of Object.entries(line)) {
        entries.push([`lines.${index}.${name}`, value]);
      }
    });
    return new Map(entries.map(([key, value]) => [key, value === null ? null : String(value)]));
  };
  const [old, next] = [flat(before), flat(after)];
  return [...new Set([...old.keys(), ...next.keys()])]
    .map((field) => ({ field, from: old.get(field) ?? null, to: next.get(field) ?? null }))
    .filter(({ from, to }) => from !== to);
}

export const saveReviewSchema = z
  .object({ version: z.number().int().positive(), fields: reviewFieldsSchema })
  .strict();
export type SaveReviewInput = z.infer<typeof saveReviewSchema>;

export const approveReviewSchema = z
  .object({
    version: z.number().int().positive(),
    fields: reviewFieldsSchema,
    /** Kullanıcı mükerrer uyarısını görüp yine de kaydetmek istiyor. */
    acceptDuplicate: z.boolean().default(false),
    /** Belgede yazan toplam ile hesaplanan toplam arasındaki farkı kabul ediyor. */
    acceptDifference: z.boolean().default(false),
    overrideReason: overrideReasonSchema,
  })
  .strict();
export type ApproveReviewInput = z.infer<typeof approveReviewSchema>;

export const OCR_WARNINGS = [
  'LOW_CONFIDENCE',
  'TOTAL_MISMATCH',
  'WITHHOLDING',
  'OWN_DOCUMENT',
] as const;
export type OcrWarning = (typeof OCR_WARNINGS)[number];

const fileSummary = {
  id: uuidSchema,
  fileName: z.string(),
  mimeType: z.enum(DOCUMENT_FILE_TYPES),
  uploadedAt: z.string().datetime(),
  status: z.enum(OCR_STATUSES),
  supplierName: z.string(),
  documentNo: z.string(),
  documentDate: z.string(),
  payableTotal: z.string(),
  currency: z.enum(CURRENCIES),
  version: z.number().int(),
};
export const documentFileSummarySchema = z.object(fileSummary).strict();
export type DocumentFileSummary = z.infer<typeof documentFileSummarySchema>;

export const duplicateSchema = z
  .object({
    /** FILE: yüklenmiş başka dosya, DOCUMENT: kayıtlı belge. */
    kind: z.enum(['FILE', 'DOCUMENT']),
    id: uuidSchema,
    label: z.string(),
    date: isoDateSchema,
  })
  .strict();
export type Duplicate = z.infer<typeof duplicateSchema>;

export const documentFileSchema = z
  .object({
    ...fileSummary,
    fields: reviewFieldsSchema,
    /** OCR'ın ilk önerisi; değiştirilen alanın uyarısı bununla karşılaştırılıp kaldırılır. */
    suggested: reviewFieldsSchema.nullable(),
    /** Alan yolu → güven skoru. */
    confidences: z.record(z.string(), confidenceSchema),
    warnings: z.array(z.enum(OCR_WARNINGS)),
    duplicates: z.array(duplicateSchema),
    corrections: z.array(
      z
        .object({
          at: z.string().datetime(),
          by: uuidSchema,
          changes: z.array(
            z
              .object({ field: z.string(), from: z.string().nullable(), to: z.string().nullable() })
              .strict(),
          ),
        })
        .strict(),
    ),
    /** Onaylanınca oluşan gider belgesi. */
    documentId: uuidSchema.nullable(),
  })
  .strict();
export type DocumentFile = z.infer<typeof documentFileSchema>;

export const documentFileListSchema = z.object({
  data: z.array(documentFileSummarySchema),
  page: cursorPageSchema,
});
export type DocumentFileList = z.infer<typeof documentFileListSchema>;
export const documentFileQuerySchema = z
  .object({
    /** PENDING: henüz kaydedilmemiş bütün belgeler. */
    state: z.enum(['PENDING', 'APPROVED', 'DISCARDED']).default('PENDING'),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().max(500).optional(),
  })
  .strict();
export type DocumentFileQuery = z.infer<typeof documentFileQuerySchema>;
