import { ACCOUNT_TYPES, COUNTERPARTY_TYPES, EXCHANGE_RATE_SOURCES } from '@on-muhasebe/shared';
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
    planId: uuid('plan_id'),
    countryCode: text('country_code').notNull().default('TR'),
    createdAt: createdAt(),
  },
  (t) => [check('tenants_status', sql`${t.status} IN ('ACTIVE', 'SUSPENDED')`)],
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
