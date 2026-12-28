import {
  ACCOUNT_TYPES,
  BANK_LINE_STATUSES,
  BANK_MATCH_KINDS,
  BILLING_PROVIDERS,
  CHEQUE_DIRECTIONS,
  CHEQUE_STATUSES,
  CHEQUE_TYPES,
  COUNTERPARTY_TYPES,
  DOCUMENT_DIRECTIONS,
  DOCUMENT_FILE_TYPES,
  EINVOICE_KINDS,
  EINVOICE_STATUSES,
  ENTERABLE_DOCUMENT_TYPES,
  ENTRY_SOURCE_TYPES,
  ENTRY_STATUSES,
  EXCHANGE_RATE_SOURCES,
  FILE_SCAN_STATUSES,
  FISCAL_PERIOD_STATUSES,
  INBOX_ATTACHMENT_STATUSES,
  INBOX_REJECTIONS,
  LINE_RATE_SOURCES,
  PLAN_CODES,
  OCR_STATUSES,
  REPORT_EXPORT_STATUSES,
  REPORT_FORMATS,
  REPORT_TYPES,
  STATEMENT_FORMATS,
  SUBSCRIPTION_STATUSES,
  TENANT_FEATURES,
  TENANT_EXPORT_STATUSES,
  type ReportQuery,
  type OcrResult,
  type ReviewFields,
  TREASURY_ACCOUNT_TYPES,
  type FieldChange,
} from '@on-muhasebe/shared';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  pgView,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * Tablo tanımları (ARCHITECTURE.md Bölüm 3). RLS politikaları, yetkiler ve tetikleyiciler
 * `drizzle/0002_rls_ve_yetkiler.sql` içindedir; yeni tablo aynı üçünü kendi migration'ında taşır.
 */
const id = () => uuid('id').primaryKey().defaultRandom();
const time = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => time('created_at').notNull().defaultNow();

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    fullName: text('full_name').notNull(),
    emailVerifiedAt: time('email_verified_at'),
    mfaSecretEnc: text('mfa_secret_enc'),
    mfaEnabled: boolean('mfa_enabled').notNull().default(false),
    /** Son kabul edilen TOTP zaman dilimi; aynı kod ikinci kez kullanılamaz. */
    mfaLastStep: bigint('mfa_last_step', { mode: 'number' }),
    isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    check('users_email_lower', sql`${t.email} = lower(${t.email})`),
    check('users_mfa_secret', sql`NOT ${t.mfaEnabled} OR ${t.mfaSecretEnc} IS NOT NULL`),
  ],
);

export const roles = pgTable(
  'roles',
  {
    id: id(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    scope: text('scope', { enum: ['TENANT', 'COMPANY'] }).notNull(),
  },
  (t) => [check('roles_scope', sql`${t.scope} IN ('TENANT', 'COMPANY')`)],
);

export const tenants = pgTable(
  'tenants',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    status: text('status', { enum: ['ACTIVE', 'SUSPENDED'] })
      .notNull()
      .default('ACTIVE'),
    countryCode: text('country_code').notNull().default('TR'),
    /** Yalnızca platform yöneticisi değiştirir (ADR-014). */
    disabledFeatures: text('disabled_features', { enum: TENANT_FEATURES })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: createdAt(),
  },
  (t) => [
    check('tenants_status', sql`${t.status} IN ('ACTIVE', 'SUSPENDED')`),
    check(
      'tenants_disabled_features',
      sql`${t.disabledFeatures} <@ ARRAY[${sql.raw(TENANT_FEATURES.map((value) => `'${value}'`).join(', '))}]::text[]`,
    ),
  ],
);

/** Kullanım koşulları ve aydınlatma metni kabulü. Yalnızca eklenir. */
export const legalAcceptances = pgTable(
  'legal_acceptances',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    version: text('version').notNull(),
    acceptedAt: time('accepted_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.version] })],
);

export const tenantMemberships = pgTable(
  'tenant_memberships',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    /** Yalnızca TENANT_OWNER için dolu; şirket rolleri company_permissions içindedir. */
    roleId: uuid('role_id').references(() => roles.id),
    status: text('status', { enum: ['ACTIVE', 'DISABLED'] })
      .notNull()
      .default('ACTIVE'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('tenant_memberships_tenant_user').on(t.tenantId, t.userId),
    index('tenant_memberships_user').on(t.userId),
    index('tenant_memberships_status').on(t.tenantId, t.status),
    check('tenant_memberships_status_check', sql`${t.status} IN ('ACTIVE', 'DISABLED')`),
  ],
);

export const companies = pgTable(
  'companies',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    legalName: text('legal_name').notNull(),
    taxOffice: text('tax_office'),
    taxNumber: text('tax_number'),
    baseCurrency: text('base_currency').notNull().default('TRY'),
    /** Hesap döneminin başladığı ay (1-12). */
    fiscalYearStart: smallint('fiscal_year_start').notNull().default(1),
    timezone: text('timezone').notNull().default('Europe/Istanbul'),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    // Şirket tablolarının bileşik yabancı anahtarları buraya bağlanır (ADR-002).
    unique('companies_tenant_id').on(t.tenantId, t.id),
    unique('companies_tenant_tax_number').on(t.tenantId, t.taxNumber),
    check('companies_fiscal_year_start', sql`${t.fiscalYearStart} BETWEEN 1 AND 12`),
  ],
);

export const companyPermissions = pgTable(
  'company_permissions',
  {
    id: id(),
    tenantId: uuid('tenant_id').notNull(),
    userId: uuid('user_id').notNull(),
    companyId: uuid('company_id').notNull(),
    permissionSet: text('permission_set')
      .notNull()
      .references(() => roles.code),
    createdAt: createdAt(),
  },
  (t) => [
    unique('company_permissions_company_user').on(t.tenantId, t.companyId, t.userId),
    index('company_permissions_user').on(t.tenantId, t.userId),
    foreignKey({
      name: 'company_permissions_company_fk',
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
    }),
    foreignKey({
      name: 'company_permissions_member_fk',
      columns: [t.tenantId, t.userId],
      foreignColumns: [tenantMemberships.tenantId, tenantMemberships.userId],
    }),
    check('company_permissions_scope', sql`${t.permissionSet} <> 'TENANT_OWNER'`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    activeTenantId: uuid('active_tenant_id').references(() => tenants.id),
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent'),
    mfaVerifiedAt: time('mfa_verified_at'),
    /** Platform panelinin ayrı doğrulamasından sonraki son işlem; 15 dakika sonra geçersizdir. */
    platformSeenAt: time('platform_seen_at'),
    /** Yöneticinin açtığı destek erişimi. Tek başına yetki vermez; her istekte yeniden doğrulanır. */
    breakGlassId: uuid('break_glass_id').references((): AnyPgColumn => breakGlassSessions.id),
    createdAt: createdAt(),
    expiresAt: time('expires_at').notNull(),
    revokedAt: time('revoked_at'),
  },
  (t) => [index('sessions_user').on(t.userId, t.createdAt.desc())],
);

/** E-posta doğrulama ve parola sıfırlama bağlantıları. */
export const userTokens = pgTable(
  'user_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    purpose: text('purpose', { enum: ['EMAIL_VERIFICATION', 'PASSWORD_RESET'] }).notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: createdAt(),
    expiresAt: time('expires_at').notNull(),
    usedAt: time('used_at'),
  },
  (t) => [
    index('user_tokens_user').on(t.userId, t.purpose),
    check('user_tokens_purpose', sql`${t.purpose} IN ('EMAIL_VERIFICATION', 'PASSWORD_RESET')`),
  ],
);

export const mfaRecoveryCodes = pgTable(
  'mfa_recovery_codes',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    codeHash: text('code_hash').notNull(),
    usedAt: time('used_at'),
  },
  (t) => [unique('mfa_recovery_codes_user_code').on(t.userId, t.codeHash)],
);

