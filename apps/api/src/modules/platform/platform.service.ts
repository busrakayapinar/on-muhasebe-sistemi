import { Injectable } from '@nestjs/common';
import {
  effectivePlan,
  type PlatformOverview,
  type PlatformPlan,
  type PlatformTenantList,
  type PlatformTenantQuery,
  type PlanCode,
  type TenantFeaturesInput,
  type TenantStatusInput,
  type UpdatePlanInput,
} from '@on-muhasebe/shared';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { AuthContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { pageInfo, pageOffset } from '../../common/pagination';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { plans, subscriptions, tenants, usageCounters } from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { MetricsService } from '../../infrastructure/redis/metrics.service';
import { toPlan } from '../billing';
import { QueueHealthService } from './queue-health.service';

const toPlatformPlan = (row: typeof plans.$inferSelect): PlatformPlan => ({
  ...toPlan(row),
  providerPlanRef: row.providerPlanRef,
  version: row.version,
});

/**
 * Yönetici yalnızca hesap adı, abonelik ve kullanım sayısını görür. Tutar, cari, şirket ve belge
 * tablolarına platform bağlamında RLS izni yoktur.
 */
@Injectable()
export class PlatformService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly metrics: MetricsService,
    private readonly queues: QueueHealthService,
  ) {}

  async overview(auth: AuthContext): Promise<PlatformOverview> {
    const [totals, queues, errors] = await Promise.all([
      this.asPlatform(auth, async (tx) => ({
        tenants: await tx
          .select({ status: tenants.status, total: count() })
          .from(tenants)
          .groupBy(tenants.status),
        subscriptions: await tx
          .select({ status: subscriptions.status, total: count() })
          .from(subscriptions)
          .groupBy(subscriptions.status)
          .orderBy(subscriptions.status),
      })),
      this.queues.read(),
      this.metrics.lastDay(),
    ]);
    const total = (status: string) =>
      totals.tenants.find((row) => row.status === status)?.total ?? 0;
    return {
      tenants: { active: total('ACTIVE'), suspended: total('SUSPENDED') },
      subscriptions: totals.subscriptions,
      queues,
      errors,
    };
  }

  tenants(auth: AuthContext, query: PlatformTenantQuery): Promise<PlatformTenantList> {
    return this.asPlatform(auth, async (tx) => {
      const [all] = await tx.select({ total: count() }).from(tenants);
      const month = sql`date_trunc('month', now() AT TIME ZONE 'Europe/Istanbul')::date`;
      const rows = await tx
        .select({
          tenant: tenants,
          subscription: subscriptions,
          ocrCount: sql<number>`coalesce(sum(${usageCounters.ocrCount}) FILTER (WHERE ${usageCounters.month} = ${month}), 0)::int`,
          storageBytes: sql`coalesce(sum(${usageCounters.storageBytes}), 0)`.mapWith(Number),
        })
        .from(tenants)
        .innerJoin(subscriptions, eq(subscriptions.tenantId, tenants.id))
        .leftJoin(usageCounters, eq(usageCounters.tenantId, tenants.id))
        .groupBy(tenants.id, subscriptions.tenantId)
        .orderBy(desc(tenants.createdAt), desc(tenants.id))
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return {
        data: rows.map(({ tenant, subscription, ocrCount, storageBytes }) => ({
          id: tenant.id,
          name: tenant.name,
          status: tenant.status,
          disabledFeatures: tenant.disabledFeatures,
          createdAt: tenant.createdAt.toISOString(),
          planCode: subscription.planCode,
          effectivePlanCode: effectivePlan(subscription, new Date()),
          subscriptionStatus: subscription.status,
          periodEnd: subscription.periodEnd.toISOString(),
          ocrCount,
          storageBytes,
        })),
        page: pageInfo(query, all?.total ?? 0),
      };
    });
  }

  changeStatus(auth: AuthContext, id: string, { status }: TenantStatusInput): Promise<void> {
    return this.changeTenant(auth, id, 'platform.tenant_status_changed', { status });
  }

  changeFeatures(auth: AuthContext, id: string, input: TenantFeaturesInput): Promise<void> {
    return this.changeTenant(auth, id, 'platform.tenant_features_changed', input);
  }

  private async changeTenant(
    auth: AuthContext,
    id: string,
    action: string,
    values: TenantStatusInput | TenantFeaturesInput,
  ): Promise<void> {
    await this.asPlatform(auth, async (tx) => {
      await setContext(tx, { userId: auth.userId, tenantId: id, platform: true });
      const [before] = await tx
        .select({ status: tenants.status, disabledFeatures: tenants.disabledFeatures })
        .from(tenants)
        .where(eq(tenants.id, id))
        .for('update');
      if (!before) throw notFound();
      await tx.update(tenants).set(values).where(eq(tenants.id, id));
      await this.audit.record(tx, {
        action,
        entityType: 'tenant',
        entityId: id,
        actorUserId: auth.userId,
        tenantId: id,
        before,
        after: { ...before, ...values },
      });
    });
  }

  plans(auth: AuthContext): Promise<PlatformPlan[]> {
    return this.asPlatform(auth, async (tx) => {
      const rows = await tx.select().from(plans).orderBy(asc(plans.companyLimit));
      return rows.map(toPlatformPlan);
    });
  }

  updatePlan(auth: AuthContext, code: PlanCode, input: UpdatePlanInput): Promise<PlatformPlan> {
    const { version, ...values } = input;
    return this.asPlatform(auth, async (tx) => {
      const [before] = await tx.select().from(plans).where(eq(plans.code, code));
      const [row] = await tx
        .update(plans)
        .set({ ...values, version: sql`${plans.version} + 1` })
        .where(and(eq(plans.code, code), eq(plans.version, version)))
        .returning();
      if (!row || !before) {
        throw new AppException(
          409,
          'VERSION_CONFLICT',
          'Kayıt başkası tarafından değiştirilmiş. Sayfayı yenileyin.',
        );
      }
      await this.audit.record(tx, {
        action: 'platform.plan_updated',
        entityType: 'plan',
        actorUserId: auth.userId,
        before: { ...before },
        after: { ...row },
      });
      return toPlatformPlan(row);
    });
  }

  private asPlatform<T>(auth: AuthContext, run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.database.withContext({ userId: auth.userId, platform: true }, run);
  }
}
