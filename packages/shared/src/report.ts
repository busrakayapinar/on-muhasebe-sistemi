import { z } from 'zod';
import { LOCALES } from './enums';
import { hasPermission, type TenantRole } from './permissions';
import { isoDateSchema, uuidSchema } from './schemas';

export const REPORT_TYPES = [
  'INCOME_EXPENSE',
  'CASH_FLOW',
  'AGING',
  'SPENDING',
  'VAT_PRECHECK',
  'LEDGER_DRAFT',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];
export const REPORT_PERIODS = ['MONTH', 'QUARTER', 'YEAR'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
export const REPORT_FORMATS = ['pdf', 'xlsx', 'csv', 'xml'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export const REPORT_EXPORT_STATUSES = ['QUEUED', 'READY', 'FAILED'] as const;
export type ReportExportStatus = (typeof REPORT_EXPORT_STATUSES)[number];
export const MAX_REPORT_PERIODS = 12;

/** RBAC_MATRIX Not 2: gelir-gider toplamı veren raporları finans personeli göremez. */
export const canReadReport = (role: TenantRole, type: ReportType): boolean =>
  hasPermission(
    role,
    type === 'CASH_FLOW' || type === 'AGING' ? 'report.read' : 'report.performance',
  );

/** Defter taslağı veri dosyasıdır; diğerleri okunacak belgedir. */
export const reportFormats = (type: ReportType): readonly ReportFormat[] =>
  type === 'LEDGER_DRAFT' ? ['csv', 'xml'] : ['pdf', 'xlsx'];

const PERIOD_MONTHS: Record<ReportPeriod, number> = { MONTH: 1, QUARTER: 3, YEAR: 12 };

/** Aralığa değen takvim dönemlerinin ilk günleri: ("2026-02-10", "2026-04-01", QUARTER) → 01-01, 04-01. */
export function reportPeriods(dateFrom: string, dateTo: string, groupBy: ReportPeriod): string[] {
  const size = PERIOD_MONTHS[groupBy];
  const indexOf = (date: string) =>
    Math.floor((Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1) / size);
  const first = indexOf(dateFrom);
  return Array.from({ length: Math.max(0, indexOf(dateTo) - first + 1) }, (_, offset) => {
    const month = (first + offset) * size;
    return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-01`;
  });
}

const queryFields = {
  type: z.enum(REPORT_TYPES),
  /** Yaşlandırma yalnızca bitiş gününe bakar. */
  dateFrom: isoDateSchema,
  dateTo: isoDateSchema,
  /** Yalnızca gelir-gider tablosunun sütunlarını belirler. */
  groupBy: z.enum(REPORT_PERIODS).default('MONTH'),
  locale: z.enum(LOCALES).default('tr'),
};
interface Range {
  type: ReportType;
  dateFrom: string;
  dateTo: string;
  groupBy: ReportPeriod;
}
const validRange = ({ dateFrom, dateTo }: Range) => dateFrom <= dateTo;
const fitsColumns = ({ type, dateFrom, dateTo, groupBy }: Range) =>
  type !== 'INCOME_EXPENSE' ||
  reportPeriods(dateFrom, dateTo, groupBy).length <= MAX_REPORT_PERIODS;

export const reportQuerySchema = z
  .object(queryFields)
  .strict()
  .refine(validRange, { path: ['dateTo'] })
  .refine(fitsColumns, { path: ['groupBy'] });
export type ReportQuery = z.infer<typeof reportQuerySchema>;
export const reportExportInputSchema = z
  .object({ ...queryFields, format: z.enum(REPORT_FORMATS) })
  .strict()
  .refine(validRange, { path: ['dateTo'] })
  .refine(fitsColumns, { path: ['groupBy'] })
  .refine(({ type, format }) => reportFormats(type).includes(format), { path: ['format'] });
export type ReportExportInput = z.infer<typeof reportExportInputSchema>;

export const REPORT_COLUMN_KINDS = ['text', 'date', 'money', 'percent'] as const;
export const reportColumnSchema = z
  .object({ key: z.string(), label: z.string(), kind: z.enum(REPORT_COLUMN_KINDS) })
  .strict();
export type ReportColumn = z.infer<typeof reportColumnSchema>;
export const reportRowSchema = z
  .object({
    style: z.enum(['item', 'heading', 'total']),
    /** Sütun sırasıyla; tutarlar ondalık metindir. */
    cells: z.array(z.string().nullable()),
  })
  .strict();
export type ReportRow = z.infer<typeof reportRowSchema>;

/** Bütün raporların ortak biçimi. Etiketler istenen dilde sunucudan gelir; ekran ve dosya aynıdır. */
export const reportSchema = z
  .object({
    type: z.enum(REPORT_TYPES),
    title: z.string(),
    companyName: z.string(),
    dateFrom: isoDateSchema,
    dateTo: isoDateSchema,
    currency: z.string(),
    filters: z.object({ groupBy: z.enum(REPORT_PERIODS).nullable() }).strict(),
    /** Raporun gördüğü verinin anı (UTC). */
    dataCutoffAt: z.string().datetime(),
    /** Aralıktaki onay bekleyen fişler; toplamlara dahil değildir. */
    draftCount: z.number().int(),
    notes: z.array(z.string()),
    sections: z.array(
      z
        .object({
          title: z.string(),
          columns: z.array(reportColumnSchema),
          rows: z.array(reportRowSchema),
        })
        .strict(),
    ),
    /** Ekranda ilk satırlar gösterildiyse doğru; dosya hepsini içerir. */
    truncated: z.boolean(),
  })
  .strict();
export type Report = z.infer<typeof reportSchema>;

export const reportExportSchema = z
  .object({
    id: uuidSchema,
    type: z.enum(REPORT_TYPES),
    format: z.enum(REPORT_FORMATS),
    dateFrom: isoDateSchema,
    dateTo: isoDateSchema,
    status: z.enum(REPORT_EXPORT_STATUSES),
    failureCode: z.string().nullable(),
    dataCutoffAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type ReportExport = z.infer<typeof reportExportSchema>;
export const reportExportListSchema = z.object({ data: z.array(reportExportSchema) }).strict();
export type ReportExportList = z.infer<typeof reportExportListSchema>;