export const invitations = pgTable(
  'invitations',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    companyId: uuid('company_id'),
    email: text('email').notNull(),
    roleCode: text('role_code')
      .notNull()
      .references(() => roles.code),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    expiresAt: time('expires_at').notNull(),
    acceptedAt: time('accepted_at'),
    revokedAt: time('revoked_at'),
  },
  (t) => [
    index('invitations_scope').on(t.tenantId, t.companyId, t.createdAt.desc()),
    uniqueIndex('invitations_pending')
      .on(t.tenantId, sql`coalesce(${t.companyId}, ${t.tenantId})`, t.email)
      .where(sql`${t.acceptedAt} IS NULL AND ${t.revokedAt} IS NULL`),
    foreignKey({
      name: 'invitations_company_fk',
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
    }),
    // Sahip daveti tenant geneli, diğer her davet tek bir şirket içindir.
    check('invitations_role', sql`(${t.roleCode} = 'TENANT_OWNER') = (${t.companyId} IS NULL)`),
  ],
);

/** Yalnızca ekleme yapılır; UPDATE ve DELETE tetikleyiciyle de engellidir. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    tenantId: uuid('tenant_id').references(() => tenants.id),
    companyId: uuid('company_id'),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id'),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    ipHash: text('ip_hash'),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_scope').on(t.tenantId, t.companyId, t.createdAt.desc()),
    index('audit_logs_actor').on(t.actorUserId, t.createdAt.desc()),
    foreignKey({
      name: 'audit_logs_company_fk',
      columns: [t.tenantId, t.companyId],
      foreignColumns: [companies.tenantId, companies.id],
    }),
    check('audit_logs_company_scope', sql`${t.companyId} IS NULL OR ${t.tenantId} IS NOT NULL`),
  ],
);

export const idempotencyRecords = pgTable(
  'idempotency_records',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    key: uuid('key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: text('status', { enum: ['COMPLETED'] }).notNull(),
    responseCode: smallint('response_code').notNull(),
    responseJson: jsonb('response_json'),
    expiresAt: time('expires_at').notNull(),
  },
  (t) => [unique('idempotency_records_key').on(t.tenantId, t.userId, t.key)],
);

/** Sistem geneli liste; uygulama rolü yalnızca okur. */
export const currencies = pgTable(
  'currencies',
  {
    code: text('code').primaryKey(),
    name: text('name').notNull(),
    /** Kuruş hanesi. */
    minorUnit: smallint('minor_unit').notNull(),
  },
  (t) => [
    check('currencies_code', sql`${t.code} ~ '^[A-Z]{3}$'`),
    check('currencies_minor_unit', sql`${t.minorUnit} BETWEEN 0 AND 4`),
  ],
);

const companyScope = {
  tenantId: uuid('tenant_id').notNull(),
  companyId: uuid('company_id').notNull(),
};
const companyFk = (name: string, t: { tenantId: AnyPgColumn; companyId: AnyPgColumn }) =>
  foreignKey({
    name,
    columns: [t.tenantId, t.companyId],
    foreignColumns: [companies.tenantId, companies.id],
  });

export const accounts = pgTable(
  'accounts',
  {
    id: id(),
    ...companyScope,
    code: text('code').notNull(),
    name: text('name').notNull(),
    type: text('type', { enum: ACCOUNT_TYPES }).notNull(),
    parentId: uuid('parent_id'),
    /** Varsayılan planla gelen hesap. */
    isSystem: boolean('is_system').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('accounts_company_id').on(t.tenantId, t.companyId, t.id),
    unique('accounts_company_code').on(t.tenantId, t.companyId, t.code),
    companyFk('accounts_company_fk', t),
    foreignKey({
      name: 'accounts_parent_fk',
      columns: [t.tenantId, t.companyId, t.parentId],
      foreignColumns: [t.tenantId, t.companyId, t.id],
    }),
    check(
      'accounts_type',
      sql`${t.type} IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')`,
    ),
    check('accounts_code', sql`${t.code} ~ '^[0-9]+([.][0-9]+)*$'`),
    check('accounts_parent', sql`${t.parentId} <> ${t.id}`),
  ],
);

export const counterparties = pgTable(
  'counterparties',
  {
    id: id(),
    ...companyScope,
    type: text('type', { enum: COUNTERPARTY_TYPES }).notNull(),
    name: text('name').notNull(),
    taxNumber: text('tax_number'),
    email: text('email'),
    phone: text('phone'),
    iban: text('iban'),
    paymentTermDays: smallint('payment_term_days').notNull().default(0),
    /** Şirket ana para biriminde; boşsa limit yoktur. */
    riskLimit: numeric('risk_limit', { precision: 19, scale: 4 }),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('counterparties_company_id').on(t.tenantId, t.companyId, t.id),
    unique('counterparties_company_tax_number').on(t.tenantId, t.companyId, t.taxNumber),
    index('counterparties_company_name').on(t.tenantId, t.companyId, t.name),
    companyFk('counterparties_company_fk', t),
    check('counterparties_type', sql`${t.type} IN ('CUSTOMER', 'VENDOR', 'BOTH')`),
    check('counterparties_term', sql`${t.paymentTermDays} BETWEEN 0 AND 365`),
    check('counterparties_risk_limit', sql`${t.riskLimit} >= 0`),
  ],
);

/**
 * `tenant_id` ve `company_id` boşsa satır sistem genelidir. Aynı kod ve kapsamda tarih aralıkları
 * çakışamaz; geçmiş satır değiştirilemez (0004 numaralı migration).
 */
export const taxRates = pgTable(
  'tax_rates',
  {
    id: id(),
    tenantId: uuid('tenant_id'),
    companyId: uuid('company_id'),
    countryCode: text('country_code').notNull().default('TR'),
    code: text('code').notNull(),
    name: text('name').notNull(),
    rate: numeric('rate', { precision: 7, scale: 4 }).notNull(),
    validFrom: date('valid_from').notNull(),
    validTo: date('valid_to'),
    createdAt: createdAt(),
  },
  (t) => [
    index('tax_rates_scope').on(t.tenantId, t.companyId, t.validFrom.desc()),
    companyFk('tax_rates_company_fk', t),
    check('tax_rates_scope_check', sql`(${t.tenantId} IS NULL) = (${t.companyId} IS NULL)`),
    check('tax_rates_rate', sql`${t.rate} BETWEEN 0 AND 100`),
    check('tax_rates_dates', sql`${t.validTo} >= ${t.validFrom}`),
  ],
);

