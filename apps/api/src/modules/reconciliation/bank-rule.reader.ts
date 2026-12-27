import { Injectable } from '@nestjs/common';
import type { BankRule } from '@on-muhasebe/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { accounts, bankRules } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';

@Injectable()
export class BankRuleReader {
  async all(tx: Transaction, scope: CompanyScope, id?: string): Promise<BankRule[]> {
    const rows = await tx
      .select({ rule: bankRules, code: accounts.code, name: accounts.name })
      .from(bankRules)
      .innerJoin(
        accounts,
        and(
          eq(accounts.tenantId, bankRules.tenantId),
          eq(accounts.companyId, bankRules.companyId),
          eq(accounts.id, bankRules.accountId),
        ),
      )
      .where(
        and(
          eq(bankRules.tenantId, scope.tenantId),
          eq(bankRules.companyId, scope.companyId),
          id ? eq(bankRules.id, id) : undefined,
        ),
      )
      .orderBy(asc(bankRules.createdAt), asc(bankRules.id));
    return rows.map(({ rule, code, name }) => ({
      id: rule.id,
      name: rule.name,
      keyword: rule.keyword,
      direction: rule.direction,
      accountId: rule.accountId,
      accountCode: code,
      accountName: name,
      taxCode: rule.taxCode,
      vatExemptionReason: rule.vatExemptionReason,
      isActive: rule.isActive,
      version: rule.version,
    }));
  }
}
