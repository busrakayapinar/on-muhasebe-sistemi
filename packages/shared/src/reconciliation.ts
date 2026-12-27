import { z } from 'zod';
import { MAX_ALLOCATIONS } from './document';
import {
  BANK_LINE_STATUSES,
  BANK_MATCH_KINDS,
  CURRENCIES,
  DOCUMENT_DIRECTIONS,
  ENTRY_STATUSES,
  STATEMENT_FORMATS,
} from './enums';
import { ibanSchema } from './identifiers';
import { parseImportAmount, parseImportDate, parsedFileSchema, importErrorSchema } from './import';
import { cursorPageSchema, overrideReasonSchema, positiveAmountSchema } from './journal';
import { versionSchema } from './master-data';
import { money } from './money';
import { isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

/** Yoğun bir hesabın aylık ekstresi sığmalı; tek transaction'da yazıldığı için sınırlıdır. */
export const MAX_STATEMENT_LINES = 2000;
/** Bir kural uygulamasında oluşturulan en fazla taslak. */
export const MAX_RULE_LINES = 200;
/** Fiş ve fatura ile banka hareketi arasında kabul edilen gün farkı. */
export const MATCH_DAY_TOLERANCE = 3;
const MAX_TEXT = 500;

// --- Ekstre dosyası ---
/** Eşlenebilen sütunlar; `true` olan zorunludur. Tutar tek sütunda ya da borç/alacak olarak gelir. */
export const STATEMENT_FIELDS = {
  date: true,
  description: true,
  amount: false,
  debit: false,
  credit: false,
  reference: false,
  iban: false,
} as const;
export type StatementField = keyof typeof STATEMENT_FIELDS;
export const STATEMENT_FIELD_NAMES = Object.keys(STATEMENT_FIELDS) as StatementField[];

export const parsedStatementSchema = parsedFileSchema
  .extend({
    format: z.enum(STATEMENT_FORMATS),
    /** MT940'ta sütunların anlamı bellidir; tabloda kullanıcı seçer. */
    mapping: z.record(z.string(), z.number().int()).nullable(),
    accountIban: z.string().nullable(),
    currency: z.string().nullable(),
  })
  .strict();
export type ParsedStatement = z.infer<typeof parsedStatementSchema>;

export const statementRequestSchema = z
  .object({
    treasuryAccountId: uuidSchema,
    fileName: z.string().trim().min(1).max(200),
    format: z.enum(STATEMENT_FORMATS),
    /** Dosya söylüyorsa seçilen hesapla karşılaştırılır. */
    accountIban: ibanSchema.nullable().default(null),
    currency: z.enum(CURRENCIES).nullable().default(null),
    rows: z
      .array(
        z
          .object({
            row: z.number().int().positive(),
            values: z
              .object({
                date: z.string().max(MAX_TEXT),
                description: z.string().max(MAX_TEXT),
                amount: z.string().max(MAX_TEXT).optional(),
                debit: z.string().max(MAX_TEXT).optional(),
                credit: z.string().max(MAX_TEXT).optional(),
                reference: z.string().max(MAX_TEXT).optional(),
                iban: z.string().max(MAX_TEXT).optional(),
              })
              .strict(),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_STATEMENT_LINES),
  })
  .strict();
export type StatementRequest = z.infer<typeof statementRequestSchema>;

export const statementResultSchema = z
  .object({
    /** Eklenecek veya eklenen hareket. */
    added: z.number().int(),
    /** Bu hesapta zaten kayıtlı hareket. */
    duplicates: z.number().int(),
    /** Tarihi de tutarı da olmayan satır (ara başlık, toplam). */
    skipped: z.number().int(),
    totalIn: moneyStringSchema,
    totalOut: moneyStringSchema,
    dateFrom: isoDateSchema.nullable(),
    dateTo: isoDateSchema.nullable(),
    errors: z.array(importErrorSchema),
  })
  .strict();
export type StatementResult = z.infer<typeof statementResultSchema>;

/** "10.03.2026 14:32" gibi saatli değerin yalnızca tarihi okunur. */
export function parseStatementDate(text: string): string | null {
  const [day] = /^(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{2}-\d{2})(?!\d)/.exec(text.trim()) ?? [];
  return day ? parseImportDate(day) : null;
}

/** Bankaların "1.250,50-", "+1.250,50" ve "(1.250,50)" yazımlarını da kabul eder. */
export function parseStatementAmount(text: string): string | null {
  let value = text.replace(/[\s\u00a0₺]|TL$|TRY$/g, '').replace(/^\u2212/, '-');
  const wrapped = /^\((.+)\)$/.exec(value) ?? /^([^-+].*)-$/.exec(value);
  if (wrapped) value = `-${wrapped[1]}`;
  return parseImportAmount(value.replace(/^\+/, ''));
}

/** Artı: hesaba giren, eksi: çıkan para. Borç ve alacak sütununda işarete bakılmaz. */
export function statementAmount(values: {
  amount?: string | undefined;
  debit?: string | undefined;
  credit?: string | undefined;
}): string | null {
  if (values.amount?.trim()) return parseStatementAmount(values.amount);
  const side = (text: string | undefined) =>
    text?.trim() ? parseStatementAmount(text) : ('0' as const);
  const debit = side(values.debit);
  const credit = side(values.credit);
  if (debit === null || credit === null) return null;
  // İkisi de dolu veya ikisi de boşsa yön tahmin edilmez.
  if (money(debit).isZero() === money(credit).isZero()) return null;
  return money(credit).abs().minus(money(debit).abs()).toFixed(2);
}

export const bankStatementSchema = z
  .object({
    id: uuidSchema,
    treasuryAccountId: uuidSchema,
    treasuryName: z.string(),
    format: z.enum(STATEMENT_FORMATS),
    fileName: z.string(),
    dateFrom: isoDateSchema,
    dateTo: isoDateSchema,
    lineCount: z.number().int(),
    openCount: z.number().int(),
    createdAt: z.string(),
  })
  .strict();
export type BankStatement = z.infer<typeof bankStatementSchema>;
export const bankStatementListSchema = z.object({ data: z.array(bankStatementSchema) });

// --- Öneri ve eşleştirme ---
export const SUGGESTION_REASONS = [
  'AMOUNT',
  'DATE',
  'DOCUMENT_NO',
  'TAX_NUMBER',
  'IBAN',
  'NAME',
  'RULE',
] as const;
export type SuggestionReason = (typeof SUGGESTION_REASONS)[number];

const suggestionBase = {
  /** 0-100; yalnızca sıralama ve gösterim içindir, hiçbir öneri kendiliğinden uygulanmaz. */
  score: z.number().int(),
  reasons: z.array(z.enum(SUGGESTION_REASONS)),
};
export const suggestionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('ENTRY'),
      ...suggestionBase,
      journalEntryId: uuidSchema,
      transactionDate: isoDateSchema,
      description: z.string(),
      status: z.enum(ENTRY_STATUSES),
    })
    .strict(),
  z
    .object({
      kind: z.literal('PAYMENT'),
      ...suggestionBase,
      documentId: uuidSchema,
      documentNo: z.string().nullable(),
      dueDate: isoDateSchema,
      counterpartyId: uuidSchema,
      counterpartyName: z.string(),
      openAmount: moneyStringSchema,
      /** Faturaya mahsup edilecek kısım; kısmi ödemede hareketin tamamı. */
      amount: moneyStringSchema,
    })
    .strict(),
  z
    .object({
      kind: z.literal('RECEIPT'),
      ...suggestionBase,
      ruleId: uuidSchema,
      ruleName: z.string(),
      accountId: uuidSchema,
      accountCode: z.string(),
      accountName: z.string(),
      taxCode: z.string().nullable(),
      vatExemptionReason: z.string().nullable(),
    })
    .strict(),
]);
export type Suggestion = z.infer<typeof suggestionSchema>;

