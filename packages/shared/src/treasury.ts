import { z } from 'zod';
import {
  CHEQUE_DIRECTIONS,
  CHEQUE_STATUSES,
  CHEQUE_TYPES,
  type ChequeDirection,
  type ChequeStatus,
  CURRENCIES,
  TREASURY_ACCOUNT_TYPES,
} from './enums';
import { ibanSchema } from './identifiers';
import { overrideReasonSchema, positiveAmountSchema } from './journal';
import { offsetPageSchema, versionSchema } from './master-data';
import { isoDateSchema, moneyStringSchema, uuidSchema } from './schemas';

// --- Kasa, banka, POS ---
const treasuryFields = {
  name: z.string().trim().min(2).max(120),
  bankName: z.string().trim().min(2).max(120).nullable(),
  iban: ibanSchema.nullable(),
};
export const createTreasuryAccountSchema = z
  .object({
    type: z.enum(TREASURY_ACCOUNT_TYPES),
    currency: z.enum(CURRENCIES),
    ...treasuryFields,
  })
  .strict();
/** Tür ve para birimi değişmez: bağlı yevmiye hesabının anlamı değişirdi. */
export const updateTreasuryAccountSchema = z
  .object({ ...treasuryFields, isActive: z.boolean(), version: versionSchema })
  .strict();
export type CreateTreasuryAccountInput = z.infer<typeof createTreasuryAccountSchema>;
export type UpdateTreasuryAccountInput = z.infer<typeof updateTreasuryAccountSchema>;

export const treasuryAccountSchema = z
  .object({
    id: uuidSchema,
    type: z.enum(TREASURY_ACCOUNT_TYPES),
    accountId: uuidSchema,
    accountCode: z.string(),
    name: z.string(),
    bankName: z.string().nullable(),
    iban: z.string().nullable(),
    currency: z.string(),
    /** Saklanan özet bakiye, hesabın kendi para biriminde. */
    currentBalance: moneyStringSchema,
    /** Aynı bakiyenin yevmiyeden yeniden hesaplanmış hâli; farklıysa mutabakat bozulmuştur. */
    ledgerBalance: moneyStringSchema,
    isActive: z.boolean(),
    version: versionSchema,
  })
  .strict();
export type TreasuryAccount = z.infer<typeof treasuryAccountSchema>;
export const treasuryAccountListSchema = z.object({ data: z.array(treasuryAccountSchema) });

export const createTransferSchema = z
  .object({
    fromId: uuidSchema,
    toId: uuidSchema,
    /** Çıkan hesabın para biriminde. */
    amount: positiveAmountSchema,
    /** Giren hesabın para biriminde; yalnızca para birimleri farklıysa gönderilir. */
    toAmount: positiveAmountSchema.nullable().default(null),
    transactionDate: isoDateSchema,
    description: z.string().trim().max(300).nullable().default(null),
    overrideReason: overrideReasonSchema,
  })
  .strict()
  .refine(({ fromId, toId }) => fromId !== toId, { path: ['toId'] });
export type CreateTransferInput = z.infer<typeof createTransferSchema>;

// --- Çek ve senet ---
const CHEQUE_TRANSITIONS: Record<
  ChequeDirection,
  Partial<Record<ChequeStatus, readonly ChequeStatus[]>>
> = {
  INCOMING: {
    PORTFOLIO: ['COLLECTED', 'ENDORSED', 'BOUNCED', 'RETURNED'],
    ENDORSED: ['BOUNCED'],
  },
  OUTGOING: { PORTFOLIO: ['PAID', 'BOUNCED', 'RETURNED'] },
};
export function nextChequeStatuses(
  direction: ChequeDirection,
  status: ChequeStatus,
): readonly ChequeStatus[] {
  return CHEQUE_TRANSITIONS[direction][status] ?? [];
}

export const createChequeSchema = z
  .object({
    type: z.enum(CHEQUE_TYPES),
    direction: z.enum(CHEQUE_DIRECTIONS),
    serialNo: z.string().trim().min(1).max(40),
    bankName: z.string().trim().min(2).max(120).nullable(),
    counterpartyId: uuidSchema,
    /** Çekin alındığı veya verildiği gün; fişin işlem tarihidir. */
    issueDate: isoDateSchema,
    dueDate: isoDateSchema,
    amount: positiveAmountSchema,
    currency: z.enum(CURRENCIES),
    overrideReason: overrideReasonSchema,
  })
  .strict()
  .refine(({ issueDate, dueDate }) => dueDate >= issueDate, { path: ['dueDate'] });
export type CreateChequeInput = z.infer<typeof createChequeSchema>;

export const changeChequeStatusSchema = z
  .object({
    status: z.enum(['COLLECTED', 'PAID', 'ENDORSED', 'BOUNCED', 'RETURNED']),
    transactionDate: isoDateSchema,
    /** Tahsil ve ödemede zorunlu. */
    treasuryAccountId: uuidSchema.nullable().default(null),
    /** Ciroda zorunlu: çekin devredildiği cari. */
    endorsedToCounterpartyId: uuidSchema.nullable().default(null),
    version: versionSchema,
    overrideReason: overrideReasonSchema,
  })
  .strict()
  .refine(
    ({ status, treasuryAccountId }) =>
      ['COLLECTED', 'PAID'].includes(status) === (treasuryAccountId !== null),
    { path: ['treasuryAccountId'] },
  )
  .refine(
    ({ status, endorsedToCounterpartyId }) =>
      (status === 'ENDORSED') === (endorsedToCounterpartyId !== null),
    { path: ['endorsedToCounterpartyId'] },
  );
export type ChangeChequeStatusInput = z.infer<typeof changeChequeStatusSchema>;

export const chequeSchema = z
  .object({
    id: uuidSchema,
    type: z.enum(CHEQUE_TYPES),
    direction: z.enum(CHEQUE_DIRECTIONS),
    serialNo: z.string(),
    bankName: z.string().nullable(),
    counterpartyId: uuidSchema,
    counterpartyName: z.string(),
    endorsedToCounterpartyId: uuidSchema.nullable(),
    endorsedToCounterpartyName: z.string().nullable(),
    issueDate: isoDateSchema,
    dueDate: isoDateSchema,
    amount: moneyStringSchema,
    currency: z.string(),
    status: z.enum(CHEQUE_STATUSES),
    /** Onay bekleyen taslak fişi olan hareketin hedef durumu; o sürede yeni hareket yapılamaz. */
    pendingStatus: z.enum(CHEQUE_STATUSES).nullable(),
    version: versionSchema,
  })
  .strict();
export type Cheque = z.infer<typeof chequeSchema>;
export const chequeListSchema = z.object({ data: z.array(chequeSchema), page: offsetPageSchema });
export type ChequeList = z.infer<typeof chequeListSchema>;
export const chequeQuerySchema = z
  .object({
    direction: z.enum(CHEQUE_DIRECTIONS).optional(),
    status: z.enum(CHEQUE_STATUSES).optional(),
    /** Vade aralığı; iki uç da dahil. */
    dueFrom: isoDateSchema.optional(),
    dueTo: isoDateSchema.optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export type ChequeQuery = z.infer<typeof chequeQuerySchema>;
