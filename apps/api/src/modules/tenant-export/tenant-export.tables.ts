import {
  accounts,
  auditLogs,
  breakGlassSessions,
  chequeMovements,
  chequesNotes,
  companyPermissions,
  counterparties,
  documentFiles,
  exchangeRates,
  financialDocumentLines,
  financialDocuments,
  fiscalPeriods,
  invitations,
  journalEntries,
  journalLines,
  ocrExtractions,
  paymentAllocations,
  reportSnapshots,
  subscriptionPayments,
  subscriptions,
  taxRates,
  treasuryAccounts,
  usageCounters,
} from '../../infrastructure/database/schema';

/** Müşterinin işine yaramayan iç alanlar ve erişim sırları pakete girmez. */
export const HIDDEN_COLUMNS = new Set(['s3_key', 'file_s3_key', 'token_hash', 'ip_hash']);

/** Dosya adı tablo adıdır. Yeni şirket tablosu buraya eklenmezse entegrasyon testi uyarır. */
export const COMPANY_TABLES = [
  accounts,
  counterparties,
  taxRates,
  exchangeRates,
  fiscalPeriods,
  journalEntries,
  journalLines,
  treasuryAccounts,
  chequesNotes,
  chequeMovements,
  financialDocuments,
  financialDocumentLines,
  paymentAllocations,
  documentFiles,
  ocrExtractions,
  reportSnapshots,
  companyPermissions,
] as const;

export const TENANT_TABLES = [
  auditLogs,
  invitations,
  breakGlassSessions,
  subscriptions,
  subscriptionPayments,
  usageCounters,
] as const;

/** Pakete ayrıca özel sorguyla giren veya müşteri verisi olmayan tablolar. */
export const EXCLUDED_TABLES = [
  'companies',
  'tenant_memberships',
  'entry_counters',
  'idempotency_records',
  'billing_agreements',
  'billing_events',
  'tenant_exports',
];
export type ExportTable = (typeof COMPANY_TABLES)[number] | (typeof TENANT_TABLES)[number];
