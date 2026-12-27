import { z } from 'zod';
import { IMPORT_KINDS, type ImportKind } from './enums';
import { money, roundMoney } from './money';
import { isoDateSchema } from './schemas';

/** Tek transaction'da yazıldığı için sınırlıdır; daha büyük dosya bölünür (ADR-008). */
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_COLUMNS = 50;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_CELL = 500;

/** Eşlenebilen alanlar; `true` olan zorunludur. */
export const IMPORT_FIELDS = {
  COUNTERPARTIES: {
    name: true,
    type: true,
    taxNumber: false,
    email: false,
    phone: false,
    iban: false,
    paymentTermDays: false,
  },
  DOCUMENTS: {
    direction: true,
    documentDate: true,
    dueDate: false,
    counterparty: false,
    documentNo: false,
    description: true,
    accountCode: true,
    netAmount: true,
    vatRate: true,
    vatExemptionReason: false,
    treasury: false,
  },
} as const satisfies Record<ImportKind, Record<string, boolean>>;
export type ImportField = {
  [K in ImportKind]: keyof (typeof IMPORT_FIELDS)[K];
}[ImportKind];
export const importFields = (kind: ImportKind) =>
  Object.entries(IMPORT_FIELDS[kind]) as [field: ImportField, required: boolean][];

/** Dosyanın okunmuş hâli; hiçbir yerde saklanmaz. */
export const parsedFileSchema = z
  .object({
    columns: z.array(z.string()),
    /** `row`: kullanıcının dosyada gördüğü satır numarası. */
    rows: z.array(z.object({ row: z.number().int(), cells: z.array(z.string()) }).strict()),
  })
  .strict();
export type ParsedFile = z.infer<typeof parsedFileSchema>;

export const importRequestSchema = z
  .object({
    kind: z.enum(IMPORT_KINDS),
    rows: z
      .array(
        z
          .object({
            row: z.number().int().positive(),
            values: z.record(z.string().max(40), z.string().max(MAX_CELL)),
          })
          .strict(),
      )
      .min(1)
      .max(MAX_IMPORT_ROWS),
  })
  .strict()
  .refine(({ rows }) => new Set(rows.map(({ row }) => row)).size === rows.length, {
    path: ['rows'],
  })
  .superRefine(({ kind, rows }, context) => {
    const known = new Set(Object.keys(IMPORT_FIELDS[kind]));
    if (rows.some(({ values }) => Object.keys(values).some((field) => !known.has(field)))) {
      context.addIssue({ code: 'custom', path: ['rows'] });
    }
  });
export type ImportRequest = z.infer<typeof importRequestSchema>;

export const importErrorSchema = z
  .object({ row: z.number().int(), field: z.string().nullable(), issue: z.string() })
  .strict();
export type ImportError = z.infer<typeof importErrorSchema>;
export const importResultSchema = z
  .object({ total: z.number().int(), errors: z.array(importErrorSchema) })
  .strict();
export type ImportResult = z.infer<typeof importResultSchema>;

/**
 * "31.12.2026", "31/12/2026" veya "2026-12-31". Gün ile ayın yeri tahmin edilmez: ilk sayı her
 * zaman gündür. Takvimde olmayan tarih `null` döner.
 */
export function parseImportDate(text: string): string | null {
  const value = text.trim();
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value);
  const iso = local
    ? `${local[3]}-${local[2]?.padStart(2, '0')}-${local[1]?.padStart(2, '0')}`
    : value;
  return isoDateSchema.safeParse(iso).success ? iso : null;
}

/**
 * "1.250,50", "1,250.50", "1250.5" → "1250.50". Tek ayraçtan sonra tam üç hane varsa binliktir.
 * İkiden fazla ondalık veya anlaşılamayan metin `null` döner; tahmin edilmez.
 */
export function parseImportAmount(text: string): string | null {
  const value = text.replace(/[\s\u00a0₺]|TL$|TRY$/g, '');
  const match = /^(-?)(\d{1,3}(?:([.,])\d{3})+|\d+)(?:([.,])(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const [, sign = '', whole = '', group, decimal, fraction = ''] = match;
  if (group && (group === decimal || new Set(whole.match(/[.,]/g)).size > 1)) return null;
  const digits = whole.replace(/[.,]/g, '');
  if (digits.length > 15) return null;
  return roundMoney(money(`${sign}${digits}.${fraction || '0'}`)).toFixed(2);
}

/** Büyük/küçük harf ve Türkçe harf farkı gözetmeden karşılaştırma anahtarı. */
export const foldText = (text: string) =>
  text
    .trim()
    .toLocaleLowerCase('tr')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

const WORDS = {
  type: {
    CUSTOMER: ['musteri', 'alici', 'customer'],
    VENDOR: ['tedarikci', 'satici', 'vendor', 'supplier'],
    BOTH: ['musteri ve tedarikci', 'her ikisi', 'both'],
  },
  direction: {
    OUTGOING: ['gelir', 'satis', 'income', 'sale', 'sales'],
    INCOMING: ['gider', 'alis', 'expense', 'purchase'],
  },
} as const;

export function parseImportWord<K extends keyof typeof WORDS>(
  kind: K,
  text: string,
): keyof (typeof WORDS)[K] | null {
  const key = foldText(text);
  const found = Object.entries<readonly string[]>(WORDS[kind]).find(
    ([code, words]) => code.toLowerCase() === key || words.includes(key),
  );
  return (found?.[0] as keyof (typeof WORDS)[K] | undefined) ?? null;
}