export const bankLineSchema = z
  .object({
    id: uuidSchema,
    treasuryAccountId: uuidSchema,
    transactionDate: isoDateSchema,
    amount: moneyStringSchema,
    currency: z.string(),
    description: z.string(),
    reference: z.string().nullable(),
    status: z.enum(BANK_LINE_STATUSES),
    match: z
      .object({
        kind: z.enum(BANK_MATCH_KINDS),
        journalEntryId: uuidSchema,
        entryStatus: z.enum(ENTRY_STATUSES),
        entryDescription: z.string(),
      })
      .strict()
      .nullable(),
    suggestions: z.array(suggestionSchema),
  })
  .strict();
export type BankLine = z.infer<typeof bankLineSchema>;
export const bankLineListSchema = z.object({
  data: z.array(bankLineSchema),
  page: cursorPageSchema,
});
export type BankLineList = z.infer<typeof bankLineListSchema>;
export const bankLineQuerySchema = z
  .object({
    treasuryAccountId: uuidSchema.optional(),
    status: z.enum(BANK_LINE_STATUSES).optional(),
    cursor: z.string().max(500).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type BankLineQuery = z.infer<typeof bankLineQuerySchema>;

const taxFields = {
  taxCode: z.string().max(40).nullable(),
  /** KDV yoksa zorunlu; belge satırındaki kuralla aynıdır. */
  vatExemptionReason: z.string().trim().min(2).max(300).nullable().default(null),
};
const oneTax = (value: { taxCode: string | null; vatExemptionReason: string | null }) =>
  (value.taxCode === null) === (value.vatExemptionReason !== null);

export const matchBankLineSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('ENTRY'), journalEntryId: uuidSchema }).strict(),
    z
      .object({
        kind: z.literal('PAYMENT'),
        counterpartyId: uuidSchema,
        /** Boşsa tutarın tamamı carinin hesabına avans olarak geçer. */
        allocations: z
          .array(z.object({ documentId: uuidSchema, amount: positiveAmountSchema }).strict())
          .max(MAX_ALLOCATIONS)
          .default([]),
        overrideReason: overrideReasonSchema,
      })
      .strict(),
    z
      .object({
        kind: z.literal('RECEIPT'),
        accountId: uuidSchema,
        description: z.string().trim().min(2).max(300),
        ...taxFields,
        overrideReason: overrideReasonSchema,
      })
      .strict(),
  ])
  .refine((value) => value.kind !== 'RECEIPT' || oneTax(value), { path: ['vatExemptionReason'] });
