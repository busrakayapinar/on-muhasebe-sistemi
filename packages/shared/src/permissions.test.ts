import { describe, expect, it } from 'vitest';
import {
  assignableRoles,
  hasPermission,
  type Permission,
  supportCan,
  TENANT_ROLES,
} from './permissions';

// RBAC_MATRIX sırası: TenantOwner, CompanyAdmin, Accountant, FinanceStaff, ReadOnlyAuditor
const MATRIX: Record<Permission, boolean[]> = {
  'tenant.manage': [true, false, false, false, false],
  'tenant.export': [true, false, false, false, false],
  'billing.read': [true, false, false, false, false],
  'billing.manage': [true, false, false, false, false],
  'break_glass.approve': [true, false, false, false, false],
  'company.create': [true, false, false, false, false],
  'company.read': [true, true, true, true, true],
  'company.manage': [true, true, false, false, false],
  'member.manage': [true, true, false, false, false],
  'account.manage': [true, true, true, false, false],
  'tax.manage': [true, true, true, false, false],
  'journal.draft': [true, true, true, true, false],
  'journal.post': [true, true, true, false, false],
  'journal.reverse': [true, true, true, false, false],
  'period.override': [true, false, true, false, false],
  'period.soft_close': [true, true, true, false, false],
  'period.lock': [true, false, true, false, false],
  'treasury.manage': [true, true, true, false, false],
  'treasury.transact': [true, true, true, true, false],
  'cheque.manage': [true, true, true, true, false],
  'counterparty.manage': [true, true, true, true, false],
  'counterparty.risk_limit': [true, true, true, false, false],
  'report.read': [true, true, true, true, true],
  'report.performance': [true, true, true, false, true],
  'report.export': [true, true, true, false, true],
  'document.upload': [true, true, true, true, false],
  'document.read': [true, true, true, true, true],
  'ocr.review': [true, true, true, true, false],
  'ocr.approve': [true, true, true, false, false],
  'assistant.query': [true, true, true, true, true],
  'import.run': [true, true, true, true, false],
  'reconciliation.manage': [true, true, true, true, false],
  'bank_rule.manage': [true, true, true, false, false],
  'inbox.manage': [true, true, false, false, false],
  'einvoice.send': [true, true, true, false, false],
};

describe('izin matrisi', () => {
  it.each(Object.entries(MATRIX))('%s belgedeki tabloyla aynı', (permission, expected) => {
    expect(TENANT_ROLES.map((role) => hasPermission(role, permission as Permission))).toEqual(
      expected,
    );
  });

  it('destek erişimi yalnızca dört okuma iznini taşır', () => {
    expect((Object.keys(MATRIX) as Permission[]).filter(supportCan)).toEqual([
      'company.read',
      'report.read',
      'report.performance',
      'document.read',
    ]);
  });

  it('CompanyAdmin kendi seviyesinde rol atayamaz, diğerleri hiç atayamaz', () => {
    expect(assignableRoles('TENANT_OWNER')).toContain('COMPANY_ADMIN');
    expect(assignableRoles('COMPANY_ADMIN')).not.toContain('COMPANY_ADMIN');
    expect(assignableRoles('ACCOUNTANT')).toEqual([]);
  });
});
