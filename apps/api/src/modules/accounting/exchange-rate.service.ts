import { Injectable } from '@nestjs/common';
import type {
  ExchangeRate,
  ExchangeRateList,
  ExchangeRateSource,
  ImportedRates,
  SetExchangeRateInput,
} from '@on-muhasebe/shared';
import { and, asc, count, desc, eq, inArray } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { AuditService } from '../../common/audit/audit.service';
import { AppException } from '../../common/errors/app.exception';
import { pageInfo, pageOffset } from '../../common/pagination';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { exchangeRates } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import type { TcmbBulletin } from './tcmb';

type Row = typeof exchangeRates.$inferSelect;

const toRate = (row: Row): ExchangeRate => ({
  id: row.id,
  baseCurrency: row.baseCurrency,
  quoteCurrency: row.quoteCurrency,
  rate: row.rate,
  rateDate: row.rateDate,
  source: row.source,
});

const invalid = (field: string, issue: string, message: string) =>
  new AppException(400, 'VALIDATION_FAILED', message, [{ field, issue }]);

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format();

function rejectFuture(date: string, field: string): void {
  if (date > today()) throw invalid(field, 'FUTURE_DATE', 'Gelecek tarihli kur girilemez.');
}

@Injectable()
export class ExchangeRateService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async list(
    scope: CompanyScope,
    query: { page: number; pageSize: number },
  ): Promise<ExchangeRateList> {
    return this.database.withTenantContext(scope, async (tx) => {
      const [total] = await tx
        .select({ value: count() })
        .from(exchangeRates)
        .where(this.own(scope));
      const rows = await tx
        .select()
        .from(exchangeRates)
        .where(this.own(scope))
        .orderBy(desc(exchangeRates.rateDate), asc(exchangeRates.baseCurrency))
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return { data: rows.map(toRate), page: pageInfo(query, total?.value ?? 0) };
    });
  }

  /** Aynı gün için tekrar girilirse kur düzeltilir; önceki değer denetim izinde kalır. */
  async setManual(
    tx: Transaction,
    scope: CompanyScope,
    { currency, rate, rateDate }: SetExchangeRateInput,
  ): Promise<ExchangeRate> {
    if (currency === scope.baseCurrency) {
      throw invalid('currency', 'SAME_CURRENCY', 'Ana para birimi için kur girilmez.');
    }
    rejectFuture(rateDate, 'rateDate');
    const [before] = await this.ofDay(tx, scope, rateDate, [currency]);
    return this.save(tx, scope, { currency, rate, rateDate, source: 'MANUAL' }, before);
  }

  /** Ağ isteği yapılmadan önce, veritabanına girmeden kontrol edilir. */
  assertImportable(scope: CompanyScope, date: string): void {
    if (scope.baseCurrency !== 'TRY') {
      throw new AppException(
        422,
        'TCMB_REQUIRES_TRY',
        'TCMB kurları yalnızca ana para birimi TRY olan şirketlere aktarılabilir.',
      );
    }
    rejectFuture(date, 'date');
  }

  async importBulletin(
    tx: Transaction,
    scope: CompanyScope,
    { rateDate, rates }: TcmbBulletin,
  ): Promise<ImportedRates> {
    const existing = await this.ofDay(
      tx,
      scope,
      rateDate,
      rates.map(({ currency }) => currency),
    );
    const result: ImportedRates = { rateDate, imported: [], keptManual: [] };
    for (const { currency, rate } of rates) {
      const before = existing.find((row) => row.baseCurrency === currency);
      if (before?.source === 'MANUAL') {
        result.keptManual.push(currency);
      } else {
        await this.save(tx, scope, { currency, rate, rateDate, source: 'TCMB' }, before);
        result.imported.push(currency);
      }
    }
    // Hepsi elle girilmişse hiçbir satır yazılmaz ama istek yine de izlenebilir olmalı.
    await this.audit.record(tx, {
      action: 'exchange_rate.tcmb_imported',
      entityType: 'exchange_rate',
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      after: { ...result },
    });
    return result;
  }

  private async save(
    tx: Transaction,
    scope: CompanyScope,
    input: SetExchangeRateInput & { source: ExchangeRateSource },
    before: Row | undefined,
  ): Promise<ExchangeRate> {
    const { currency, rate, rateDate, source } = input;
    const [row] = await tx
      .insert(exchangeRates)
      .values({
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        baseCurrency: currency,
        quoteCurrency: scope.baseCurrency,
        rate,
        rateDate,
        source,
      })
      .onConflictDoUpdate({
        target: [
          exchangeRates.tenantId,
          exchangeRates.companyId,
          exchangeRates.baseCurrency,
          exchangeRates.quoteCurrency,
          exchangeRates.rateDate,
        ],
        set: { rate, source },
      })
      .returning();
    if (!row) throw new Error('Kur kaydedilemedi');
    await this.audit.record(tx, {
      action: 'exchange_rate.set',
      entityType: 'exchange_rate',
      entityId: row.id,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      companyId: scope.companyId,
      ...(before ? { before: { rate: before.rate, source: before.source } } : {}),
      after: { currency, rate: row.rate, rateDate, source },
    });
    return toRate(row);
  }

  private ofDay(
    tx: Transaction,
    scope: CompanyScope,
    rateDate: string,
    codes: string[],
  ): Promise<Row[]> {
    return tx
      .select()
      .from(exchangeRates)
      .where(
        and(
          this.own(scope),
          eq(exchangeRates.quoteCurrency, scope.baseCurrency),
          eq(exchangeRates.rateDate, rateDate),
          inArray(exchangeRates.baseCurrency, codes),
        ),
      )
      .for('update');
  }

  private own(scope: CompanyScope) {
    return and(
      eq(exchangeRates.tenantId, scope.tenantId),
      eq(exchangeRates.companyId, scope.companyId),
    );
  }
}