/** 1 birim `base_currency` = `rate` birim `quote_currency` (şirketin ana para birimi). */
export const exchangeRates = pgTable(
  'exchange_rates',
  {
    id: id(),
    ...companyScope,
    baseCurrency: text('base_currency')
      .notNull()
      .references(() => currencies.code),
    quoteCurrency: text('quote_currency')
      .notNull()
      .references(() => currencies.code),
    rate: numeric('rate', { precision: 19, scale: 8 }).notNull(),
    rateDate: date('rate_date').notNull(),
    source: text('source', { enum: EXCHANGE_RATE_SOURCES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('exchange_rates_day').on(
      t.tenantId,
      t.companyId,
      t.baseCurrency,
      t.quoteCurrency,
      t.rateDate,
    ),
    index('exchange_rates_scope').on(t.tenantId, t.companyId, t.rateDate.desc()),
    companyFk('exchange_rates_company_fk', t),
    check('exchange_rates_rate', sql`${t.rate} > 0`),
    check('exchange_rates_pair', sql`${t.baseCurrency} <> ${t.quoteCurrency}`),
    check('exchange_rates_source', sql`${t.source} IN ('TCMB', 'MANUAL')`),
  ],
);

const amount = (name: string) => numeric(name, { precision: 19, scale: 4 });
/** Sabit değer kümesi için CHECK; değerler koddan gelir, dış girdi değildir. */
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} IN (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

/** Satırı olmayan ay `OPEN` sayılır. `LOCKED` geri açılamaz (0006 numaralı migration). */
export const fiscalPeriods = pgTable(
  'fiscal_periods',
  {
    id: id(),
    ...companyScope,
    year: smallint('year').notNull(),
    month: smallint('month').notNull(),
    status: text('status', { enum: FISCAL_PERIOD_STATUSES }).notNull().default('OPEN'),
    closedBy: uuid('closed_by').references(() => users.id),
    closedAt: time('closed_at'),
  },
  (t) => [
    unique('fiscal_periods_month').on(t.tenantId, t.companyId, t.year, t.month),
    index('fiscal_periods_status').on(t.tenantId, t.status),
    companyFk('fiscal_periods_company_fk', t),
    check('fiscal_periods_month_range', sql`${t.month} BETWEEN 1 AND 12`),
    check('fiscal_periods_status', oneOf(t.status, FISCAL_PERIOD_STATUSES)),
    check(
      'fiscal_periods_closed',
      sql`(${t.status} = 'OPEN') = (${t.closedAt} IS NULL) AND (${t.closedAt} IS NULL) = (${t.closedBy} IS NULL)`,
    ),
  ],
);

/** Boşluksuz fiş numarası; numarayı onay tetikleyicisi verir. */
export const entryCounters = pgTable(
  'entry_counters',
  {
    ...companyScope,
    fiscalYear: smallint('fiscal_year').notNull(),
    lastNo: integer('last_no').notNull(),
  },
  (t) => [
    primaryKey({ name: 'entry_counters_pk', columns: [t.tenantId, t.companyId, t.fiscalYear] }),
    companyFk('entry_counters_company_fk', t),
  ],
);

/**
 * Fiş her zaman `DRAFT` olarak eklenir; onay ayrı bir güncellemedir. Denge, dönem, numara ve
 * değişmezlik kuralları 0006 numaralı migration'daki tetikleyicilerdedir (ADR-003, ADR-007).
 */
export const journalEntries = pgTable(
  'journal_entries',
  {
    id: id(),
    ...companyScope,
    fiscalYear: smallint('fiscal_year'),
    entryNo: integer('entry_no'),
    documentDate: date('document_date'),
    transactionDate: date('transaction_date').notNull(),
    dueDate: date('due_date'),
    postedAt: time('posted_at'),
    description: text('description').notNull(),
    status: text('status', { enum: ENTRY_STATUSES }).notNull().default('DRAFT'),
    reversalOfId: uuid('reversal_of_id'),
    sourceType: text('source_type', { enum: ENTRY_SOURCE_TYPES }).notNull(),
    sourceId: uuid('source_id'),
    /** `SOFT_CLOSED` döneme kaydın gerekçesi. */
    overrideReason: text('override_reason'),
    idempotencyKey: uuid('idempotency_key').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('journal_entries_company_id').on(t.tenantId, t.companyId, t.id),
    unique('journal_entries_no').on(t.tenantId, t.companyId, t.fiscalYear, t.entryNo),
    unique('journal_entries_idempotency').on(t.tenantId, t.companyId, t.idempotencyKey),
    // Bir fiş yalnızca bir kez ters çevrilir.
    uniqueIndex('journal_entries_reversal')
      .on(t.tenantId, t.companyId, t.reversalOfId)
      .where(sql`${t.reversalOfId} IS NOT NULL`),
    index('journal_entries_date').on(
      t.tenantId,
      t.companyId,
      t.transactionDate.desc(),
      t.id.desc(),
    ),
    index('journal_entries_status').on(t.tenantId, t.status),
    companyFk('journal_entries_company_fk', t),
    foreignKey({
      name: 'journal_entries_reversal_fk',
      columns: [t.tenantId, t.companyId, t.reversalOfId],
      foreignColumns: [t.tenantId, t.companyId, t.id],
    }),
    check('journal_entries_status', oneOf(t.status, ENTRY_STATUSES)),
    check('journal_entries_source', oneOf(t.sourceType, ENTRY_SOURCE_TYPES)),
    check(
      'journal_entries_reversal_source',
      sql`(${t.sourceType} = 'REVERSAL') = (${t.reversalOfId} IS NOT NULL)`,
    ),
    check(
      'journal_entries_posted',
      sql`num_nonnulls(${t.postedAt}, ${t.fiscalYear}, ${t.entryNo}) = CASE ${t.status} WHEN 'POSTED' THEN 3 ELSE 0 END`,
    ),
  ],
);

export const journalLines = pgTable(
  'journal_lines',
  {
    id: id(),
    ...companyScope,
    journalEntryId: uuid('journal_entry_id').notNull(),
    lineNo: smallint('line_no').notNull(),
    description: text('description'),
    accountId: uuid('account_id').notNull(),
    counterpartyId: uuid('counterparty_id'),
    debit: amount('debit').notNull(),
    credit: amount('credit').notNull(),
    currency: text('currency')
      .notNull()
      .references(() => currencies.code),
    exchangeRate: numeric('exchange_rate', { precision: 19, scale: 8 }).notNull(),
    rateDate: date('rate_date').notNull(),
    rateSource: text('rate_source', { enum: LINE_RATE_SOURCES }).notNull(),
    baseDebit: amount('base_debit').notNull(),
    baseCredit: amount('base_credit').notNull(),
  },
  (t) => [
    unique('journal_lines_no').on(t.tenantId, t.companyId, t.journalEntryId, t.lineNo),
    index('journal_lines_account').on(t.tenantId, t.companyId, t.accountId),
    index('journal_lines_counterparty').on(t.tenantId, t.companyId, t.counterpartyId),
    companyFk('journal_lines_company_fk', t),
    foreignKey({
      name: 'journal_lines_entry_fk',
      columns: [t.tenantId, t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.tenantId, journalEntries.companyId, journalEntries.id],
    }),
    foreignKey({
      name: 'journal_lines_account_fk',
      columns: [t.tenantId, t.companyId, t.accountId],
      foreignColumns: [accounts.tenantId, accounts.companyId, accounts.id],
    }),
    foreignKey({
      name: 'journal_lines_counterparty_fk',
      columns: [t.tenantId, t.companyId, t.counterpartyId],
      foreignColumns: [counterparties.tenantId, counterparties.companyId, counterparties.id],
    }),
    // Yalnızca bir taraf dolu ve artı; ana para birimi tutarı da aynı taraftadır.
    check(
      'journal_lines_side',
      sql`(${t.debit} > 0 AND ${t.baseDebit} > 0 AND ${t.credit} = 0 AND ${t.baseCredit} = 0)
        OR (${t.credit} > 0 AND ${t.baseCredit} > 0 AND ${t.debit} = 0 AND ${t.baseDebit} = 0)`,
    ),
    check('journal_lines_rate', sql`${t.exchangeRate} > 0`),
    check('journal_lines_rate_source', oneOf(t.rateSource, LINE_RATE_SOURCES)),
    check(
      'journal_lines_base',
      sql`${t.rateSource} <> 'BASE' OR (${t.exchangeRate} = 1 AND ${t.debit} = ${t.baseDebit} AND ${t.credit} = ${t.baseCredit})`,
    ),
  ],
);

/** Her kayıt kendi alt hesabına bağlıdır; bakiyeyi yalnızca fiş onayı değiştirir. */
export const treasuryAccounts = pgTable(
  'treasury_accounts',
  {
    id: id(),
    ...companyScope,
    type: text('type', { enum: TREASURY_ACCOUNT_TYPES }).notNull(),
    accountId: uuid('account_id').notNull(),
    name: text('name').notNull(),
    bankName: text('bank_name'),
    iban: text('iban'),
    currency: text('currency')
      .notNull()
      .references(() => currencies.code),
    currentBalance: amount('current_balance').notNull().default('0'),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('treasury_accounts_company_id').on(t.tenantId, t.companyId, t.id),
    unique('treasury_accounts_account').on(t.tenantId, t.companyId, t.accountId),
    companyFk('treasury_accounts_company_fk', t),
    foreignKey({
      name: 'treasury_accounts_account_fk',
      columns: [t.tenantId, t.companyId, t.accountId],
      foreignColumns: [accounts.tenantId, accounts.companyId, accounts.id],
    }),
    check('treasury_accounts_type', oneOf(t.type, TREASURY_ACCOUNT_TYPES)),
  ],
);

export const chequesNotes = pgTable(
  'cheques_notes',
  {
    id: id(),
    ...companyScope,
    type: text('type', { enum: CHEQUE_TYPES }).notNull(),
    direction: text('direction', { enum: CHEQUE_DIRECTIONS }).notNull(),
    serialNo: text('serial_no').notNull(),
    bankName: text('bank_name'),
    counterpartyId: uuid('counterparty_id').notNull(),
    endorsedToCounterpartyId: uuid('endorsed_to_counterparty_id'),
    issueDate: date('issue_date').notNull(),
    dueDate: date('due_date').notNull(),
    amount: amount('amount').notNull(),
    currency: text('currency')
      .notNull()
      .references(() => currencies.code),
    status: text('status', { enum: CHEQUE_STATUSES }).notNull().default('PORTFOLIO'),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cheques_notes_company_id').on(t.tenantId, t.companyId, t.id),
    index('cheques_notes_due').on(t.tenantId, t.companyId, t.dueDate.desc()),
    index('cheques_notes_status').on(t.tenantId, t.status),
    companyFk('cheques_notes_company_fk', t),
    foreignKey({
      name: 'cheques_notes_counterparty_fk',
      columns: [t.tenantId, t.companyId, t.counterpartyId],
      foreignColumns: [counterparties.tenantId, counterparties.companyId, counterparties.id],
    }),
    foreignKey({
      name: 'cheques_notes_endorsed_fk',
      columns: [t.tenantId, t.companyId, t.endorsedToCounterpartyId],
      foreignColumns: [counterparties.tenantId, counterparties.companyId, counterparties.id],
    }),
    check('cheques_notes_type', oneOf(t.type, CHEQUE_TYPES)),
    check('cheques_notes_direction', oneOf(t.direction, CHEQUE_DIRECTIONS)),
    check('cheques_notes_status', oneOf(t.status, CHEQUE_STATUSES)),
    check('cheques_notes_amount', sql`${t.amount} > 0`),
    check('cheques_notes_dates', sql`${t.dueDate} >= ${t.issueDate}`),
  ],
);

/**
 * Çekin her durum değişikliği ve fişi. Durum, fiş onaylanınca uygulanır; fiş ters çevrilince
 * `from_status` geri gelir. İlk kayıtta `from_status` boştur.
 */
export const chequeMovements = pgTable(
  'cheque_movements',
  {
    id: id(),
    ...companyScope,
    chequeId: uuid('cheque_id').notNull(),
    seq: smallint('seq').notNull(),
    fromStatus: text('from_status', { enum: CHEQUE_STATUSES }),
    toStatus: text('to_status', { enum: CHEQUE_STATUSES }).notNull(),
    endorsedToCounterpartyId: uuid('endorsed_to_counterparty_id'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('cheque_movements_seq').on(t.tenantId, t.companyId, t.chequeId, t.seq),
    unique('cheque_movements_entry').on(t.tenantId, t.companyId, t.journalEntryId),
    companyFk('cheque_movements_company_fk', t),
    foreignKey({
      name: 'cheque_movements_cheque_fk',
      columns: [t.tenantId, t.companyId, t.chequeId],
      foreignColumns: [chequesNotes.tenantId, chequesNotes.companyId, chequesNotes.id],
    }),
    foreignKey({
      name: 'cheque_movements_entry_fk',
      columns: [t.tenantId, t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.tenantId, journalEntries.companyId, journalEntries.id],
    }),
    foreignKey({
      name: 'cheque_movements_endorsed_fk',
      columns: [t.tenantId, t.companyId, t.endorsedToCounterpartyId],
      foreignColumns: [counterparties.tenantId, counterparties.companyId, counterparties.id],
    }),
  ],
);

/**
 * Gelir/gider belgesi. Durum saklanmaz; bağlı yevmiye fişinden okunur (ADR-008). Yazılan belge
 * değişmez, yalnızca taslak fişiyle birlikte silinebilir.
 */
export const financialDocuments = pgTable(
  'financial_documents',
  {
    id: id(),
    ...companyScope,
    direction: text('direction', { enum: DOCUMENT_DIRECTIONS }).notNull(),
    documentType: text('document_type', { enum: ENTERABLE_DOCUMENT_TYPES }).notNull(),
    documentNo: text('document_no'),
    documentDate: date('document_date').notNull(),
    dueDate: date('due_date').notNull(),
    counterpartyId: uuid('counterparty_id'),
    currency: text('currency')
      .notNull()
      .references(() => currencies.code),
    netTotal: amount('net_total').notNull(),
    vatTotal: amount('vat_total').notNull(),
    payableTotal: amount('payable_total').notNull(),
    /** Belge girilirken kapatıldıysa ödemenin yapıldığı kasa/banka. */
    paidTreasuryAccountId: uuid('paid_treasury_account_id'),
    journalEntryId: uuid('journal_entry_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('financial_documents_company_id').on(t.tenantId, t.companyId, t.id),
    unique('financial_documents_entry').on(t.tenantId, t.companyId, t.journalEntryId),
    index('financial_documents_date').on(
      t.tenantId,
      t.companyId,
      t.documentDate.desc(),
      t.id.desc(),
    ),
    index('financial_documents_due').on(t.tenantId, t.companyId, t.dueDate),
    // Cari süzgeci ve mükerrer fatura denetimi.
    index('financial_documents_counterparty').on(
      t.tenantId,
      t.companyId,
      t.counterpartyId,
      sql`upper(${t.documentNo})`,
    ),
    companyFk('financial_documents_company_fk', t),
    foreignKey({
      name: 'financial_documents_counterparty_fk',
      columns: [t.tenantId, t.companyId, t.counterpartyId],
      foreignColumns: [counterparties.tenantId, counterparties.companyId, counterparties.id],
    }),
    foreignKey({
      name: 'financial_documents_treasury_fk',
      columns: [t.tenantId, t.companyId, t.paidTreasuryAccountId],
      foreignColumns: [treasuryAccounts.tenantId, treasuryAccounts.companyId, treasuryAccounts.id],
    }),
    foreignKey({
      name: 'financial_documents_entry_fk',
      columns: [t.tenantId, t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.tenantId, journalEntries.companyId, journalEntries.id],
    }),
    check('financial_documents_direction', oneOf(t.direction, DOCUMENT_DIRECTIONS)),
    check('financial_documents_type', oneOf(t.documentType, ENTERABLE_DOCUMENT_TYPES)),
    check(
      'financial_documents_invoice',
      sql`${t.documentType} <> 'INVOICE' OR (${t.documentNo} IS NOT NULL AND ${t.counterpartyId} IS NOT NULL)`,
    ),
    check(
      'financial_documents_settled',
      sql`num_nonnulls(${t.counterpartyId}, ${t.paidTreasuryAccountId}) > 0`,
    ),
    check('financial_documents_dates', sql`${t.dueDate} >= ${t.documentDate}`),
    check(
      'financial_documents_totals',
      sql`${t.netTotal} > 0 AND ${t.vatTotal} >= 0 AND ${t.payableTotal} = ${t.netTotal} + ${t.vatTotal}`,
    ),
  ],
);

export const financialDocumentLines = pgTable(
  'financial_document_lines',
  {
    id: id(),
    ...companyScope,
    documentId: uuid('document_id').notNull(),
    lineNo: smallint('line_no').notNull(),
    description: text('description').notNull(),
    accountId: uuid('account_id').notNull(),
    quantity: amount('quantity').notNull(),
    unitPrice: amount('unit_price').notNull(),
    netAmount: amount('net_amount').notNull(),
    taxRateId: uuid('tax_rate_id').references(() => taxRates.id),
    vatAmount: amount('vat_amount').notNull(),
    vatExemptionReason: text('vat_exemption_reason'),
  },
  (t) => [
    unique('financial_document_lines_no').on(t.tenantId, t.companyId, t.documentId, t.lineNo),
    companyFk('financial_document_lines_company_fk', t),
    foreignKey({
      name: 'financial_document_lines_document_fk',
      columns: [t.tenantId, t.companyId, t.documentId],
      foreignColumns: [
        financialDocuments.tenantId,
        financialDocuments.companyId,
        financialDocuments.id,
      ],
    }),
    foreignKey({
      name: 'financial_document_lines_account_fk',
      columns: [t.tenantId, t.companyId, t.accountId],
      foreignColumns: [accounts.tenantId, accounts.companyId, accounts.id],
    }),
    check(
      'financial_document_lines_amounts',
      sql`${t.quantity} > 0 AND ${t.unitPrice} > 0 AND ${t.netAmount} > 0 AND ${t.vatAmount} >= 0`,
    ),
    // KDV'siz satırın gerekçesi zorunludur; istisna "%0 oran" sayılmaz.
    check(
      'financial_document_lines_exemption',
      sql`(${t.taxRateId} IS NULL) = (${t.vatExemptionReason} IS NOT NULL) AND (${t.taxRateId} IS NOT NULL OR ${t.vatAmount} = 0)`,
    ),
  ],
);

/** Bir cari hareketinin (tahsilat, ödeme, çek) belgeye mahsup edilen kısmı. */
export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    id: id(),
    ...companyScope,
    documentId: uuid('document_id').notNull(),
    journalEntryId: uuid('journal_entry_id').notNull(),
    amount: amount('amount').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('payment_allocations_pair').on(t.tenantId, t.companyId, t.documentId, t.journalEntryId),
    index('payment_allocations_entry').on(t.tenantId, t.companyId, t.journalEntryId),
    companyFk('payment_allocations_company_fk', t),
    foreignKey({
      name: 'payment_allocations_document_fk',
      columns: [t.tenantId, t.companyId, t.documentId],
      foreignColumns: [
        financialDocuments.tenantId,
        financialDocuments.companyId,
        financialDocuments.id,
      ],
    }),
    foreignKey({
      name: 'payment_allocations_entry_fk',
      columns: [t.tenantId, t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.tenantId, journalEntries.companyId, journalEntries.id],
    }),
    check('payment_allocations_amount', sql`${t.amount} > 0`),
  ],
);

/** Geçerli eşleştirmeler; tanımı ve kuralları 0008 numaralı migration'dadır. */
export const activeAllocations = pgView('active_allocations', {
  id: uuid('id').notNull(),
  ...companyScope,
  documentId: uuid('document_id').notNull(),
  journalEntryId: uuid('journal_entry_id').notNull(),
  amount: amount('amount').notNull(),
}).existing();

/** Belgenin fişten okunan durumu ve kalan tutarı (0008). */
export const documentStates = pgView('document_states', {
  documentId: uuid('document_id').notNull(),
  ...companyScope,
  status: text('status', { enum: ['DRAFT', 'POSTED', 'REVERSED'] }).notNull(),
  openAmount: amount('open_amount').notNull(),
}).existing();

/** Yüklenen belge dosyası. İçerik denetlenmeden (`VERIFIED`) hiçbir yerde kullanılmaz (ADR-009). */
export const documentFiles = pgTable(
  'document_files',
  {
    id: id(),
    ...companyScope,
    /** Denetim geçince sunucunun taşıdığı kalıcı yol. */
    s3Key: text('s3_key'),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type', { enum: DOCUMENT_FILE_TYPES }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256Hash: text('sha256_hash'),
    scanStatus: text('scan_status', { enum: FILE_SCAN_STATUSES }).notNull().default('PENDING'),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('document_files_company_id').on(t.tenantId, t.companyId, t.id),
    index('document_files_hash').on(t.tenantId, t.companyId, t.sha256Hash),
    companyFk('document_files_company_fk', t),
    check('document_files_type', oneOf(t.mimeType, DOCUMENT_FILE_TYPES)),
    check('document_files_scan', oneOf(t.scanStatus, FILE_SCAN_STATUSES)),
    check('document_files_size', sql`${t.sizeBytes} BETWEEN 1 AND 15728640`),
    check(
      'document_files_verified',
      sql`${t.scanStatus} <> 'VERIFIED' OR (${t.s3Key} IS NOT NULL AND ${t.sha256Hash} IS NOT NULL)`,
    ),
  ],
);

export interface OcrSuggestion {
  fields: ReviewFields;
  confidences: Record<string, number>;
}
export interface OcrCorrection {
  at: string;
  by: string;
  changes: FieldChange[];
}

/** Belgenin okunması ve incelenmesi. Deftere yalnızca kullanıcı onayı yazar. */
export const ocrExtractions = pgTable(
  'ocr_extractions',
  {
    id: id(),
    ...companyScope,
    documentFileId: uuid('document_file_id').notNull(),
    status: text('status', { enum: OCR_STATUSES }).notNull(),
    /** Yeniden okuma isteğinde artar; eski denemenin geç gelen sonucu yok sayılır. */
    attempt: integer('attempt').notNull().default(1),
    queuedAt: time('queued_at').notNull().defaultNow(),
    failureCode: text('failure_code'),
    /** Worker'ın sonucu ve ondan çıkan öneri; bir kez yazılır, değişmez. */
    rawJson: jsonb('raw_json').$type<OcrResult>(),
    suggestedJson: jsonb('suggested_json').$type<OcrSuggestion>(),
    /** Kullanıcının üzerinde çalıştığı güncel alanlar. */
    normalizedFieldsJson: jsonb('normalized_fields_json').$type<ReviewFields>().notNull(),
    /** Yalnızca eklenir: kim, ne zaman, hangi alanı neyden neye değiştirdi. */
    correctionsJson: jsonb('corrections_json').$type<OcrCorrection[]>().notNull().default([]),
    overallConfidence: numeric('overall_confidence', { precision: 5, scale: 4 }),
    /** Onaylanırken kullanıcının kabul ettiği mükerrer uyarısının belgesi. */
    duplicateOfDocumentId: uuid('duplicate_of_document_id'),
    financialDocumentId: uuid('financial_document_id'),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: time('reviewed_at'),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('ocr_extractions_file').on(t.tenantId, t.companyId, t.documentFileId),
    unique('ocr_extractions_document').on(t.tenantId, t.companyId, t.financialDocumentId),
    index('ocr_extractions_date').on(t.tenantId, t.companyId, t.createdAt.desc(), t.id.desc()),
    index('ocr_extractions_status').on(t.tenantId, t.status),
    companyFk('ocr_extractions_company_fk', t),
    foreignKey({
      name: 'ocr_extractions_file_fk',
      columns: [t.tenantId, t.companyId, t.documentFileId],
      foreignColumns: [documentFiles.tenantId, documentFiles.companyId, documentFiles.id],
    }),
    foreignKey({
      name: 'ocr_extractions_document_fk',
      columns: [t.tenantId, t.companyId, t.financialDocumentId],
      foreignColumns: [
        financialDocuments.tenantId,
        financialDocuments.companyId,
        financialDocuments.id,
      ],
    }),
    foreignKey({
      name: 'ocr_extractions_duplicate_fk',
      columns: [t.tenantId, t.companyId, t.duplicateOfDocumentId],
      foreignColumns: [
        financialDocuments.tenantId,
        financialDocuments.companyId,
        financialDocuments.id,
      ],
    }),
    check('ocr_extractions_status', oneOf(t.status, OCR_STATUSES)),
    // İnsan onayı olmadan kesin kayda bağlanamaz.
    check(
      'ocr_extractions_approved',
      sql`(${t.status} = 'APPROVED') = (${t.financialDocumentId} IS NOT NULL) AND (${t.status} <> 'APPROVED' OR ${t.reviewedBy} IS NOT NULL)`,
    ),
  ],
);

/** Üretilen rapor dosyaları (ADR-010). Sonuçlanan satır değişmez. */
export const reportSnapshots = pgTable(
  'report_snapshots',
  {
    id: id(),
    ...companyScope,
    reportType: text('report_type', { enum: REPORT_TYPES }).notNull(),
    format: text('format', { enum: REPORT_FORMATS }).notNull(),
    filtersJson: jsonb('filters_json').$type<Omit<ReportQuery, 'type'>>().notNull(),
    status: text('status', { enum: REPORT_EXPORT_STATUSES }).notNull().default('QUEUED'),
    failureCode: text('failure_code'),
    dataCutoffAt: time('data_cutoff_at'),
    fileS3Key: text('file_s3_key'),
    sha256Hash: text('sha256_hash'),
    generatedBy: uuid('generated_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('report_snapshots_date').on(t.tenantId, t.companyId, t.createdAt.desc(), t.id.desc()),
    index('report_snapshots_status').on(t.tenantId, t.status),
    companyFk('report_snapshots_company_fk', t),
    check('report_snapshots_type', oneOf(t.reportType, REPORT_TYPES)),
    check('report_snapshots_format', oneOf(t.format, REPORT_FORMATS)),
    check('report_snapshots_status', oneOf(t.status, REPORT_EXPORT_STATUSES)),
    check(
      'report_snapshots_ready',
      sql`num_nonnulls(${t.dataCutoffAt}, ${t.fileS3Key}, ${t.sha256Hash}) = CASE ${t.status} WHEN 'READY' THEN 3 ELSE 0 END`,
    ),
    check(
      'report_snapshots_failed',
      sql`(${t.status} = 'FAILED') = (${t.failureCode} IS NOT NULL)`,
    ),
  ],
);

/** Plan kataloğu (ADR-012). Herkes okur, yalnızca platform yöneticisi değiştirir. */
export const plans = pgTable(
  'plans',
  {
    code: text('code', { enum: PLAN_CODES }).primaryKey(),
    companyLimit: integer('company_limit').notNull(),
    userLimit: integer('user_limit').notNull(),
    monthlyOcrLimit: integer('monthly_ocr_limit').notNull(),
    storageLimitBytes: bigint('storage_limit_bytes', { mode: 'number' }).notNull(),
    /** Boşsa plan satın alınamaz. */
    monthlyPrice: numeric('monthly_price', { precision: 19, scale: 4 }),
    currency: text('currency')
      .notNull()
      .default('TRY')
      .references(() => currencies.code),
    /** Ödeme sağlayıcısındaki fiyat planının kodu. */
    providerPlanRef: text('provider_plan_ref'),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    check('plans_code', oneOf(t.code, PLAN_CODES)),
    check(
      'plans_limits',
      sql`least(${t.companyLimit}, ${t.userLimit}, ${t.monthlyOcrLimit}, ${t.storageLimitBytes}) > 0`,
    ),
    check('plans_price', sql`${t.monthlyPrice} > 0`),
  ],
);

/** Sağlayıcıdaki her abonelik denemesi. Webhook tenant'ı yalnızca buradan bulur. */
export const billingAgreements = pgTable(
  'billing_agreements',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    provider: text('provider', { enum: BILLING_PROVIDERS }).notNull(),
    planCode: text('plan_code', { enum: PLAN_CODES })
      .notNull()
      .references(() => plans.code),
    /** Satın alma anındaki fiyat; plan fiyatı sonradan değişse de aynı kalır. */
    amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
    currency: text('currency')
      .notNull()
      .references(() => currencies.code),
    checkoutToken: text('checkout_token'),
    subscriptionRef: text('subscription_ref'),
    status: text('status', { enum: ['PENDING', 'ACTIVE', 'CANCELED'] })
      .notNull()
      .default('PENDING'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('billing_agreements_tenant_id').on(t.tenantId, t.id),
    unique('billing_agreements_ref').on(t.provider, t.subscriptionRef),
    index('billing_agreements_status').on(t.tenantId, t.status),
    check('billing_agreements_provider', sql`${t.provider} IN ('fake', 'iyzico')`),
    check('billing_agreements_status', sql`${t.status} IN ('PENDING', 'ACTIVE', 'CANCELED')`),
  ],
);

/** Her tenant'ın tek aboneliği. Satırı aynı zamanda kota sayımının kilididir. */
export const subscriptions = pgTable(
  'subscriptions',
  {
    tenantId: uuid('tenant_id')
      .primaryKey()
      .references(() => tenants.id),
    planCode: text('plan_code', { enum: PLAN_CODES })
      .notNull()
      .references(() => plans.code),
    status: text('status', { enum: SUBSCRIPTION_STATUSES }).notNull(),
    periodStart: time('period_start').notNull().defaultNow(),
    periodEnd: time('period_end').notNull(),
    agreementId: uuid('agreement_id'),
  },
  (t) => [
    foreignKey({
      name: 'subscriptions_agreement_fk',
      columns: [t.tenantId, t.agreementId],
      foreignColumns: [billingAgreements.tenantId, billingAgreements.id],
    }),
    check('subscriptions_status', oneOf(t.status, SUBSCRIPTION_STATUSES)),
    check('subscriptions_period', sql`${t.periodEnd} > ${t.periodStart}`),
  ],
);

/** Aylık kullanım. Toplam depolama bütün ayların toplamıdır; belge silinmediği için azalmaz. */
export const usageCounters = pgTable(
  'usage_counters',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    /** Ayın ilk günü (Türkiye saati). */
    month: date('month').notNull(),
    ocrCount: integer('ocr_count').notNull().default(0),
    storageBytes: bigint('storage_bytes', { mode: 'number' }).notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'usage_counters_pk', columns: [t.tenantId, t.month] }),
    check('usage_counters_values', sql`least(${t.ocrCount}, ${t.storageBytes}) >= 0`),
  ],
);

