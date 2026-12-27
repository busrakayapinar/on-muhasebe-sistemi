import { Injectable } from '@nestjs/common';
import { effectivePlan, exceedsQuota, type QuotaMetric, type Usage } from '@on-muhasebe/shared';
import { and, count, eq, sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  companies,
  plans,
  subscriptions,
  tenantMemberships,
  usageCounters,
} from '../../infrastructure/database/schema';
import type { TenantScope, Transaction } from '../../infrastructure/database/tenant-context';

/** Aylık hak, Türkiye takvim ayıyla yenilenir. */
const currentMonth = sql<string>`date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul')::date`;

type PlanRow = typeof plans.$inferSelect;
const LIMITS: Record<QuotaMetric, (plan: PlanRow) => number> = {
  company: (plan) => plan.companyLimit,
  user: (plan) => plan.userLimit,
  ocr: (plan) => plan.monthlyOcrLimit,
  storage: (plan) => plan.storageLimitBytes,
};
const MESSAGES: Record<QuotaMetric, string> = {
  company: 'Planınızın şirket sınırına ulaştınız. Yeni şirket için planınızı yükseltin.',
  user: 'Planınızın kullanıcı sınırına ulaştınız. Yeni kullanıcı için planınızı yükseltin.',
  ocr: 'Bu ayki belge okuma hakkınız doldu. Planınızı yükseltebilir veya belgeyi elle girebilirsiniz.',
  storage: 'Belge depolama alanınız doldu. Yeni belge yüklemek için planınızı yükseltin.',
};

/**
 * Kota yalnızca yeni eklemeyi durdurur; okuma ve elle kayıt hiçbir zaman buraya uğramaz.
 * Kesin sayım, abonelik satırı kilitliyken eklemeyle aynı transaction'da yapılır.
 */
@Injectable()
export class QuotaService {
  constructor(private readonly database: DatabaseService) {}

  /** Abonelik satırını kilitler ve sınırı denetler. Bağlam: şirketsiz tenant (`user` ve `company` için). */
  async reserve(
    tx: Transaction,
    tenantId: string,
    needs: Partial<Record<QuotaMetric, number>>,
  ): Promise<void> {
    await this.lock(tx, tenantId);
    await this.assert(tx, tenantId, needs);
  }

  /** Bundan sonra yapılan sayım, aynı hesaptaki diğer eklemelerin sonucunu görür. */
  async lock(tx: Transaction, tenantId: string): Promise<void> {
    await tx
      .select({ id: subscriptions.tenantId })
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId))
      .for('update');
  }

  /** Belge okumaya girerken hakkı düşer. */
  async consumeDocument(tx: Transaction, tenantId: string, sizeBytes: number): Promise<void> {
    await this.reserve(tx, tenantId, { ocr: 1, storage: sizeBytes });
    await tx
      .insert(usageCounters)
      .values({ tenantId, month: currentMonth, ocrCount: 1, storageBytes: sizeBytes })
      .onConflictDoUpdate({
        target: [usageCounters.tenantId, usageCounters.month],
        set: {
          ocrCount: sql`${usageCounters.ocrCount} + 1`,
          storageBytes: sql`${usageCounters.storageBytes} + excluded.storage_bytes`,
        },
      });
  }

  /** Kilitsiz ön denetim: kullanıcı dosyayı yüklemeden önce uyarılır. */
  async precheck(scope: TenantScope, metrics: readonly QuotaMetric[]): Promise<void> {
    const { userId, tenantId } = scope;
    await this.database.withTenantContext({ userId, tenantId }, (tx) =>
      this.assert(tx, tenantId, Object.fromEntries(metrics.map((metric) => [metric, 1]))),
    );
  }

  async usage(tx: Transaction, tenantId: string): Promise<{ plan: PlanRow; usage: Usage[] }> {
    const plan = await this.plan(tx, tenantId);
    const [counters] = await tx
      .select({
        ocr: sql<number>`coalesce(sum(${usageCounters.ocrCount}) FILTER (WHERE ${usageCounters.month} = ${currentMonth}), 0)::int`,
        storage: sql`coalesce(sum(${usageCounters.storageBytes}), 0)`.mapWith(Number),
      })
      .from(usageCounters)
      .where(eq(usageCounters.tenantId, tenantId));
    const [company] = await tx
      .select({ total: count() })
      .from(companies)
      .where(eq(companies.tenantId, tenantId));
    const [user] = await tx
      .select({ total: count() })
      .from(tenantMemberships)
      .where(and(eq(tenantMemberships.tenantId, tenantId), eq(tenantMemberships.status, 'ACTIVE')));
    const used: Record<QuotaMetric, number> = {
      company: company?.total ?? 0,
      user: user?.total ?? 0,
      ocr: counters?.ocr ?? 0,
      storage: counters?.storage ?? 0,
    };
    const metrics = Object.keys(LIMITS) as QuotaMetric[];
    return {
      plan,
      usage: metrics.map((metric) => ({
        metric,
        used: used[metric],
        limit: LIMITS[metric](plan),
      })),
    };
  }

  private async assert(
    tx: Transaction,
    tenantId: string,
    needs: Partial<Record<QuotaMetric, number>>,
  ): Promise<void> {
    const { usage } = await this.usage(tx, tenantId);
    for (const { metric, used, limit } of usage) {
      const amount = needs[metric];
      if (amount === undefined || !exceedsQuota(used, amount, limit)) continue;
      throw new AppException(409, 'QUOTA_EXCEEDED', MESSAGES[metric], [
        { field: metric, issue: 'LIMIT_REACHED', meta: { used, limit } },
      ]);
    }
  }

  private async plan(tx: Transaction, tenantId: string): Promise<PlanRow> {
    const [subscription] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId));
    if (!subscription) throw new Error('Hesabın abonelik kaydı yok');
    const [plan] = await tx
      .select()
      .from(plans)
      .where(eq(plans.code, effectivePlan(subscription, new Date())));
    if (!plan) throw new Error('Plan bulunamadı');
    return plan;
  }
}
