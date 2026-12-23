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
  'company.create': ['TENANT_OWNER'],
  'company.read': TENANT_ROLES,
  'company.manage': ['TENANT_OWNER', 'COMPANY_ADMIN'],
  'member.manage': ['TENANT_OWNER', 'COMPANY_ADMIN'],
} as const satisfies Record<string, readonly TenantRole[]>;

export type Permission = keyof typeof PERMISSION_ROLES;

export function hasPermission(role: TenantRole, permission: Permission): boolean {
  return (PERMISSION_ROLES[permission] as readonly TenantRole[]).includes(role);
}

/** RBAC_MATRIX Not 1: CompanyAdmin, CompanyAdmin atayamaz. */
export function assignableRoles(actor: TenantRole): readonly CompanyRole[] {
  if (actor === 'TENANT_OWNER') return COMPANY_ROLES;
  if (actor === 'COMPANY_ADMIN') return COMPANY_ROLES.filter((role) => role !== 'COMPANY_ADMIN');
  return [];
}