export type MatchBankLineInput = z.infer<typeof matchBankLineSchema>;

export const unmatchBankLineSchema = z.object({ overrideReason: overrideReasonSchema }).strict();
export type UnmatchBankLineInput = z.infer<typeof unmatchBankLineSchema>;
export const ignoreBankLineSchema = z.object({ ignored: z.boolean() }).strict();
export type IgnoreBankLineInput = z.infer<typeof ignoreBankLineSchema>;

// --- Kurallar ---
const ruleFields = {
  name: z.string().trim().min(2).max(120),
  /** Açıklamada geçen metin; büyük/küçük ve Türkçe harf farkı gözetilmez. */
  keyword: z.string().trim().min(3).max(100),
  /** OUTGOING: hesaba giren para (gelir), INCOMING: çıkan para (gider). */
  direction: z.enum(DOCUMENT_DIRECTIONS),
  accountId: uuidSchema,
  ...taxFields,
};
export const createBankRuleSchema = z
  .object(ruleFields)
  .strict()
  .refine(oneTax, { path: ['vatExemptionReason'] });
export const updateBankRuleSchema = z
  .object({ ...ruleFields, isActive: z.boolean(), version: versionSchema })
  .strict()
  .refine(oneTax, { path: ['vatExemptionReason'] });
export type CreateBankRuleInput = z.infer<typeof createBankRuleSchema>;
export type UpdateBankRuleInput = z.infer<typeof updateBankRuleSchema>;

export const bankRuleSchema = z
  .object({
    id: uuidSchema,
    name: z.string(),
    keyword: z.string(),
    direction: z.enum(DOCUMENT_DIRECTIONS),
    accountId: uuidSchema,
    accountCode: z.string(),
    accountName: z.string(),
    taxCode: z.string().nullable(),
    vatExemptionReason: z.string().nullable(),
    isActive: z.boolean(),
    version: versionSchema,
  })
  .strict();
export type BankRule = z.infer<typeof bankRuleSchema>;
export const bankRuleListSchema = z.object({ data: z.array(bankRuleSchema) });

/** Kaydedilmemiş kural da denenebilir. */
export const previewBankRuleSchema = z
  .object({ keyword: ruleFields.keyword, direction: ruleFields.direction })
  .strict();
export type PreviewBankRuleInput = z.infer<typeof previewBankRuleSchema>;
export const bankRulePreviewSchema = z
  .object({
    /** Etkilenecek açık hareketler, eskiden yeniye. */
    lines: z.array(
      z
        .object({
          id: uuidSchema,
          transactionDate: isoDateSchema,
          amount: moneyStringSchema,
          currency: z.string(),
          description: z.string(),
        })
        .strict(),
    ),
    /** Bir seferde uygulanabilen sınırı aşan hareket var. */
    hasMore: z.boolean(),
  })
  .strict();
export type BankRulePreview = z.infer<typeof bankRulePreviewSchema>;

/** Önizlemede görülen satırlar; o arada değiştiyse uygulama reddedilir. */
export const applyBankRuleSchema = z
  .object({ lineIds: z.array(uuidSchema).min(1).max(MAX_RULE_LINES) })
  .strict();
export type ApplyBankRuleInput = z.infer<typeof applyBankRuleSchema>;

export const bankRuleRunSchema = z
  .object({
    id: uuidSchema,
    ruleId: uuidSchema,
    ruleName: z.string(),
    lineCount: z.number().int(),
    /** Hâlâ taslak duran, yani geri alınabilecek kayıtlar. */
    draftCount: z.number().int(),
    createdAt: z.string(),
    undoneAt: z.string().nullable(),
  })
  .strict();
export type BankRuleRun = z.infer<typeof bankRuleRunSchema>;
export const bankRuleRunListSchema = z.object({ data: z.array(bankRuleRunSchema) });
export const undoResultSchema = z
  .object({
    removed: z.number().int(),
    /** O arada onaylanan kayıt silinmez. */ kept: z.number().int(),
  })
  .strict();
export type UndoResult = z.infer<typeof undoResultSchema>;
