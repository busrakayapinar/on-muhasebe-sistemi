import { Injectable } from '@nestjs/common';
import type { SetTaxRateInput, TaxRate } from '@on-muhasebe/shared';
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { onConstraint } from '../../common/errors/constraint-error';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { taxRates } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';

const COUNTRY = 'TR';

const toTaxRate = (row: typeof taxRates.$inferSelect): TaxRate => ({
  id: row.id,
  code: row.code,
  name: row.name,
  rate: row.rate,
  validFrom: row.validFrom,
  validTo: row.validTo,
  isSystem: row.companyId === null,
});

const overlap = () =>
  new AppException(
    409,
    'TAX_RATE_OVERLAP',
    'Bu tarihte veya sonrasında başlayan bir oran zaten var. Daha ileri bir tarih seçin.',
    [{ field: 'validFrom', issue: 'OVERLAP' }],
  );

type Company = Pick<CompanyScope, 'tenantId' | 'companyId'>;

@Injectable()
export class TaxRateService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Tarih verilirse o gün geçerli oranlar, verilmezse tüm geçmiş. Aynı kodda şirketin kendi
   * oranı sistem oranının yerine geçer.
   */
  list(scope: CompanyScope, date?: string): Promise<TaxRate[]> {
    return this.database.withTenantContext(scope, (tx) => this.find(tx, scope, date));
  }

  async find(tx: Transaction, scope: Company, date?: string): Promise<TaxRate[]> {
    const rows = await tx
      .select()
      .from(taxRates)
      .where(
        and(
          eq(taxRates.countryCode, COUNTRY),
          or(isNull(taxRates.companyId), this.own(scope)),
          date
            ? and(
                lte(taxRates.validFrom, date),
                or(isNull(taxRates.validTo), gte(taxRates.validTo, date)),
              )
            : undefined,
        ),
      )
      .orderBy(asc(taxRates.code), sql`${taxRates.companyId} NULLS LAST`, desc(taxRates.validFrom));
    const rates = rows.map(toTaxRate);
    if (!date) return rates;
    // Sıralama şirket satırını öne koyar; her kodun ilk satırı geçerli orandır.
    return rates.filter((rate, index) => rate.code !== rates[index - 1]?.code);
  }

  /** Eski satır güncellenmez: bitiş tarihi kapatılır ve yeni satır eklenir. */
  async set(tx: Transaction, scope: CompanyScope, input: SetTaxRateInput): Promise<TaxRate> {
    const [latest] = await tx
      .select()
      .from(taxRates)
      .where(and(this.own(scope), eq(taxRates.countryCode, COUNTRY), eq(taxRates.code, input.code)))
      .orderBy(desc(taxRates.validFrom))
      .limit(1)
      .for('update');
    if (latest && input.validFrom <= latest.validFrom) throw overlap();
    if (latest && latest.validTo === null) {
      await tx
        .update(taxRates)
        .set({ validTo: sql`${input.validFrom}::date - 1` })
        .where(and(this.own(scope), eq(taxRates.id, latest.id)));
    }
    const [row] = await onConstraint(
      tx
        .insert(taxRates)
        .values({
          ...input,
          tenantId: scope.tenantId,
          companyId: scope.companyId,
          countryCode: COUNTRY,
        })
        .returning(),
      // İki eşzamanlı ilk kayıt yukarıdaki kontrolü birlikte geçebilir.
      (constraint) => constraint === 'tax_rates_no_overlap',
      overlap,
    );
    if (!row) throw new Error('Vergi oranı kaydedilemedi');
    await this.audit.record(tx, {
      action: 'tax_rate.set',
      entityType: 'tax_rate',
      entityId: row.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      ...(latest ? { before: { rate: latest.rate, validFrom: latest.validFrom } } : {}),
      after: { ...input },
    });
    return toTaxRate(row);
  }

  private own(scope: Company) {
    return and(eq(taxRates.tenantId, scope.tenantId), eq(taxRates.companyId, scope.companyId));
  }
}
