import { z } from 'zod';
import { CHEQUE_TYPES, ENTRY_SOURCE_TYPES, LOCALES } from './enums';
import { cursorPageSchema } from './journal';
import { money, type MoneyInput, roundMoney } from './money';
import { isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

const rangeFields = { dateFrom: isoDateSchema, dateTo: isoDateSchema };
const validRange = ({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) =>
  dateFrom <= dateTo;

// --- Cari ekstre ---
export const statementQuerySchema = z
  .object({
    ...rangeFields,
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().max(500).optional(),
  })
  .strict()
  .refine(validRange, { path: ['dateTo'] });
export type StatementQuery = z.infer<typeof statementQuerySchema>;
export const EXPORT_FORMATS = ['pdf', 'xlsx'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const statementExportQuerySchema = z
  .object({ ...rangeFields, format: z.enum(EXPORT_FORMATS), locale: z.enum(LOCALES).default('tr') })
  .strict()
  .refine(validRange, { path: ['dateTo'] });
export type StatementExportQuery = z.infer<typeof statementExportQuerySchema>;

export const statementRowSchema = z
  .object({
    lineId: uuidSchema,
    journalEntryId: uuidSchema,
    transactionDate: isoDateSchema,
    entryNo: z.string(),
    sourceType: z.enum(ENTRY_SOURCE_TYPES),
    documentNo: z.string().nullable(),
    description: z.string(),
    /** İşlemin kendi para birimindeki tutarı. */
    currency: z.string(),
    amount: moneyStringSchema,
    debit: moneyStringSchema,
    credit: moneyStringSchema,
    /** Bu satırdan sonraki yürüyen bakiye; artı değer cari bize borçlu demektir. */
    balance: moneyStringSchema,
  })
  .strict();
export type StatementRow = z.infer<typeof statementRowSchema>;
export const statementSchema = z
  .object({
    counterpartyId: uuidSchema,
    counterpartyName: z.string(),
    /** Bütün toplamlar şirketin ana para birimindedir. */
    currency: z.string(),
    ...rangeFields,
    openingBalance: moneyStringSchema,
    totalDebit: moneyStringSchema,
    totalCredit: moneyStringSchema,
    closingBalance: moneyStringSchema,
    data: z.array(statementRowSchema),
    page: cursorPageSchema,
  })
  .strict();
export type Statement = z.infer<typeof statementSchema>;

// --- Vade takibi ---
export const DUE_SOON_DAYS = 7;
export const CHEQUE_HORIZON_DAYS = 30;
export const DUE_BUCKETS = [
  'OVERDUE_RECEIVABLE',
  'OVERDUE_PAYABLE',
  'SOON_RECEIVABLE',
  'SOON_PAYABLE',
  'CHEQUE_INCOMING',
  'CHEQUE_OUTGOING',
] as const;
export type DueBucket = (typeof DUE_BUCKETS)[number];
export const dueItemSchema = z
  .object({
    id: uuidSchema,
    bucket: z.enum(DUE_BUCKETS),
    counterpartyId: uuidSchema,
    counterpartyName: z.string(),
    reference: z.string(),
    chequeType: z.enum(CHEQUE_TYPES).nullable(),
    dueDate: isoDateSchema,
    /** Artı: gecikme günü. Eksi: vadeye kalan gün. */
    daysLate: z.number().int(),
    currency: z.string(),
    openAmount: moneyStringSchema,
  })
  .strict();
export type DueItem = z.infer<typeof dueItemSchema>;
export const dueSchema = z
  .object({
    today: isoDateSchema,
    currency: z.string(),
    /** Listede yer almayan kayıtlar da dahil; ana para biriminde. */
    totals: z.array(
      z
        .object({ bucket: z.enum(DUE_BUCKETS), count: z.number().int(), total: moneyStringSchema })
        .strict(),
    ),
    items: z.array(dueItemSchema),
    /** Her bölümde en yakın vadeli kayıtlar gösterilir; fazlası varsa doğru. */
    truncated: z.boolean(),
  })
  .strict();
export type Due = z.infer<typeof dueSchema>;

// --- Özet ekranı ---
export const yearMonthSchema = z.string().regex(/^(20\d\d|2100)-(0[1-9]|1[0-2])$/);
export const dashboardQuerySchema = z.object({ month: yearMonthSchema.optional() }).strict();
const percentChangeSchema = z.string().regex(/^-?\d+(\.\d)?$/);
export const dashboardSchema = z
  .object({
    today: isoDateSchema,
    month: yearMonthSchema,
    currency: z.string(),
    cash: z
      .object({
        /** Bütün kasa, banka ve POS hesaplarının defter değeri. */
        total: moneyStringSchema,
        byCurrency: z.array(z.object({ currency: z.string(), total: moneyStringSchema }).strict()),
        todayIn: moneyStringSchema,
        todayOut: moneyStringSchema,
        monthIn: moneyStringSchema,
        monthOut: moneyStringSchema,
      })
      .strict(),
    receivable: moneyStringSchema,
    payable: moneyStringSchema,
    /** Finans personeli göremez; o rolde `null`. */
    performance: z
      .object({
        months: z.array(
          z
            .object({
              month: yearMonthSchema,
              income: moneyStringSchema,
              expense: moneyStringSchema,
            })
            .strict(),
        ),
        categories: z.array(
          z
            .object({
              accountId: uuidSchema,
              code: z.string(),
              name: z.string(),
              amount: moneyStringSchema,
              previous: moneyStringSchema,
              /** Önceki aya göre yüzde; önceki ay sıfır veya eksiyse `null`. */
              change: percentChangeSchema.nullable(),
            })
            .strict(),
        ),
      })
      .strict()
      .nullable(),
    due: dueSchema,
    draftCount: z.number().int(),
  })
  .strict();
export type Dashboard = z.infer<typeof dashboardSchema>;

/** Önceki değer sıfır veya eksiyse oran anlamsızdır; uydurma yüzde gösterilmez. */
export function percentChange(current: MoneyInput, previous: MoneyInput): string | null {
  const base = money(previous);
  if (!base.isPositive() || base.isZero()) return null;
  return roundMoney(money(current).minus(base).times(100).div(base), 1).toFixed(1);
}

/** "2026-01" → "2025-12". */
export function shiftMonth(month: string, by: number): string {
  const [year = 0, index = 1] = month.split('-').map(Number);
  const total = year * 12 + index - 1 + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
