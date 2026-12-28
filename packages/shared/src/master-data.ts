import { z } from 'zod';
import { ACCOUNT_TYPES, COUNTERPARTY_TYPES, CURRENCIES, EXCHANGE_RATE_SOURCES } from './enums';
import { ibanSchema, taxNumberSchema } from './identifiers';
import { exchangeRateStringSchema, isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

export const versionSchema = z.number().int().positive();

export const offsetPageSchema = z
  .object({
    page: z.number().int(),
    pageSize: z.number().int(),
    totalItems: z.number().int(),
    totalPages: z.number().int(),
  })
  .strict();

// --- Hesap planı ---
export const accountSchema = z
  .object({
    id: uuidSchema,
    code: z.string(),
    name: z.string(),
    type: z.enum(ACCOUNT_TYPES),
    parentId: uuidSchema.nullable(),
    isSystem: z.boolean(),
    isActive: z.boolean(),
    version: versionSchema,
  })
  .strict();
export type Account = z.infer<typeof accountSchema>;
export const accountListSchema = z.object({ data: z.array(accountSchema) });
export const createSubAccountSchema = z
  .object({ parentId: uuidSchema, name: z.string().trim().min(2).max(120) })
  .strict();
export type CreateSubAccountInput = z.infer<typeof createSubAccountSchema>;

// --- Cari kartlar ---
export const MAX_TAGS = 10;
const tagsSchema = z
  .array(z.string().trim().min(1).max(30))
  .max(MAX_TAGS)
  .transform((tags) => [...new Set(tags)]);
/** Negatif limit anlamsızdır; limit yoksa `null` gönderilir. */
const riskLimitSchema = moneyStringSchema.refine((value) => !value.startsWith('-'));

const counterpartyFields = {
  type: z.enum(COUNTERPARTY_TYPES),
  name: z.string().trim().min(2).max(200),
  taxNumber: taxNumberSchema.nullable(),
  email: z.string().trim().toLowerCase().max(254).email().nullable(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d ()-]{7,20}$/)
    .nullable(),
  iban: ibanSchema.nullable(),
  paymentTermDays: z.number().int().min(0).max(365),
  riskLimit: riskLimitSchema.nullable(),
  tags: tagsSchema,
};
export const createCounterpartySchema = z.object(counterpartyFields).strict();
export const updateCounterpartySchema = z
  .object({ ...counterpartyFields, isActive: z.boolean(), version: versionSchema })
  .strict();
export type CreateCounterpartyInput = z.infer<typeof createCounterpartySchema>;
export type UpdateCounterpartyInput = z.infer<typeof updateCounterpartySchema>;

/** Arama metni VKN veya e-posta olabilir; bu yüzden URL'de değil gövdede taşınır. */
export const searchCounterpartiesSchema = z
  .object({
    search: z.string().trim().max(100).default(''),
    /** BOTH kartlar hem müşteri hem tedarikçi filtresinde görünür. */
    type: z.enum(['CUSTOMER', 'VENDOR']).nullable().default(null),
    includeInactive: z.boolean().default(false),
    page: z.number().int().min(1).max(100_000).default(1),
    pageSize: z.number().int().min(1).max(100).default(50),
  })
  .strict();
export type SearchCounterpartiesInput = z.infer<typeof searchCounterpartiesSchema>;

export const counterpartySchema = z
  .object({
    id: uuidSchema,
    type: z.enum(COUNTERPARTY_TYPES),
    name: z.string(),
    taxNumber: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    iban: z.string().nullable(),
    paymentTermDays: z.number().int(),
    riskLimit: moneyStringSchema.nullable(),
    tags: z.array(z.string()),
    isActive: z.boolean(),
    version: versionSchema,
    /** Şirket ana para biriminde; artı bakiye cari bize borçlu demektir. */
    balance: moneyStringSchema,
  })
  .strict();
export type Counterparty = z.infer<typeof counterpartySchema>;
export const counterpartyListSchema = z.object({
  data: z.array(counterpartySchema),
  page: offsetPageSchema,
});
export type CounterpartyList = z.infer<typeof counterpartyListSchema>;

// --- Vergi oranları ---
/** NUMERIC(7,4) yüzde değeri: 0-100. */
export const percentStringSchema = z.string().regex(/^(100(\.0{1,4})?|\d{1,2}(\.\d{1,4})?)$/);
export const setTaxRateSchema = z
  .object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
    name: z.string().trim().min(2).max(120),
    rate: percentStringSchema,
    validFrom: isoDateSchema,
  })
  .strict();
export type SetTaxRateInput = z.infer<typeof setTaxRateSchema>;
export const taxRateSchema = z
  .object({
    id: uuidSchema,
    code: z.string(),
    name: z.string(),
    rate: percentStringSchema,
    validFrom: isoDateSchema,
    /** Dahil; `null` ise hâlâ geçerli. */
    validTo: isoDateSchema.nullable(),
    isSystem: z.boolean(),
  })
  .strict();
export type TaxRate = z.infer<typeof taxRateSchema>;
export const taxRateListSchema = z.object({ data: z.array(taxRateSchema) });
export const taxRateQuerySchema = z.object({ date: isoDateSchema.optional() }).strict();

// --- Kurlar ---
export const setExchangeRateSchema = z
  .object({
    currency: z.enum(CURRENCIES),
    rate: exchangeRateStringSchema,
    rateDate: isoDateSchema,
  })
  .strict();
export type SetExchangeRateInput = z.infer<typeof setExchangeRateSchema>;
export const importExchangeRatesSchema = z.object({ date: isoDateSchema }).strict();
export const exchangeRateSchema = z
  .object({
    id: uuidSchema,
    /** 1 birim `baseCurrency` = `rate` birim `quoteCurrency`. */
    baseCurrency: z.string(),
    quoteCurrency: z.string(),
    rate: exchangeRateStringSchema,
    rateDate: isoDateSchema,
    source: z.enum(EXCHANGE_RATE_SOURCES),
  })
  .strict();
export type ExchangeRate = z.infer<typeof exchangeRateSchema>;
export const exchangeRateListSchema = z.object({
  data: z.array(exchangeRateSchema),
  page: offsetPageSchema,
});
export type ExchangeRateList = z.infer<typeof exchangeRateListSchema>;
export const exchangeRateQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export const importedRatesSchema = z
  .object({
    /** Bültenin gerçek tarihi; tatilde istenen günden önceki iş günü olabilir. */
    rateDate: isoDateSchema,
    imported: z.array(z.string()),
    /** O gün için elle girilmiş kur varsa üzerine yazılmaz. */
    keptManual: z.array(z.string()),
  })
  .strict();
export type ImportedRates = z.infer<typeof importedRatesSchema>;
