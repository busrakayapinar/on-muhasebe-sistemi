/** docs/RBAC_MATRIX.md Bölüm 1. Roller sabittir. */
export const COMPANY_ROLES = [
  'COMPANY_ADMIN',
  'ACCOUNTANT',
  'FINANCE_STAFF',
  'READ_ONLY_AUDITOR',
] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

export const TENANT_ROLES = ['TENANT_OWNER', ...COMPANY_ROLES] as const;
export type TenantRole = (typeof TENANT_ROLES)[number];

/** Matrisin bu ana kadar uygulanan satırları. Listede olmayan izin yoktur (varsayılan reddet). */
const PERMISSION_ROLES = {
  'tenant.manage': ['TENANT_OWNER'],
  'tenant.export': ['TENANT_OWNER'],
  'billing.read': ['TENANT_OWNER'],
  'billing.manage': ['TENANT_OWNER'],
  'break_glass.approve': ['TENANT_OWNER'],
  'company.create': ['TENANT_OWNER'],
  /** Hesap planı, vergi, kur ve cari kartları okumak da bu izindir: matriste herkes görür. */
  'company.read': TENANT_ROLES,
  'company.manage': ['TENANT_OWNER', 'COMPANY_ADMIN'],
  'member.manage': ['TENANT_OWNER', 'COMPANY_ADMIN'],
  'account.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  'tax.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  /** Taslak fiş. Finans personeli yalnızca taslak yazar; onay `journal.post` ister. */
  'journal.draft': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'journal.post': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  'journal.reverse': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  'period.override': ['TENANT_OWNER', 'ACCOUNTANT'],
  'period.soft_close': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  'period.lock': ['TENANT_OWNER', 'ACCOUNTANT'],
  'treasury.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  /** Virman ve çek/senet: `journal.post` izni olmayan kullanıcının işlemi taslak kalır. */
  'treasury.transact': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'cheque.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'counterparty.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'counterparty.risk_limit': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  /** Cari ekstre, vade ve özet. */
  'report.read': TENANT_ROLES,
  /** RBAC_MATRIX Not 2: gelir-gider toplamlarını finans personeli göremez. */
  'report.performance': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'READ_ONLY_AUDITOR'],
  'report.export': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'READ_ONLY_AUDITOR'],
  'document.upload': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'document.read': TENANT_ROLES,
  /** Okunan alanları düzeltir; kesin kayda çevirmek `ocr.approve` ister. */
  'ocr.review': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'ocr.approve': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  /** RBAC_MATRIX Not 3: her niyet ayrıca kendi raporunun iznini ister. */
  'assistant.query': TENANT_ROLES,
  'import.run': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  /** `journal.post` izni olmayan kullanıcının oluşturduğu fiş taslak kalır. */
  'reconciliation.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT', 'FINANCE_STAFF'],
  'bank_rule.manage': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
  'inbox.manage': ['TENANT_OWNER', 'COMPANY_ADMIN'],
  'einvoice.send': ['TENANT_OWNER', 'COMPANY_ADMIN', 'ACCOUNTANT'],
} as const satisfies Record<string, readonly TenantRole[]>;

export type Permission = keyof typeof PERMISSION_ROLES;

export function hasPermission(role: TenantRole, permission: Permission): boolean {
  return (PERMISSION_ROLES[permission] as readonly TenantRole[]).includes(role);
}

/**
 * Onaylı destek erişiminin (break-glass) tamamı: yalnızca okuma. Kayıt, onay, dışa aktarma, yükleme
 * ve asistan kapalıdır (RBAC_MATRIX Bölüm 3).
 */
const SUPPORT_PERMISSIONS: readonly Permission[] = [
  'company.read',
  'report.read',
  'report.performance',
  'document.read',
];
export const supportCan = (permission: Permission) => SUPPORT_PERMISSIONS.includes(permission);

/** RBAC_MATRIX Not 1: CompanyAdmin, CompanyAdmin atayamaz. */
export function assignableRoles(actor: TenantRole): readonly CompanyRole[] {
  if (actor === 'TENANT_OWNER') return COMPANY_ROLES;
  if (actor === 'COMPANY_ADMIN') return COMPANY_ROLES.filter((role) => role !== 'COMPANY_ADMIN');
  return [];
}
