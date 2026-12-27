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
