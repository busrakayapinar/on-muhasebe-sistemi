import { Injectable } from '@nestjs/common';
import {
  type Counterparty,
  type CounterpartyList,
  type CreateCounterpartyInput,
  hasPermission,
  money,
  type SearchCounterpartiesInput,
  toMoneyString,
  type UpdateCounterpartyInput,
} from '@on-muhasebe/shared';
import { and, asc, count, eq, inArray, or, type SQL, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, forbidden, notFound } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';
import { pageInfo, pageOffset } from '../../common/pagination';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { counterparties } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';

type Row = typeof counterparties.$inferSelect;

const editable = (row: Row) => ({
  type: row.type,
  name: row.name,
  taxNumber: row.taxNumber,
  email: row.email,
  phone: row.phone,
  iban: row.iban,
  paymentTermDays: row.paymentTermDays,
  riskLimit: row.riskLimit,
  tags: row.tags,
  isActive: row.isActive,
});

/**
 * Yevmiye defteri Faz 5'te eklenecek. O zamana kadar cari hareketi oluşamaz, dolayısıyla
 * bakiye gerçekten sıfırdır; Faz 5 bunu `journal_lines` toplamıyla değiştirmelidir.
 */
const NO_LEDGER_BALANCE = toMoneyString('0');

const toCounterparty = (row: Row): Counterparty => ({
  id: row.id,
  ...editable(row),
  version: row.version,
  balance: NO_LEDGER_BALANCE,
});

const rejectDuplicateTaxNumber = <T>(run: PromiseLike<T>): Promise<T> =>
  onConstraint(
    run,
    (constraint) => constraint === 'counterparties_company_tax_number',
    () =>
      new AppException(
        409,
        'COUNTERPARTY_ALREADY_EXISTS',
        'Bu vergi numarasıyla kayıtlı bir cari kart var.',
        [{ field: 'taxNumber', issue: 'DUPLICATE' }],
      ),
  );

const sameLimit = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : money(a).eq(money(b));

@Injectable()
export class CounterpartyService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async search(scope: CompanyScope, input: SearchCounterpartiesInput): Promise<CounterpartyList> {
    const where = and(
      this.own(scope),
      input.includeInactive ? undefined : eq(counterparties.isActive, true),
      input.type ? inArray(counterparties.type, [input.type, 'BOTH']) : undefined,
      input.search ? this.matches(input.search) : undefined,
    );
    return this.database.withTenantContext(scope, async (tx) => {
      const [total] = await tx.select({ value: count() }).from(counterparties).where(where);
      const rows = await tx
        .select()
        .from(counterparties)
        .where(where)
        .orderBy(sql`search_fold(${counterparties.name})`, asc(counterparties.id))
        .limit(input.pageSize)
        .offset(pageOffset(input));
      return { data: rows.map(toCounterparty), page: pageInfo(input, total?.value ?? 0) };
    });
  }

  async get(scope: CompanyScope, id: string): Promise<Counterparty> {
    return toCounterparty(
      await this.database.withTenantContext(scope, (tx) => this.find(tx, scope, id)),
    );
  }

  async create(
    tx: Transaction,
    scope: CompanyScope,
    input: CreateCounterpartyInput,
  ): Promise<Counterparty> {
    this.assertRiskLimit(scope, null, input.riskLimit);
    const [row] = await rejectDuplicateTaxNumber(
      tx
        .insert(counterparties)
        .values({ ...input, tenantId: scope.tenantId, companyId: scope.companyId })
        .returning(),
    );
    if (!row) throw new Error('Cari kart oluşturulamadı');
    await this.record(tx, scope, 'counterparty.created', row.id, { after: editable(row) });
    return toCounterparty(row);
  }

  async update(
    tx: Transaction,
    scope: CompanyScope,
    id: string,
    input: UpdateCounterpartyInput,
  ): Promise<Counterparty> {
    const before = await this.find(tx, scope, id);
    this.assertRiskLimit(scope, before.riskLimit, input.riskLimit);
    const { version, ...values } = input;
    const [row] = await rejectDuplicateTaxNumber(
      tx
        .update(counterparties)
        .set({ ...values, version: sql`${counterparties.version} + 1` })
        .where(and(this.own(scope), eq(counterparties.id, id), eq(counterparties.version, version)))
        .returning(),
    );
    if (!row) {
      throw new AppException(
        409,
        'VERSION_CONFLICT',
        'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
      );
    }
    await this.record(tx, scope, 'counterparty.updated', id, {
      before: editable(before),
      after: editable(row),
    });
    return toCounterparty(row);
  }

  /** Yalnızca hiç kullanılmamış kart silinir; kullanılmış kart pasifleştirilir. */
  async remove(tx: Transaction, scope: CompanyScope, id: string): Promise<void> {
    const before = await this.find(tx, scope, id);
    await onConstraint(
      tx.delete(counterparties).where(and(this.own(scope), eq(counterparties.id, id))),
      // Başka tablodan bu karta bağlanan herhangi bir yabancı anahtar
      (_, code) => code === '23503',
      () =>
        new AppException(
          409,
          'COUNTERPARTY_IN_USE',
          'Hareketi olan cari kart silinemez. Bunun yerine pasifleştirin.',
        ),
    );
    await this.record(tx, scope, 'counterparty.deleted', id, { before: editable(before) });
  }

  /** RBAC_MATRIX: finans personeli kartı düzenler ama risk limitini değiştiremez. */
  private assertRiskLimit(scope: CompanyScope, before: string | null, after: string | null): void {
    if (sameLimit(before, after)) return;
    if (!scope.role || !hasPermission(scope.role, 'counterparty.risk_limit')) throw forbidden();
  }

  /** Ad ve etikette her yerde, vergi numarasında baştan arar. */
  private matches(search: string): SQL | undefined {
    const text = sql`search_fold(${search})`;
    return or(
      sql`strpos(search_fold(${counterparties.name}), ${text}) > 0`,
      sql`strpos(search_fold(array_to_string(${counterparties.tags}, ' ')), ${text}) > 0`,
      sql`starts_with(${counterparties.taxNumber}, ${search})`,
    );
  }

  private own(scope: CompanyScope) {
    return and(
      eq(counterparties.tenantId, scope.tenantId),
      eq(counterparties.companyId, scope.companyId),
    );
  }

  private async find(tx: Transaction, scope: CompanyScope, id: string): Promise<Row> {
    const [row] = await tx
      .select()
      .from(counterparties)
      .where(and(this.own(scope), eq(counterparties.id, id)));
    if (!row) throw notFound();
    return row;
  }

  private record(
    tx: Transaction,
    scope: CompanyScope,
    action: string,
    entityId: string,
    change: { before?: Record<string, unknown>; after?: Record<string, unknown> },
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'counterparty',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      ...change,
    });
  }
}
