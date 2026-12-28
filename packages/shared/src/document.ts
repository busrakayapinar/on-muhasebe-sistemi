import { z } from 'zod';
import {
  type AccountType,
  CURRENCIES,
  DOCUMENT_DIRECTIONS,
  type DocumentDirection,
  ENTERABLE_DOCUMENT_TYPES,
  PAYMENT_DIRECTIONS,
} from './enums';
import {
  cursorPageSchema,
  DISPLAY_ENTRY_STATUSES,
  overrideReasonSchema,
  positiveAmountSchema,
} from './journal';
import { percentStringSchema } from './master-data';
import { money, type MoneyInput, sumMoney } from './money';
import { exchangeRateStringSchema, isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';
import { vatFromGross, vatFromNet } from './tax';

export const MAX_DOCUMENT_LINES = 50;
export const MAX_ALLOCATIONS = 100;

/** Miktar ve birim fiyat en fazla 4 ondalık taşır (TR_ACCOUNTING_RULES Bölüm 5). */
export const factorSchema = z
  .string()
  .regex(/^\d{1,11}(\.\d{1,4})?$/)
  .refine((value) => /[1-9]/.test(value));

// --- Hesaplama: ekran ve sunucu aynı işlevi kullanır ---
interface CalculatedLine {
  quantity: MoneyInput;
  unitPrice: MoneyInput;
  /** KDV uygulanmıyorsa `null`. */
  rate: MoneyInput | null;
}

/** Her satır bir kez yuvarlanır; belge toplamı yuvarlanmış satırların toplamıdır. */
export function calculateDocument(lines: readonly CalculatedLine[], pricesIncludeVat: boolean) {
  const calculated = lines.map(({ quantity, unitPrice, rate }) => {
    const amount = money(quantity).times(money(unitPrice));
    return pricesIncludeVat ? vatFromGross(amount, rate ?? '0') : vatFromNet(amount, rate ?? '0');
  });
  return {
    lines: calculated,
    net: sumMoney(calculated.map(({ net }) => net)),
    vat: sumMoney(calculated.map(({ vat }) => vat)),
    total: sumMoney(calculated.map(({ gross }) => gross)),
  };
}

/** Gider tarafında stok, sabit kıymet ve peşin ödenen giderler de seçilebilir. */
const PURCHASE_ASSET_GROUPS = ['15', '18', '25', '26'];
/** Satış indirimleri ve yansıtma hesapları belge satırında ters yönde çalışır. */
const EXCLUDED_CODES = ['61', '741', '761', '771', '781', '257', '268', '159'];

/** [UZMAN ONAYI] Belge satırında kullanılabilecek hesaplar mali müşavirle doğrulanmalı. */
export function isDocumentAccount(
  direction: DocumentDirection,
  { code, type }: { code: string; type: AccountType },
): boolean {
  if (EXCLUDED_CODES.some((excluded) => code.startsWith(excluded))) return false;
  if (direction === 'OUTGOING') return type === 'REVENUE';
  return (
    type === 'EXPENSE' ||
    (type === 'ASSET' && PURCHASE_ASSET_GROUPS.some((group) => code.startsWith(group)))
  );
}

/** Kur farkı bu hesapların kendisine yazılır; altlarına hesap açılırsa kayıt reddedilir. */
const SYSTEM_POSTED_CODES = ['646', '656'];

/** Yalnızca belgede kategori olan ana hesap bölünebilir: 770 → 770.01. */
export function canHaveSubAccounts(account: { code: string; type: AccountType }): boolean {
  return (
    /^\d{3}$/.test(account.code) &&
    !SYSTEM_POSTED_CODES.includes(account.code) &&
    DOCUMENT_DIRECTIONS.some((direction) => isDocumentAccount(direction, account))
  );
}

// --- Belge girişi ---
export const documentLineInputSchema = z
  .object({
    description: z.string().trim().min(2).max(300),
    accountId: uuidSchema,
    quantity: factorSchema,
    unitPrice: factorSchema,
    /** Belge tarihinde geçerli oranı sunucu seçer; oran istemciden alınmaz. */
    taxCode: z.string().max(40).nullable(),
    /** KDV yoksa zorunlu: istisna "%0 oran" gibi ele alınmaz. */
    vatExemptionReason: z.string().trim().min(2).max(300).nullable().default(null),
  })
  .strict()
  .refine(
    ({ taxCode, vatExemptionReason }) => (taxCode === null) === (vatExemptionReason !== null),
    {
      path: ['vatExemptionReason'],
    },
  );
export type DocumentLineInput = z.infer<typeof documentLineInputSchema>;

export const createDocumentSchema = z
  .object({
    direction: z.enum(DOCUMENT_DIRECTIONS),
    documentType: z.enum(ENTERABLE_DOCUMENT_TYPES),
    documentNo: z.string().trim().min(1).max(40).nullable(),
    documentDate: isoDateSchema,
    /** Kaydın ait olduğu dönem; boşsa belge tarihi. */
    transactionDate: isoDateSchema.nullable().default(null),
    /** Boşsa cari kartın vade gününe göre hesaplanır. */
    dueDate: isoDateSchema.nullable().default(null),
    counterpartyId: uuidSchema.nullable(),
    currency: z.enum(CURRENCIES),
    pricesIncludeVat: z.boolean(),
    lines: z.array(documentLineInputSchema).min(1).max(MAX_DOCUMENT_LINES),
    /** Doluysa belge aynı anda bu kasa/bankadan kapatılır. */
    treasuryAccountId: uuidSchema.nullable().default(null),
    overrideReason: overrideReasonSchema,
  })
  .strict()
  .refine(({ documentType, documentNo }) => documentType !== 'INVOICE' || documentNo !== null, {
    path: ['documentNo'],
  })
  .refine(
    ({ documentType, counterpartyId }) => documentType !== 'INVOICE' || counterpartyId !== null,
    { path: ['counterpartyId'] },
  )
  .refine(
    ({ counterpartyId, treasuryAccountId }) =>
      counterpartyId !== null || treasuryAccountId !== null,
    { path: ['treasuryAccountId'] },
  )
  .refine(({ documentDate, dueDate }) => dueDate === null || dueDate >= documentDate, {
    path: ['dueDate'],
  })
  .refine(
    ({ documentDate, transactionDate }) =>
      transactionDate === null || transactionDate >= documentDate,
    { path: ['transactionDate'] },
  );
export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;

const documentSummary = {
  id: uuidSchema,
  direction: z.enum(DOCUMENT_DIRECTIONS),
  documentType: z.enum(ENTERABLE_DOCUMENT_TYPES),
  documentNo: z.string().nullable(),
  documentDate: isoDateSchema,
  dueDate: isoDateSchema,
  counterpartyId: uuidSchema.nullable(),
  counterpartyName: z.string().nullable(),
  currency: z.string(),
  netTotal: moneyStringSchema,
  vatTotal: moneyStringSchema,
  payableTotal: moneyStringSchema,
  /** Henüz tahsil edilmemiş veya ödenmemiş tutar; ters kaydı alınan belgede sıfırdır. */
  openAmount: moneyStringSchema,
  status: z.enum(DISPLAY_ENTRY_STATUSES),
  journalEntryId: uuidSchema,
};
export const documentSummarySchema = z.object(documentSummary).strict();
export type DocumentSummary = z.infer<typeof documentSummarySchema>;

export const allocationSchema = z
  .object({
    id: uuidSchema,
    journalEntryId: uuidSchema,
    transactionDate: isoDateSchema,
    description: z.string(),
    amount: moneyStringSchema,
    /** Ters kaydı alınan veya karşılıksız çıkan işlem borcu kapatmaz. */
    active: z.boolean(),
  })
  .strict();
export const matchableSchema = z
  .object({
    journalEntryId: uuidSchema,
    transactionDate: isoDateSchema,
    description: z.string(),
    /** Henüz hiçbir belgeyle eşleşmemiş kısım. */
    available: moneyStringSchema,
  })
  .strict();
export type Matchable = z.infer<typeof matchableSchema>;

export const documentSchema = z
  .object({
    ...documentSummary,
    exchangeRate: exchangeRateStringSchema,
    lines: z.array(
      z
        .object({
          lineNo: z.number().int(),
          description: z.string(),
          accountCode: z.string(),
          accountName: z.string(),
          quantity: moneyStringSchema,
          unitPrice: moneyStringSchema,
          vatRate: percentStringSchema.nullable(),
          vatExemptionReason: z.string().nullable(),
          netAmount: moneyStringSchema,
          vatAmount: moneyStringSchema,
        })
        .strict(),
    ),
    allocations: z.array(allocationSchema),
    /** Aynı carinin, bu belgeyle eşleştirilebilecek onaylı hareketleri. */
    matchable: z.array(matchableSchema),
  })
  .strict();
export type FinancialDocument = z.infer<typeof documentSchema>;

export const documentListSchema = z.object({
  data: z.array(documentSummarySchema),
  page: cursorPageSchema,
});
export type DocumentList = z.infer<typeof documentListSchema>;
export const documentQuerySchema = z
  .object({
    direction: z.enum(DOCUMENT_DIRECTIONS).optional(),
    counterpartyId: uuidSchema.optional(),
    /** OPEN: onaylı ve kalan tutarı olan; DRAFT: onay bekleyen. */
    state: z.enum(['OPEN', 'DRAFT']).optional(),
    dateFrom: isoDateSchema.optional(),
    dateTo: isoDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().max(500).optional(),
  })
  .strict();
export type DocumentQuery = z.infer<typeof documentQuerySchema>;

// --- Tahsilat, ödeme ve eşleştirme ---
export const createPaymentSchema = z
  .object({
    direction: z.enum(PAYMENT_DIRECTIONS),
    counterpartyId: uuidSchema,
    treasuryAccountId: uuidSchema,
    /** Kasa/banka hesabının para biriminde. */
    amount: positiveAmountSchema,
    transactionDate: isoDateSchema,
    description: z.string().trim().max(300).nullable().default(null),
    allocations: z
      .array(z.object({ documentId: uuidSchema, amount: positiveAmountSchema }).strict())
      .max(MAX_ALLOCATIONS)
      .default([]),
    overrideReason: overrideReasonSchema,
  })
  .strict()
  .refine(
    ({ amount, allocations }) =>
      // Biçimi bozuk tutarı alanın kendi kuralı bildirir.
      ![amount, ...allocations.map((item) => item.amount)].every(
        (value) => positiveAmountSchema.safeParse(value).success,
      ) || sumMoney(allocations.map((item) => item.amount)).lte(money(amount)),
    { path: ['allocations'] },
  )
  .refine(
    ({ allocations }) =>
      new Set(allocations.map(({ documentId }) => documentId)).size === allocations.length,
    { path: ['allocations'] },
  );
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export const createAllocationSchema = z
  .object({ journalEntryId: uuidSchema, amount: positiveAmountSchema })
  .strict();
export type CreateAllocationInput = z.infer<typeof createAllocationSchema>;
