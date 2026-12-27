/** ARCHITECTURE.md Bölüm 3'teki sabit değer kümeleri. */
export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const COUNTERPARTY_TYPES = ['CUSTOMER', 'VENDOR', 'BOTH'] as const;
export type CounterpartyType = (typeof COUNTERPARTY_TYPES)[number];

export const ENTRY_STATUSES = ['DRAFT', 'POSTED'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const FISCAL_PERIOD_STATUSES = ['OPEN', 'SOFT_CLOSED', 'LOCKED'] as const;
export type FiscalPeriodStatus = (typeof FISCAL_PERIOD_STATUSES)[number];

export const TREASURY_ACCOUNT_TYPES = ['CASH', 'BANK', 'POS'] as const;
export type TreasuryAccountType = (typeof TREASURY_ACCOUNT_TYPES)[number];

export const DOCUMENT_TYPES = [
  'INVOICE',
  'RECEIPT',
  'SELF_EMPLOYMENT_RECEIPT',
  'PRODUCER_RECEIPT',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/** Faz 6'da girilebilen türler; stopajlı belgeler henüz desteklenmez (ADR-008). */
export const ENTERABLE_DOCUMENT_TYPES = ['INVOICE', 'RECEIPT'] as const;
export type EnterableDocumentType = (typeof ENTERABLE_DOCUMENT_TYPES)[number];

/** INCOMING: gider/alış, OUTGOING: gelir/satış. */
export const DOCUMENT_DIRECTIONS = ['INCOMING', 'OUTGOING'] as const;
export type DocumentDirection = (typeof DOCUMENT_DIRECTIONS)[number];

export const LOCALES = ['tr', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'tr';

/** `currencies` tablosundaki satırlarla aynı küme. */
export const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const EXCHANGE_RATE_SOURCES = ['TCMB', 'MANUAL'] as const;
export type ExchangeRateSource = (typeof EXCHANGE_RATE_SOURCES)[number];

/** Fişte saklanan kur kaynağı. `BASE`: satır zaten şirketin ana para birimindedir, kur 1'dir. */
export const LINE_RATE_SOURCES = [...EXCHANGE_RATE_SOURCES, 'BASE'] as const;
export type LineRateSource = (typeof LINE_RATE_SOURCES)[number];

export const ENTRY_SOURCE_TYPES = [
  'MANUAL',
  'REVERSAL',
  'TRANSFER',
  'CHEQUE',
  'DOCUMENT',
  'PAYMENT',
] as const;
export type EntrySourceType = (typeof ENTRY_SOURCE_TYPES)[number];

export const CHEQUE_TYPES = ['CHEQUE', 'PROMISSORY_NOTE'] as const;
export type ChequeType = (typeof CHEQUE_TYPES)[number];

/** INCOMING: müşteriden alınan, OUTGOING: tedarikçiye verilen. */
export const CHEQUE_DIRECTIONS = ['INCOMING', 'OUTGOING'] as const;
export type ChequeDirection = (typeof CHEQUE_DIRECTIONS)[number];

export const CHEQUE_STATUSES = [
  'PORTFOLIO',
  'ENDORSED',
  'COLLECTED',
  'PAID',
  'RETURNED',
  'BOUNCED',
] as const;
export type ChequeStatus = (typeof CHEQUE_STATUSES)[number];

/** COLLECTION: müşteriden tahsilat, PAYMENT: tedarikçiye ödeme. */
export const PAYMENT_DIRECTIONS = ['COLLECTION', 'PAYMENT'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];

export const IMPORT_KINDS = ['COUNTERPARTIES', 'DOCUMENTS'] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

export const DOCUMENT_FILE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;
export type DocumentFileType = (typeof DOCUMENT_FILE_TYPES)[number];

/** PENDING: henüz yüklenmedi, VERIFIED: içerik denetimi geçti. */
export const FILE_SCAN_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type FileScanStatus = (typeof FILE_SCAN_STATUSES)[number];

export const OCR_STATUSES = [
  'QUEUED',
  'READY',
  'NEEDS_REVIEW',
  'MANUAL',
  'APPROVED',
  'DISCARDED',
] as const;
export type OcrStatus = (typeof OCR_STATUSES)[number];

export const STATEMENT_FORMATS = ['TABLE', 'MT940'] as const;
export type StatementFormat = (typeof STATEMENT_FORMATS)[number];

/** OPEN: henüz defterle bağlanmadı, IGNORED: kullanıcı bilerek ayırdı. */
export const BANK_LINE_STATUSES = ['OPEN', 'MATCHED', 'IGNORED'] as const;
export type BankLineStatus = (typeof BANK_LINE_STATUSES)[number];

/** ENTRY: önceden girilmiş fiş, PAYMENT: yeni tahsilat/ödeme, RECEIPT: yeni gelir/gider fişi. */
export const BANK_MATCH_KINDS = ['ENTRY', 'PAYMENT', 'RECEIPT'] as const;
export type BankMatchKind = (typeof BANK_MATCH_KINDS)[number];

export const INBOX_ATTACHMENT_STATUSES = ['ACCEPTED', 'DUPLICATE', 'REJECTED'] as const;
export type InboxAttachmentStatus = (typeof INBOX_ATTACHMENT_STATUSES)[number];

export const EINVOICE_PROVIDERS = ['disabled', 'fake'] as const;
export type EInvoiceProviderName = (typeof EINVOICE_PROVIDERS)[number];
export const EINVOICE_KINDS = ['EINVOICE', 'EARCHIVE'] as const;
export type EInvoiceKind = (typeof EINVOICE_KINDS)[number];
/** QUEUED: entegratöre ulaştığı doğrulanmadı; aynı belge güvenle yeniden gönderilebilir. */
export const EINVOICE_STATUSES = ['QUEUED', 'SENT', 'ACCEPTED', 'REJECTED'] as const;
export type EInvoiceStatus = (typeof EINVOICE_STATUSES)[number];
