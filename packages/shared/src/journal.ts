import { z } from 'zod';
import {
  CURRENCIES,
  ENTRY_SOURCE_TYPES,
  ENTRY_STATUSES,
  FISCAL_PERIOD_STATUSES,
  LINE_RATE_SOURCES,
} from './enums';
import { versionSchema } from './master-data';
import { type Money, money, type MoneyInput, sumMoney } from './money';
import { exchangeRateStringSchema, isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

export const MAX_ENTRY_LINES = 200;

/** Sıfırdan büyük ve para biriminin kuruş hanesini aşmayan tutar. */
export const positiveAmountSchema = z
  .string()
  .regex(/^\d{1,15}(\.\d{1,2}0{0,2})?$/)
  .refine((value) => /[1-9]/.test(value));

const descriptionSchema = z.string().trim().min(2).max(300);
export const overrideReasonSchema = z.string().trim().min(5).max(300).nullable().default(null);

/**
 * Cari bakiyesi bu hesapların satırlarından hesaplanır. Cari gelir veya KDV satırına da
 * yazılabilseydi aynı satışın iki tarafı birbirini götürür, bakiye sıfır görünürdü.
 * [UZMAN ONAYI] Liste mali müşavirle doğrulanmalı.
 */
const COUNTERPARTY_ACCOUNTS = [
  ...['120', '126', '127', '128', '131', '135', '136', '159', '195', '196'],
  ...['320', '326', '329', '331', '335', '336', '340'],
];
const COUNTERPARTY_REQUIRED = ['120', '320'];
const mainCode = (code: string) => code.split('.')[0] ?? code;

/** Hesap kodunda cari kart: zorunlu, isteğe bağlı veya yasak. */
export function counterpartyUse(accountCode: string): 'required' | 'optional' | 'forbidden' {
  const code = mainCode(accountCode);
  if (COUNTERPARTY_REQUIRED.includes(code)) return 'required';
  return COUNTERPARTY_ACCOUNTS.includes(code) ? 'optional' : 'forbidden';
}

// --- Fiş ---
export const journalLineInputSchema = z
  .object({
    accountId: uuidSchema,
    counterpartyId: uuidSchema.nullable().default(null),
    description: z.string().trim().max(300).nullable().default(null),
    side: z.enum(['DEBIT', 'CREDIT']),
    amount: positiveAmountSchema,
    currency: z.enum(CURRENCIES),
    /** Boşsa işlem tarihindeki (veya önceki en yakın) kayıtlı kur kullanılır. */
    exchangeRate: exchangeRateStringSchema.nullable().default(null),
  })
  .strict();
export type JournalLineInput = z.infer<typeof journalLineInputSchema>;

const entryFields = {
  transactionDate: isoDateSchema,
  documentDate: isoDateSchema.nullable().default(null),
  dueDate: isoDateSchema.nullable().default(null),
  description: descriptionSchema,
  lines: z.array(journalLineInputSchema).min(2).max(MAX_ENTRY_LINES),
};
export const createJournalEntrySchema = z.object(entryFields).strict();
export const updateJournalEntrySchema = z
  .object({ ...entryFields, version: versionSchema })
  .strict();
export type CreateJournalEntryInput = z.infer<typeof createJournalEntrySchema>;
export type UpdateJournalEntryInput = z.infer<typeof updateJournalEntrySchema>;

export const postJournalEntrySchema = z
  .object({ version: versionSchema, overrideReason: overrideReasonSchema })
  .strict();
export type PostJournalEntryInput = z.infer<typeof postJournalEntrySchema>;
export const reverseJournalEntrySchema = z
  .object({
    transactionDate: isoDateSchema,
    description: descriptionSchema,
    overrideReason: overrideReasonSchema,
  })
  .strict();
export type ReverseJournalEntryInput = z.infer<typeof reverseJournalEntrySchema>;

/** `REVERSED` saklanmaz; bağlı ters kayıttan türetilir (ADR-003). */
export const DISPLAY_ENTRY_STATUSES = [...ENTRY_STATUSES, 'REVERSED'] as const;

const entrySummary = {
  id: uuidSchema,
  /** Taslakta boş; onayda mali yıl içinde sırayla verilir. */
  entryNo: z.number().int().nullable(),
  fiscalYear: z.number().int().nullable(),
  transactionDate: isoDateSchema,
  documentDate: isoDateSchema.nullable(),
  dueDate: isoDateSchema.nullable(),
  description: z.string(),
  status: z.enum(DISPLAY_ENTRY_STATUSES),
  sourceType: z.enum(ENTRY_SOURCE_TYPES),
  reversalOfId: uuidSchema.nullable(),
  reversedById: uuidSchema.nullable(),
  /** Şirket ana para biriminde fiş toplamı (borç = alacak). */
  total: moneyStringSchema,
  version: versionSchema,
};
export const journalEntrySummarySchema = z.object(entrySummary).strict();
export type JournalEntrySummary = z.infer<typeof journalEntrySummarySchema>;

export const journalLineSchema = z
  .object({
    id: uuidSchema,
    lineNo: z.number().int(),
    accountId: uuidSchema,
    accountCode: z.string(),
    accountName: z.string(),
    counterpartyId: uuidSchema.nullable(),
    counterpartyName: z.string().nullable(),
    description: z.string().nullable(),
    debit: moneyStringSchema,
    credit: moneyStringSchema,
    currency: z.string(),
    exchangeRate: exchangeRateStringSchema,
    rateDate: isoDateSchema,
    rateSource: z.enum(LINE_RATE_SOURCES),
    baseDebit: moneyStringSchema,
    baseCredit: moneyStringSchema,
  })
  .strict();
export type JournalLine = z.infer<typeof journalLineSchema>;
export const journalEntrySchema = z
  .object({
    ...entrySummary,
    postedAt: z.string().datetime().nullable(),
    lines: z.array(journalLineSchema),
  })
  .strict();
export type JournalEntry = z.infer<typeof journalEntrySchema>;

export const cursorPageSchema = z
  .object({ limit: z.number().int(), nextCursor: z.string().nullable(), hasMore: z.boolean() })
  .strict();
export type CursorPage = z.infer<typeof cursorPageSchema>;
export const journalEntryListSchema = z.object({
  data: z.array(journalEntrySummarySchema),
  page: cursorPageSchema,
});
export type JournalEntryList = z.infer<typeof journalEntryListSchema>;
export const journalEntryQuerySchema = z
  .object({
    status: z.enum(ENTRY_STATUSES).optional(),
    sourceType: z.enum(ENTRY_SOURCE_TYPES).optional(),
    dateFrom: isoDateSchema.optional(),
    dateTo: isoDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().max(500).optional(),
  })
  .strict();
export type JournalEntryQuery = z.infer<typeof journalEntryQuerySchema>;

interface BalanceLine {
  debit: MoneyInput;
  credit: MoneyInput;
  currency: string;
  baseDebit: MoneyInput;
  baseCredit: MoneyInput;
}

/**
 * Borç − alacak farkı; sıfırsa fiş dengelidir. Bütün satırlar aynı para birimindeyse o birimde de
 * eşitlik aranır (ADR-003 Bölüm 2). Tolerans yoktur.
 */
export function entryDifference(lines: readonly BalanceLine[]): Money {
  const base = sumMoney(lines.map((line) => line.baseDebit)).minus(
    sumMoney(lines.map((line) => line.baseCredit)),
  );
  if (!base.isZero() || new Set(lines.map(({ currency }) => currency)).size !== 1) return base;
  return sumMoney(lines.map((line) => line.debit)).minus(
    sumMoney(lines.map((line) => money(line.credit))),
  );
}

// --- Dönemler ---
export const fiscalPeriodSchema = z
  .object({
    year: z.number().int(),
    month: z.number().int(),
    status: z.enum(FISCAL_PERIOD_STATUSES),
    closedAt: z.string().datetime().nullable(),
  })
  .strict();
export type FiscalPeriod = z.infer<typeof fiscalPeriodSchema>;
export const fiscalPeriodListSchema = z.object({ data: z.array(fiscalPeriodSchema) });
const yearSchema = z.number().int().min(2000).max(2100);
export const fiscalPeriodQuerySchema = z
  .object({ year: z.coerce.number().pipe(yearSchema) })
  .strict();
/** `month` boşsa takvim yılının tamamı. */
export const changePeriodSchema = z
  .object({ year: yearSchema, month: z.number().int().min(1).max(12).nullable() })
  .strict();
export type ChangePeriodInput = z.infer<typeof changePeriodSchema>;
