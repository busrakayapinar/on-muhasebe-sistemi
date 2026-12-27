import { Injectable } from '@nestjs/common';
import type {
  Company,
  CreateCompanyInput,
  TenantRole,
  UpdateCompanyInput,
} from '@on-muhasebe/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { TenantContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { companies, companyPermissions } from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { AccountService } from '../accounting';
import { QuotaService } from '../billing';

type CompanyRow = typeof companies.$inferSelect;

const toCompany = (row: CompanyRow, role: TenantRole): Company => ({
  id: row.id,
  legalName: row.legalName,
  taxOffice: row.taxOffice,
  taxNumber: row.taxNumber,
  baseCurrency: row.baseCurrency,
  version: row.version,
  role,
});

const auditView = ({ legalName, taxOffice, taxNumber }: CompanyRow) => ({
  legalName,
  taxOffice,
  taxNumber,
});

const rejectDuplicateTaxNumber = <T>(run: PromiseLike<T>): Promise<T> =>
  onConstraint(
    run,
    (constraint) => constraint === 'companies_tenant_tax_number',
    () =>
      new AppException(
        409,
        'COMPANY_ALREADY_EXISTS',
        'Bu vergi numarasıyla kayıtlı bir şirketiniz var.',
        [{ field: 'taxNumber', issue: 'DUPLICATE' }],
      ),
  );

@Injectable()
export class CompanyService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly accounts: AccountService,
    private readonly quota: QuotaService,
  ) {}

  /** Sahip tüm şirketleri, diğer üyeler yalnızca atandıklarını görür. */
  async list(scope: TenantContext): Promise<Company[]> {
    const rows = await this.database.withTenantContext(scope, (tx) =>
      tx
        .select({ company: companies, permissionSet: companyPermissions.permissionSet })
        .from(companies)
        .leftJoin(
          companyPermissions,
          and(
            eq(companyPermissions.tenantId, companies.tenantId),
            eq(companyPermissions.companyId, companies.id),
            eq(companyPermissions.userId, scope.userId),
          ),
        )
        .where(eq(companies.tenantId, scope.tenantId))
        .orderBy(asc(companies.legalName)),
    );
    return rows.flatMap(({ company, permissionSet }) => {
      const role = scope.role ?? (permissionSet as TenantRole | null);
      return role ? [toCompany(company, role)] : [];
    });
  }

  async get(scope: TenantContext): Promise<Company> {
    const row = await this.database.withTenantContext(scope, (tx) => this.find(tx, scope));
    return toCompany(row, scope.role as TenantRole);
  }

  async create(tx: Transaction, scope: TenantContext, input: CreateCompanyInput): Promise<Company> {
    await this.quota.reserve(tx, scope.tenantId, { company: 1 });
    const [row] = await rejectDuplicateTaxNumber(
      tx
        .insert(companies)
        .values({ ...input, tenantId: scope.tenantId })
        .returning()
        .execute(),
    );
    if (!row) throw new Error('Şirket oluşturulamadı');
    // Hesap planı yalnızca kendi şirketinin bağlamında yazılabilir. Şirketle aynı transaction'dadır:
    // plan yüklenemezse şirket de oluşmaz. Vergi oranları sistem genelidir, kopyalanmaz.
    await setContext(tx, { ...scope, companyId: row.id });
    const defaultAccounts = await this.accounts.insertDefaults(tx, {
      tenantId: scope.tenantId,
      companyId: row.id,
    });
    await setContext(tx, scope);
    await this.audit.record(tx, {
      action: 'company.created',
      entityType: 'company',
      entityId: row.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: row.id,
      after: { ...auditView(row), defaultAccounts },
    });
    return toCompany(row, scope.role as TenantRole);
  }

  async update(tx: Transaction, scope: TenantContext, input: UpdateCompanyInput): Promise<Company> {
    const before = await this.find(tx, scope);
    const { version, ...values } = input;
    const [row] = await rejectDuplicateTaxNumber(
      tx
        .update(companies)
        .set({ ...values, version: sql`${companies.version} + 1` })
        .where(
          and(
            eq(companies.tenantId, scope.tenantId),
            eq(companies.id, before.id),
            eq(companies.version, version),
          ),
        )
        .returning()
        .execute(),
    );
    if (!row) {
      throw new AppException(
        409,
        'VERSION_CONFLICT',
        'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
      );
    }
    await this.audit.record(tx, {
      action: 'company.updated',
      entityType: 'company',
      entityId: row.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: row.id,
      before: auditView(before),
      after: auditView(row),
    });
    return toCompany(row, scope.role as TenantRole);
  }

  private async find(tx: Transaction, scope: TenantContext): Promise<CompanyRow> {
    if (!scope.companyId) throw notFound();
    const [row] = await tx
      .select()
      .from(companies)
      .where(and(eq(companies.tenantId, scope.tenantId), eq(companies.id, scope.companyId)));
    if (!row) throw notFound();
    return row;
  }
}
