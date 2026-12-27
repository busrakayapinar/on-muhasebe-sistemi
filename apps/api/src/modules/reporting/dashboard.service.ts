import { Injectable } from '@nestjs/common';
import {
  type Dashboard,
  hasPermission,
  money,
  percentChange,
  shiftMonth,
  toMoneyString,
} from '@on-muhasebe/shared';
import { and, count, eq, sql } from 'drizzle-orm';
import type { CompanyScope } from '../../common/access/company-scope';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { entryCounters, journalEntries } from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { companyToday, DueService } from './due.service';
import { amountOf } from './reporting.sql';

const TREND_MONTHS = 6;
const DUE_LIMIT = 4;
/** Eskimeyi sürüm önler; süre yalnızca kullanılmayan anahtarları temizler. */
const CACHE_SECONDS = 300;

type Summary = Pick<Dashboard, 'cash' | 'receivable' | 'payable' | 'performance'>;

@Injectable()
export class DashboardService {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
    private readonly due: DueService,
  ) {}

  async get(scope: CompanyScope, requested?: string): Promise<Dashboard> {
    return this.database.withTenantContext(scope, async (tx) => {
      const today = await companyToday(tx, scope);
      const month = requested ?? today.slice(0, 'YYYY-MM'.length);
      const summary = await this.summary(tx, scope, today, month);
      const [drafts] = await tx
        .select({ value: count() })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.tenantId, scope.tenantId),
            eq(journalEntries.companyId, scope.companyId),
            eq(journalEntries.status, 'DRAFT'),
          ),
        );
      const allowed = scope.role && hasPermission(scope.role, 'report.performance');
      return {
        today,
        month,
        currency: scope.baseCurrency,
        ...summary,
        // RBAC_MATRIX Not 2: finans personeli gelir-gider toplamlarını görmez.
        performance: allowed ? summary.performance : null,
        due: await this.due.read(tx, scope, today, DUE_LIMIT),
        draftCount: drafts?.value ?? 0,
      };
    });
  }

  /**
   * Anahtar, onaylanan fiş sayısını taşır: her yeni onay ve ters kayıt sayıyı artırır, eski özet
   * bir daha okunmaz. Sayı sorgudan önce okunduğu için eski veri yeni sürümle saklanamaz.
   */
  private async summary(
    tx: Transaction,
    scope: CompanyScope,
    today: string,
    month: string,
  ): Promise<Summary> {
    const [counter] = await tx
      .select({ version: sql<string>`coalesce(sum(${entryCounters.lastNo}), 0)::text` })
      .from(entryCounters)
      .where(
        and(
          eq(entryCounters.tenantId, scope.tenantId),
          eq(entryCounters.companyId, scope.companyId),
        ),
      );
    const key = `t:{${scope.tenantId}}:c:{${scope.companyId}}:dashboard:${month}:${today}:v${counter?.version ?? 0}`;
    const cached = await this.redis.cached(key);
    if (cached) return JSON.parse(cached) as Summary;
    const summary: Summary = {
      cash: await this.cash(tx, scope, today, month),
      ...(await this.cards(tx, scope)),
      performance: await this.performance(tx, scope, month),
    };
    await this.redis.cache(key, JSON.stringify(summary), CACHE_SECONDS);
    return summary;
  }

  private async cash(
    tx: Transaction,
    scope: CompanyScope,
    today: string,
    month: string,
  ): Promise<Dashboard['cash']> {
    const { rows: balances } = await tx.execute<{ currency: string; total: string }>(sql`
      SELECT currency, sum(current_balance)::text AS total FROM treasury_accounts
      WHERE tenant_id = ${scope.tenantId} AND company_id = ${scope.companyId}
      GROUP BY currency ORDER BY currency`);
    // Fiş başına net tutar alınır: hesaplar arası virman ne giriş ne çıkıştır.
    const { rows } = await tx.execute<Record<'total' | 'ti' | 'tout' | 'mi' | 'mout', string>>(sql`
      SELECT sum(net) AS total,
        sum(net) FILTER (WHERE flow AND net > 0 AND day = ${today}::date) AS ti,
        -sum(net) FILTER (WHERE flow AND net < 0 AND day = ${today}::date) AS tout,
        sum(net) FILTER (WHERE flow AND net > 0 AND day >= ${`${month}-01`}::date
          AND day < ${`${month}-01`}::date + interval '1 month') AS mi,
        -sum(net) FILTER (WHERE flow AND net < 0 AND day >= ${`${month}-01`}::date
          AND day < ${`${month}-01`}::date + interval '1 month') AS mout
      FROM (
        SELECT e.transaction_date AS day, sum(l.base_debit - l.base_credit) AS net,
          coalesce(o.source_type, e.source_type) <> 'TRANSFER' AS flow
        FROM treasury_accounts t
        JOIN journal_lines l ON l.tenant_id = t.tenant_id AND l.company_id = t.company_id
          AND l.account_id = t.account_id
        JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.company_id = l.company_id
          AND e.id = l.journal_entry_id AND e.status = 'POSTED'
        LEFT JOIN journal_entries o ON o.tenant_id = e.tenant_id AND o.company_id = e.company_id
          AND o.id = e.reversal_of_id
        WHERE t.tenant_id = ${scope.tenantId} AND t.company_id = ${scope.companyId}
        GROUP BY e.id, o.source_type) flows`);
    const [flow] = rows;
    return {
      total: amountOf(flow?.total ?? null),
      byCurrency: balances.map(({ currency, total }) => ({
        currency,
        total: toMoneyString(total),
      })),
      todayIn: amountOf(flow?.ti ?? null),
      todayOut: amountOf(flow?.tout ?? null),
      monthIn: amountOf(flow?.mi ?? null),
      monthOut: amountOf(flow?.mout ?? null),
    };
  }

  /** Borçlu ve alacaklı cariler birbirini götürmez; iki toplam ayrı gösterilir. */
  private async cards(
    tx: Transaction,
    scope: CompanyScope,
  ): Promise<Pick<Dashboard, 'receivable' | 'payable'>> {
    const { rows } = await tx.execute<{ receivable: string | null; payable: string | null }>(sql`
      SELECT sum(balance) FILTER (WHERE balance > 0) AS receivable,
        -sum(balance) FILTER (WHERE balance < 0) AS payable
      FROM (
        SELECT sum(l.base_debit - l.base_credit) AS balance
        FROM journal_lines l
        JOIN journal_entries e ON e.tenant_id = l.tenant_id AND e.company_id = l.company_id
          AND e.id = l.journal_entry_id AND e.status = 'POSTED'
        WHERE l.tenant_id = ${scope.tenantId} AND l.company_id = ${scope.companyId}
          AND l.counterparty_id IS NOT NULL
        GROUP BY l.counterparty_id) cards`);
    return {
      receivable: amountOf(rows[0]?.receivable ?? null),
      payable: amountOf(rows[0]?.payable ?? null),
    };
  }

  /** [UZMAN ONAYI] Gelir ve gider, hesap türünün dönem hareketidir; yıl sonu kapanışı ayrılmaz. */
  private async performance(
    tx: Transaction,
    scope: CompanyScope,
    month: string,
  ): Promise<Dashboard['performance']> {
    const start = shiftMonth(month, 1 - TREND_MONTHS);
    const { rows } = await tx.execute<{
      month: string;
      id: string;
      code: string;
      name: string;
      type: 'REVENUE' | 'EXPENSE';
      balance: string;
    }>(sql`
      SELECT to_char(e.transaction_date, 'YYYY-MM') AS month, a.id, a.code, a.name, a.type,
        sum(l.base_debit - l.base_credit)::text AS balance
      FROM journal_entries e
      JOIN journal_lines l ON l.tenant_id = e.tenant_id AND l.company_id = e.company_id
        AND l.journal_entry_id = e.id
      JOIN accounts a ON a.tenant_id = l.tenant_id AND a.company_id = l.company_id
        AND a.id = l.account_id AND a.type IN ('REVENUE', 'EXPENSE')
      WHERE e.tenant_id = ${scope.tenantId} AND e.company_id = ${scope.companyId}
        AND e.status = 'POSTED' AND e.transaction_date >= ${`${start}-01`}::date
        AND e.transaction_date < ${`${month}-01`}::date + interval '1 month'
      GROUP BY 1, a.id`);
    const total = (type: string, wanted: string) =>
      rows
        .filter((row) => row.type === type && row.month === wanted)
        .reduce((sum, { balance }) => sum.plus(balance), money('0'));
    const previousMonth = shiftMonth(month, -1);
    const categories = new Map<string, { code: string; name: string; now: string; old: string }>();
    for (const row of rows) {
      if (row.type !== 'EXPENSE' || row.month < previousMonth) continue;
      const item = categories.get(row.id) ?? { code: row.code, name: row.name, now: '0', old: '0' };
      item[row.month === month ? 'now' : 'old'] = row.balance;
      categories.set(row.id, item);
    }
    return {
      months: Array.from({ length: TREND_MONTHS }, (_, index) => {
        const value = shiftMonth(start, index);
        return {
          month: value,
          income: toMoneyString(total('REVENUE', value).negated()),
          expense: toMoneyString(total('EXPENSE', value)),
        };
      }),
      categories: [...categories]
        .map(([accountId, { code, name, now, old }]) => ({
          accountId,
          code,
          name,
          amount: toMoneyString(now),
          previous: toMoneyString(old),
          change: percentChange(now, old),
        }))
        .sort(
          (a, b) => money(b.amount).comparedTo(money(a.amount)) || a.code.localeCompare(b.code),
        ),
    };
  }
}