/** İşlenen sağlayıcı bildirimleri. Benzersizlik yalnızca imzalanan alanlara dayanır. */
export const billingEvents = pgTable(
  'billing_events',
  {
    id: id(),
    tenantId: uuid('tenant_id').notNull(),
    agreementId: uuid('agreement_id').notNull(),
    provider: text('provider', { enum: BILLING_PROVIDERS }).notNull(),
    type: text('type', { enum: ['PAYMENT_SUCCEEDED', 'PAYMENT_FAILED'] }).notNull(),
    orderRef: text('order_ref').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('billing_events_once').on(t.provider, t.type, t.orderRef),
    index('billing_events_date').on(t.tenantId, t.createdAt.desc()),
    foreignKey({
      name: 'billing_events_agreement_fk',
      columns: [t.tenantId, t.agreementId],
      foreignColumns: [billingAgreements.tenantId, billingAgreements.id],
    }),
    check('billing_events_type', sql`${t.type} IN ('PAYMENT_SUCCEEDED', 'PAYMENT_FAILED')`),
  ],
);

/** Tahsil edilen dönemler; yalnızca eklenir. Aynı sipariş ikinci kez süre kazandıramaz. */
export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: id(),
    tenantId: uuid('tenant_id').notNull(),
    agreementId: uuid('agreement_id').notNull(),
    provider: text('provider', { enum: BILLING_PROVIDERS }).notNull(),
    orderRef: text('order_ref').notNull(),
    planCode: text('plan_code', { enum: PLAN_CODES }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 4 }).notNull(),
    currency: text('currency').notNull(),
    /** Boşsa ödeme alınmış ama geçerli aboneliğe ait olmadığı için süre verilmemiştir. */
    periodStart: time('period_start'),
    periodEnd: time('period_end'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('subscription_payments_order').on(t.provider, t.orderRef),
    index('subscription_payments_date').on(t.tenantId, t.createdAt.desc()),
    foreignKey({
      name: 'subscription_payments_agreement_fk',
      columns: [t.tenantId, t.agreementId],
      foreignColumns: [billingAgreements.tenantId, billingAgreements.id],
    }),
    check(
      'subscription_payments_period',
      sql`num_nonnulls(${t.periodStart}, ${t.periodEnd}) IN (0, 2)`,
    ),
  ],
);

