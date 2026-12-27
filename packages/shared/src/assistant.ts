import { z } from 'zod';
import { LOCALES } from './enums';
import { MAX_REPORT_PERIODS } from './report';
import { isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

/** Asistanın çağırabildiği raporların tamamı. Listede olmayan hiçbir şey çalıştırılamaz. */
export const REPORT_INTENTS = [
  'GET_CASH_POSITION',
  'GET_PERIOD_INCOME_EXPENSE',
  'GET_UPCOMING_PAYABLES_RECEIVABLES',
  'GET_COUNTERPARTY_BALANCE',
  'GET_VAT_SUMMARY',
] as const;
export type ReportIntentType = (typeof REPORT_INTENTS)[number];

export const INCOME_DIRECTIONS = ['INCOME', 'EXPENSE', 'BOTH'] as const;
export type IncomeDirection = (typeof INCOME_DIRECTIONS)[number];
export const DUE_DIRECTIONS = ['RECEIVABLE', 'PAYABLE', 'BOTH'] as const;
export type DueDirection = (typeof DUE_DIRECTIONS)[number];
export const MAX_DUE_DAYS = 366;

const range = { dateFrom: isoDateSchema, dateTo: isoDateSchema };
const yearOf = (date: string) => Number(date.slice(0, 4));

/** Parametreler dar türlerdir; serbest metin, tablo adı veya şirket kimliği taşıyan alan yoktur. */
export const reportIntentSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('GET_CASH_POSITION'), date: isoDateSchema }).strict(),
    z
      .object({
        type: z.literal('GET_PERIOD_INCOME_EXPENSE'),
        ...range,
        direction: z.enum(INCOME_DIRECTIONS),
        /** Boşsa bütün kategoriler. */
        accountCode: z
          .string()
          .regex(/^\d{1,3}(\.\d{1,4}){0,4}$/)
          .nullable(),
      })
      .strict(),
    z
      .object({
        type: z.literal('GET_UPCOMING_PAYABLES_RECEIVABLES'),
        direction: z.enum(DUE_DIRECTIONS),
        /** Boşsa Vade takibi ekranının süreleri: belgelerde 7, çek ve senette 30 gün. */
        days: z.number().int().min(0).max(MAX_DUE_DAYS).nullable(),
      })
      .strict(),
    z
      .object({
        type: z.literal('GET_COUNTERPARTY_BALANCE'),
        counterpartyId: uuidSchema,
        date: isoDateSchema,
      })
      .strict(),
    z.object({ type: z.literal('GET_VAT_SUMMARY'), ...range }).strict(),
  ])
  .superRefine((intent, context) => {
    if (!('dateFrom' in intent)) return;
    const years = yearOf(intent.dateTo) - yearOf(intent.dateFrom);
    if (intent.dateFrom > intent.dateTo || years >= MAX_REPORT_PERIODS) {
      context.addIssue({ code: 'custom', path: ['dateTo'] });
    }
  });
export type ReportIntent = z.infer<typeof reportIntentSchema>;
export type ReportIntentOf<T extends ReportIntentType> = Extract<ReportIntent, { type: T }>;

export const MAX_QUESTION_LENGTH = 300;
const locale = z.enum(LOCALES).default('tr');
export const assistantQuestionSchema = z
  .object({ question: z.string().trim().min(2).max(MAX_QUESTION_LENGTH), locale })
  .strict();
export type AssistantQuestion = z.infer<typeof assistantQuestionSchema>;
/** Netleştirme seçeneği ve kaynak listesi: niyet istemciden gelir, sunucuda baştan doğrulanır. */
export const assistantIntentSchema = z.object({ intent: reportIntentSchema, locale }).strict();
export type AssistantIntentInput = z.infer<typeof assistantIntentSchema>;

/** Yanıt kartı. Tutarlar rapor servisinden olduğu gibi gelir; asistan hesap yapmaz. */
export const answerCardSchema = z
  .object({
    intent: reportIntentSchema,
    title: z.string(),
    companyName: z.string(),
    currency: z.string(),
    /** Boşsa yanıt tek bir günün durumudur. */
    dateFrom: isoDateSchema.nullable(),
    dateTo: isoDateSchema,
    filters: z.array(z.object({ label: z.string(), value: z.string() }).strict()),
    figures: z.array(
      z.object({ label: z.string(), amount: moneyStringSchema, main: z.boolean() }).strict(),
    ),
    /** Sayının nasıl hesaplandığı. */
    definitions: z.array(z.string()),
    dataCutoffAt: z.string().datetime(),
    draftCount: z.number().int(),
  })
  .strict();
export type AnswerCard = z.infer<typeof answerCardSchema>;

export const CLARIFY_REASONS = [
  'INTENT',
  'PERIOD',
  'COUNTERPARTY',
  'COUNTERPARTY_NOT_FOUND',
  'CATEGORY',
  'CATEGORY_NOT_FOUND',
  'PAST_DUE_PERIOD',
  'FUTURE_PERIOD',
] as const;
export type ClarifyReason = (typeof CLARIFY_REASONS)[number];
export const REFUSAL_REASONS = ['UNSAFE', 'OTHER_COMPANY', 'READ_ONLY'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

export const assistantReplySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('answer'),
      card: answerCardSchema,
      /** Yanıtta kullanılmayan sözcükler; kullanıcı eksik anlaşıldığını görsün. */
      ignored: z.array(z.string()),
    })
    .strict(),
  z
    .object({
      kind: z.literal('clarify'),
      reason: z.enum(CLARIFY_REASONS),
      options: z.array(z.object({ label: z.string(), intent: reportIntentSchema }).strict()),
    })
    .strict(),
  z.object({ kind: z.literal('refused'), reason: z.enum(REFUSAL_REASONS) }).strict(),
]);
export type AssistantReply = z.infer<typeof assistantReplySchema>;

export const answerSourcesSchema = z
  .object({
    /** Bütün kaynakların toplamı, ana para biriminde; listelenmeyenler dahil. */
    total: moneyStringSchema,
    currency: z.string(),
    count: z.number().int(),
    rows: z.array(
      z
        .object({
          id: uuidSchema,
          /** Vade yanıtında boş; o satırlar belge veya çektir. */
          journalEntryId: uuidSchema.nullable(),
          counterpartyId: uuidSchema.nullable(),
          date: isoDateSchema,
          reference: z.string(),
          description: z.string(),
          amount: moneyStringSchema,
          currency: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type AnswerSources = z.infer<typeof answerSourcesSchema>;

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const MAX_AUDIO_SECONDS = 30;
export const transcriptQuerySchema = z.object({ locale }).strict();
export type TranscriptQuery = z.infer<typeof transcriptQuerySchema>;
/** Boş metin: ses okundu ama konuşma duyulmadı. */
export const transcriptSchema = z.object({ text: z.string() }).strict();
export type Transcript = z.infer<typeof transcriptSchema>;
