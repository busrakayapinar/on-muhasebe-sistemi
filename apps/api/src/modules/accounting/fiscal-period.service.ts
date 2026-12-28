import { Injectable } from '@nestjs/common';
import {
  type ChangePeriodInput,
  type FiscalPeriod,
  type FiscalPeriodStatus,
  hasPermission,
} from '@on-muhasebe/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { fiscalPeriods } from '../../infrastructure/database/schema';
import { remembered } from '../../infrastructure/database/read-memory';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { periodClosed } from './journal.errors';

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format();
const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`;

@Injectable()
export class FiscalPeriodService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /** Satırı olmayan ay açıktır; liste her zaman 12 ay döner. */
  async list(scope: CompanyScope, year: number): Promise<{ data: FiscalPeriod[] }> {
    return this.database.withTenantContext(scope, async (tx) => ({
      data: await this.ofYear(tx, scope, year),
    }));
  }

  /**
   * Dönemi paylaşımlı kilitler ve kayda uygunluğunu denetler. Saklanacak gerekçeyi döner; açık
   * dönemde gerekçe gereksizdir ve saklanmaz.
   */
  async assertWritable(
    tx: Transaction,
    scope: CompanyScope,
    date: string,
    overrideReason: string | null,
  ): Promise<string | null> {
    const [year, month] = date.split('-').map(Number) as [number, number];
    // Paylaşımlı kilit işlem bitene kadar sürer; hatırlanan dönem bu sırada kapatılamaz.
    const [period] = await remembered(tx, ['period', scope.companyId, year, month], async () => {
      await this.ensure(tx, scope, year, [month]);
      return tx
        .select()
        .from(fiscalPeriods)
        .where(this.months(scope, year, [month]))
        .for('share');
    });
    if (!period) throw new Error('Dönem satırı bulunamadı');
    if (period.status === 'OPEN') return null;
    const canOverride = scope.role !== null && hasPermission(scope.role, 'period.override');
    if (period.status === 'LOCKED' || !canOverride) throw periodClosed();
    if (!overrideReason) {
      throw new AppException(
        422,
        'PERIOD_OVERRIDE_REQUIRED',
        'Bu dönem kapatılmış. Yine de kaydetmek için gerekçe yazın.',
        [{ field: 'overrideReason', issue: 'REQUIRED' }],
      );
    }
    return overrideReason;
  }

  async change(
    tx: Transaction,
    scope: CompanyScope,
    { year, month }: ChangePeriodInput,
    status: FiscalPeriodStatus,
  ): Promise<{ data: FiscalPeriod[] }> {
    const months = month === null ? MONTHS : [month];
    // Kilit geri açılamaz; henüz bitmemiş ayı yanlışlıkla kilitlemek kaydı durdurur.
    if (
      status === 'LOCKED' &&
      monthKey(year, months.at(-1) as number) >= today().slice(0, 'YYYY-MM'.length)
    ) {
      throw new AppException(422, 'PERIOD_NOT_ENDED', 'Henüz bitmemiş dönem kilitlenemez.');
    }
    await this.ensure(tx, scope, year, months);
    const before = await tx
      .select()
      .from(fiscalPeriods)
      .where(this.months(scope, year, months))
      .orderBy(asc(fiscalPeriods.month))
      .for('update');
    if (month !== null && before[0]?.status === 'LOCKED' && status !== 'LOCKED') {
      throw new AppException(409, 'PERIOD_LOCKED', 'Kilitlenen dönem geri açılamaz.');
    }
    const changed = before.filter((row) => row.status !== 'LOCKED' && row.status !== status);
    if (changed.length > 0) {
      const open = status === 'OPEN';
      await tx
        .update(fiscalPeriods)
        .set({
          status,
          closedBy: open ? null : scope.userId,
          closedAt: open ? null : new Date(),
        })
        .where(
          and(
            this.own(scope),
            inArray(
              fiscalPeriods.id,
              changed.map(({ id }) => id),
            ),
          ),
        );
    }
    await this.audit.record(tx, {
      action: `fiscal_period.${status.toLowerCase()}`,
      entityType: 'fiscal_period',
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      before: { periods: changed.map((row) => [monthKey(year, row.month), row.status]) },
      after: { status },
    });
    return { data: await this.ofYear(tx, scope, year) };
  }

  private async ofYear(tx: Transaction, scope: CompanyScope, year: number) {
    const rows = await tx
      .select()
      .from(fiscalPeriods)
      .where(this.months(scope, year, MONTHS));
    return MONTHS.map((month): FiscalPeriod => {
      const row = rows.find((item) => item.month === month);
      return {
        year,
        month,
        status: row?.status ?? 'OPEN',
        closedAt: row?.closedAt?.toISOString() ?? null,
      };
    });
  }

  private async ensure(tx: Transaction, scope: CompanyScope, year: number, months: number[]) {
    const { tenantId, companyId } = scope;
    await tx
      .insert(fiscalPeriods)
      .values(months.map((month) => ({ tenantId, companyId, year, month })))
      .onConflictDoNothing();
  }

  private months(scope: CompanyScope, year: number, months: number[]) {
    return and(this.own(scope), eq(fiscalPeriods.year, year), inArray(fiscalPeriods.month, months));
  }

  private own(scope: CompanyScope) {
    return and(
      eq(fiscalPeriods.tenantId, scope.tenantId),
      eq(fiscalPeriods.companyId, scope.companyId),
    );
  }
}