/** Destek talebi ve ona bağlı tek süreli erişim (ADR-012). Durum bu kolonlardan hesaplanır. */
export const breakGlassSessions = pgTable(
  'break_glass_sessions',
  {
    id: id(),
    ...companyScope,
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    adminUserId: uuid('admin_user_id').references(() => users.id),
    adminReason: text('admin_reason'),
    approvedBy: uuid('approved_by').references(() => users.id),
    approvedAt: time('approved_at'),
    expiresAt: time('expires_at'),
    endedAt: time('ended_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('break_glass_sessions_date').on(t.tenantId, t.createdAt.desc()),
    companyFk('break_glass_sessions_company_fk', t),
    check(
      'break_glass_sessions_admin',
      sql`(${t.adminUserId} IS NULL) = (${t.adminReason} IS NULL)`,
    ),
    check(
      'break_glass_sessions_approval',
      sql`num_nonnulls(${t.approvedBy}, ${t.approvedAt}, ${t.expiresAt}) IN (0, 3) AND (${t.approvedBy} IS NULL OR ${t.adminUserId} IS NOT NULL)`,
    ),
    check('break_glass_sessions_self', sql`${t.approvedBy} <> ${t.adminUserId}`),
    check(
      'break_glass_sessions_duration',
      sql`${t.expiresAt} > ${t.approvedAt} AND ${t.expiresAt} <= ${t.approvedAt} + interval '2 hours'`,
    ),
  ],
);

/** Tenant'ın bütün verisini taşıyan ZIP. Dosya 7 gün sonra silinir, kaydı kalır. */
export const tenantExports = pgTable(
  'tenant_exports',
  {
    id: id(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id),
    status: text('status', { enum: TENANT_EXPORT_STATUSES }).notNull().default('QUEUED'),
    fileS3Key: text('file_s3_key'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    expiresAt: time('expires_at'),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('tenant_exports_date').on(t.tenantId, t.createdAt.desc()),
    uniqueIndex('tenant_exports_single')
      .on(t.tenantId)
      .where(sql`${t.status} = 'QUEUED'`),
    check('tenant_exports_status', oneOf(t.status, TENANT_EXPORT_STATUSES)),
    check(
      'tenant_exports_ready',
      sql`num_nonnulls(${t.fileS3Key}, ${t.sizeBytes}, ${t.expiresAt}) = CASE ${t.status} WHEN 'READY' THEN 3 ELSE 0 END`,
    ),
  ],
);

// --- Banka mutabakatı (ADR-013) ---

/** İçe aktarılan ekstre. Dosyanın kendisi saklanmaz; hareketleri `bank_statement_lines` tutar. */
export const bankStatements = pgTable(
  'bank_statements',
  {
    id: id(),
    ...companyScope,
    treasuryAccountId: uuid('treasury_account_id').notNull(),
    format: text('format', { enum: STATEMENT_FORMATS }).notNull(),
    fileName: text('file_name').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('bank_statements_company_id').on(t.tenantId, t.companyId, t.id),
    index('bank_statements_date').on(t.tenantId, t.companyId, t.createdAt.desc()),
    companyFk('bank_statements_company_fk', t),
    foreignKey({
      name: 'bank_statements_treasury_fk',
      columns: [t.tenantId, t.companyId, t.treasuryAccountId],
      foreignColumns: [treasuryAccounts.tenantId, treasuryAccounts.companyId, treasuryAccounts.id],
    }),
    check('bank_statements_format', oneOf(t.format, STATEMENT_FORMATS)),
  ],
);

/** Banka hareketi. Durumu saklanmaz; `bank_line_states` görünümünden okunur. */
export const bankStatementLines = pgTable(
  'bank_statement_lines',
  {
    id: id(),
    ...companyScope,
    statementId: uuid('statement_id').notNull(),
    treasuryAccountId: uuid('treasury_account_id').notNull(),
    transactionDate: date('transaction_date').notNull(),
    /** Artı: giren, eksi: çıkan para; hesabın para biriminde. */
    amount: amount('amount').notNull(),
    description: text('description').notNull(),
    reference: text('reference'),
    counterIban: text('counter_iban'),
    /** Tarih, tutar ve metnin özeti; aynı içerikli hareketler dosyadaki sırasıyla ayrılır. */
    fingerprint: text('fingerprint').notNull(),
    occurrence: smallint('occurrence').notNull(),
    ignoredAt: time('ignored_at'),
  },
  (t) => [
    unique('bank_statement_lines_company_id').on(t.tenantId, t.companyId, t.id),
    unique('bank_statement_lines_once').on(
      t.tenantId,
      t.companyId,
      t.treasuryAccountId,
      t.fingerprint,
      t.occurrence,
    ),
    index('bank_statement_lines_date').on(
      t.tenantId,
      t.companyId,
      t.transactionDate.desc(),
      t.id.desc(),
    ),
    index('bank_statement_lines_statement').on(t.tenantId, t.companyId, t.statementId),
    companyFk('bank_statement_lines_company_fk', t),
    foreignKey({
      name: 'bank_statement_lines_statement_fk',
      columns: [t.tenantId, t.companyId, t.statementId],
      foreignColumns: [bankStatements.tenantId, bankStatements.companyId, bankStatements.id],
    }),
    foreignKey({
      name: 'bank_statement_lines_treasury_fk',
      columns: [t.tenantId, t.companyId, t.treasuryAccountId],
      foreignColumns: [treasuryAccounts.tenantId, treasuryAccounts.companyId, treasuryAccounts.id],
    }),
    check('bank_statement_lines_amount', sql`${t.amount} <> 0`),
  ],
);

/** Açıklamadaki metne göre gelir/gider hesabı öneren kural. Silinmez, kapatılır. */
export const bankRules = pgTable(
  'bank_rules',
  {
    id: id(),
    ...companyScope,
    name: text('name').notNull(),
    keyword: text('keyword').notNull(),
    direction: text('direction', { enum: DOCUMENT_DIRECTIONS }).notNull(),
    accountId: uuid('account_id').notNull(),
    taxCode: text('tax_code'),
    vatExemptionReason: text('vat_exemption_reason'),
    isActive: boolean('is_active').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    unique('bank_rules_company_id').on(t.tenantId, t.companyId, t.id),
    companyFk('bank_rules_company_fk', t),
    foreignKey({
      name: 'bank_rules_account_fk',
      columns: [t.tenantId, t.companyId, t.accountId],
      foreignColumns: [accounts.tenantId, accounts.companyId, accounts.id],
    }),
    check('bank_rules_direction', oneOf(t.direction, DOCUMENT_DIRECTIONS)),
    check('bank_rules_tax', sql`num_nonnulls(${t.taxCode}, ${t.vatExemptionReason}) = 1`),
  ],
);

/** Kuralın toplu uygulanması; oluşturduğu taslaklar birlikte geri alınabilir. */
export const bankRuleRuns = pgTable(
  'bank_rule_runs',
  {
    id: id(),
    ...companyScope,
    ruleId: uuid('rule_id').notNull(),
    lineCount: integer('line_count').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    undoneAt: time('undone_at'),
  },
  (t) => [
    unique('bank_rule_runs_company_id').on(t.tenantId, t.companyId, t.id),
    index('bank_rule_runs_date').on(t.tenantId, t.companyId, t.createdAt.desc()),
    companyFk('bank_rule_runs_company_fk', t),
    foreignKey({
      name: 'bank_rule_runs_rule_fk',
      columns: [t.tenantId, t.companyId, t.ruleId],
      foreignColumns: [bankRules.tenantId, bankRules.companyId, bankRules.id],
    }),
  ],
);

/** Hareket ile fişin bağı. Taslak fiş silinince kendiliğinden kalkar ve hareket yeniden açılır. */
export const bankMatches = pgTable(
  'bank_matches',
  {
    id: id(),
    ...companyScope,
    lineId: uuid('line_id').notNull(),
    treasuryAccountId: uuid('treasury_account_id').notNull(),
    journalEntryId: uuid('journal_entry_id').notNull(),
    kind: text('kind', { enum: BANK_MATCH_KINDS }).notNull(),
    ruleRunId: uuid('rule_run_id'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('bank_matches_line').on(t.tenantId, t.companyId, t.lineId),
    // Virman iki bankada birer harekettir; aynı hesapta bir fiş tek harekete bağlanır.
    unique('bank_matches_entry').on(t.tenantId, t.companyId, t.journalEntryId, t.treasuryAccountId),
    index('bank_matches_run').on(t.tenantId, t.companyId, t.ruleRunId),
    companyFk('bank_matches_company_fk', t),
    foreignKey({
      name: 'bank_matches_line_fk',
      columns: [t.tenantId, t.companyId, t.lineId],
      foreignColumns: [
        bankStatementLines.tenantId,
        bankStatementLines.companyId,
        bankStatementLines.id,
      ],
    }),
    foreignKey({
      name: 'bank_matches_treasury_fk',
      columns: [t.tenantId, t.companyId, t.treasuryAccountId],
      foreignColumns: [treasuryAccounts.tenantId, treasuryAccounts.companyId, treasuryAccounts.id],
    }),
    foreignKey({
      name: 'bank_matches_entry_fk',
      columns: [t.tenantId, t.companyId, t.journalEntryId],
      foreignColumns: [journalEntries.tenantId, journalEntries.companyId, journalEntries.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'bank_matches_run_fk',
      columns: [t.tenantId, t.companyId, t.ruleRunId],
      foreignColumns: [bankRuleRuns.tenantId, bankRuleRuns.companyId, bankRuleRuns.id],
    }),
    check('bank_matches_kind', oneOf(t.kind, BANK_MATCH_KINDS)),
  ],
);

/** Hareketin durumu; tanımı 0016 numaralı migration'dadır. */
export const bankLineStates = pgView('bank_line_states', {
  lineId: uuid('line_id').notNull(),
  ...companyScope,
  status: text('status', { enum: BANK_LINE_STATUSES }).notNull(),
  /** Yalnızca geçerli eşleşmenin kimliği; fişi ters çevrilen bağ sayılmaz. */
  matchId: uuid('match_id'),
}).existing();

// --- E-posta ile belge toplama (ADR-013) ---

/** Şirketin gelen e-posta adresi. Adres anahtar + imzadan yeniden kurulur; yenilenince eskisi kapanır. */
export const inboxAddresses = pgTable(
  'inbox_addresses',
  {
    id: id(),
    ...companyScope,
    addressKey: text('address_key').notNull().unique(),
    /** Gelen belgelerin yükleyeni olarak bu kullanıcı yazılır. */
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    revokedAt: time('revoked_at'),
  },
  (t) => [
    unique('inbox_addresses_company_id').on(t.tenantId, t.companyId, t.id),
    uniqueIndex('inbox_addresses_active')
      .on(t.tenantId, t.companyId)
      .where(sql`${t.revokedAt} IS NULL`),
    companyFk('inbox_addresses_company_fk', t),
  ],
);

export const inboxMessages = pgTable(
  'inbox_messages',
  {
    id: id(),
    ...companyScope,
    addressId: uuid('address_id').notNull(),
    /** Sağlayıcının ileti kimliği; yinelenen bildirim ikinci kez işlenmez. */
    messageRef: text('message_ref').notNull(),
    sender: text('sender').notNull(),
    subject: text('subject').notNull(),
    receivedAt: time('received_at').notNull().defaultNow(),
  },
  (t) => [
    unique('inbox_messages_company_id').on(t.tenantId, t.companyId, t.id),
    unique('inbox_messages_once').on(t.tenantId, t.companyId, t.messageRef),
    index('inbox_messages_date').on(t.tenantId, t.companyId, t.receivedAt.desc()),
    companyFk('inbox_messages_company_fk', t),
    foreignKey({
      name: 'inbox_messages_address_fk',
      columns: [t.tenantId, t.companyId, t.addressId],
      foreignColumns: [inboxAddresses.tenantId, inboxAddresses.companyId, inboxAddresses.id],
    }),
  ],
);

export const inboxAttachments = pgTable(
  'inbox_attachments',
  {
    id: id(),
    ...companyScope,
    messageId: uuid('message_id').notNull(),
    position: smallint('position').notNull(),
    fileName: text('file_name').notNull(),
    status: text('status', { enum: INBOX_ATTACHMENT_STATUSES }).notNull(),
    reason: text('reason', { enum: INBOX_REJECTIONS }),
    documentFileId: uuid('document_file_id'),
  },
  (t) => [
    unique('inbox_attachments_position').on(t.tenantId, t.companyId, t.messageId, t.position),
    companyFk('inbox_attachments_company_fk', t),
    foreignKey({
      name: 'inbox_attachments_message_fk',
      columns: [t.tenantId, t.companyId, t.messageId],
      foreignColumns: [inboxMessages.tenantId, inboxMessages.companyId, inboxMessages.id],
    }),
    foreignKey({
      name: 'inbox_attachments_file_fk',
      columns: [t.tenantId, t.companyId, t.documentFileId],
      foreignColumns: [documentFiles.tenantId, documentFiles.companyId, documentFiles.id],
    }),
    check('inbox_attachments_status', oneOf(t.status, INBOX_ATTACHMENT_STATUSES)),
    check(
      'inbox_attachments_result',
      sql`(${t.status} = 'REJECTED') = (${t.reason} IS NOT NULL) AND (${t.status} = 'REJECTED') = (${t.documentFileId} IS NULL)`,
    ),
  ],
);

// --- e-Fatura / e-Arşiv entegratör sınırı (ADR-013) ---

/** Entegratöre verilen belge. Satırın kimliği ETTN'dir: yeniden gönderim ikinci fatura kesmez. */
export const einvoiceSubmissions = pgTable(
  'einvoice_submissions',
  {
    id: id(),
    ...companyScope,
    documentId: uuid('document_id').notNull(),
    provider: text('provider').notNull(),
    kind: text('kind', { enum: EINVOICE_KINDS }).notNull(),
    status: text('status', { enum: EINVOICE_STATUSES }).notNull().default('QUEUED'),
    failureCode: text('failure_code'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('einvoice_submissions_company_id').on(t.tenantId, t.companyId, t.id),
    // Reddedilen belge yeniden gönderilebilir; geçerli gönderim tektir.
    uniqueIndex('einvoice_submissions_active')
      .on(t.tenantId, t.companyId, t.documentId)
      .where(sql`${t.status} <> 'REJECTED'`),
    index('einvoice_submissions_date').on(t.tenantId, t.companyId, t.createdAt.desc()),
    index('einvoice_submissions_status').on(t.tenantId, t.status),
    companyFk('einvoice_submissions_company_fk', t),
    foreignKey({
      name: 'einvoice_submissions_document_fk',
      columns: [t.tenantId, t.companyId, t.documentId],
      foreignColumns: [
        financialDocuments.tenantId,
        financialDocuments.companyId,
        financialDocuments.id,
      ],
    }),
    check('einvoice_submissions_kind', oneOf(t.kind, EINVOICE_KINDS)),
    check('einvoice_submissions_status', oneOf(t.status, EINVOICE_STATUSES)),
  ],
);

/** Entegratörün işlenen bildirimleri; yalnızca eklenir. */
export const einvoiceEvents = pgTable(
  'einvoice_events',
  {
    id: id(),
    ...companyScope,
    submissionId: uuid('submission_id').notNull(),
    eventRef: text('event_ref').notNull(),
    status: text('status', { enum: EINVOICE_STATUSES }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('einvoice_events_once').on(t.tenantId, t.companyId, t.submissionId, t.eventRef),
    companyFk('einvoice_events_company_fk', t),
    foreignKey({
      name: 'einvoice_events_submission_fk',
      columns: [t.tenantId, t.companyId, t.submissionId],
      foreignColumns: [
        einvoiceSubmissions.tenantId,
        einvoiceSubmissions.companyId,
        einvoiceSubmissions.id,
      ],
    }),
    check('einvoice_events_status', oneOf(t.status, EINVOICE_STATUSES)),
  ],
);
