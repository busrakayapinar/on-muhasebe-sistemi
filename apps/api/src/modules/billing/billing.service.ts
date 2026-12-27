import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type BillingOverview,
  type CheckoutInput,
  type CheckoutTicket,
  effectivePlan,
  type Plan,
  type TestPaymentInput,
} from '@on-muhasebe/shared';
import { and, asc, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { TenantContext } from '../../common/access/access.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  billingAgreements,
  plans,
  subscriptionPayments,
  subscriptions,
  users,
} from '../../infrastructure/database/schema';
import type { Transaction } from '../../infrastructure/database/tenant-context';
import { RateLimiter } from '../../infrastructure/redis/rate-limiter.service';
import { BillingProviders } from './billing.provider';
import { QuotaService } from './quota.service';
import { WebhookService } from './webhook.service';

const PAYMENT_LIMIT = 24;

export const toPlan = (row: typeof plans.$inferSelect): Plan => ({
  code: row.code,
  companyLimit: row.companyLimit,
  userLimit: row.userLimit,
  monthlyOcrLimit: row.monthlyOcrLimit,
  storageLimitBytes: row.storageLimitBytes,
  monthlyPrice: row.monthlyPrice,
  currency: row.currency,
});

@Injectable()
export class BillingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly limiter: RateLimiter,
    private readonly quota: QuotaService,
    private readonly providers: BillingProviders,
    private readonly webhooks: WebhookService,
  ) {}

  overview(scope: TenantContext): Promise<BillingOverview> {
    return this.database.withTenantContext(scope, async (tx) => {
      const subscription = await this.subscription(tx, scope.tenantId);
      const { usage } = await this.quota.usage(tx, scope.tenantId);
      const catalog = await tx.select().from(plans).orderBy(asc(plans.companyLimit));
      const payments = await tx
        .select()
        .from(subscriptionPayments)
        .where(
          and(
            eq(subscriptionPayments.tenantId, scope.tenantId),
            isNotNull(subscriptionPayments.periodStart),
          ),
        )
        .orderBy(desc(subscriptionPayments.createdAt))
        .limit(PAYMENT_LIMIT);
      return {
        provider: this.providers.name,
        planCode: subscription.planCode,
        effectivePlanCode: effectivePlan(subscription, new Date()),
        status: subscription.status,
        periodEnd: subscription.periodEnd.toISOString(),
        renews: subscription.status === 'ACTIVE' || subscription.status === 'PAST_DUE',
        usage,
        plans: catalog.map(toPlan),
        payments: payments.flatMap(({ periodStart, periodEnd, ...row }) =>
          periodStart && periodEnd
            ? [
                {
                  id: row.id,
                  planCode: row.planCode,
                  amount: row.amount,
                  currency: row.currency,
                  periodStart: periodStart.toISOString(),
                  periodEnd: periodEnd.toISOString(),
                  createdAt: row.createdAt.toISOString(),
                },
              ]
            : [],
        ),
      };
    });
  }

  async assertCheckoutAllowed(scope: TenantContext): Promise<void> {
    // Sağlayıcı kapalıysa boş kayıt oluşmadan burada durur.
    void this.providers.current;
    await this.limiter.consume({
      name: 'billing-checkout',
      subject: scope.tenantId,
      max: 10,
      windowSeconds: 60 * 60,
    });
  }

  async register(tx: Transaction, scope: TenantContext, { planCode }: CheckoutInput) {
    const subscription = await this.subscription(tx, scope.tenantId, true);
    if (subscription.status === 'ACTIVE' || subscription.status === 'PAST_DUE') {
      throw new AppException(
        409,
        'SUBSCRIPTION_ACTIVE',
        'Yenilenen bir aboneliğiniz var. Plan değiştirmek için önce onu iptal edin.',
      );
    }
    const [plan] = await tx.select().from(plans).where(eq(plans.code, planCode));
    if (!plan?.monthlyPrice) {
      throw new AppException(409, 'PLAN_NOT_FOR_SALE', 'Bu plan henüz satışa açılmadı.');
    }
    const id = randomUUID();
    await tx.insert(billingAgreements).values({
      id,
      tenantId: scope.tenantId,
      provider: this.providers.current.name,
      planCode,
      amount: plan.monthlyPrice,
      currency: plan.currency,
      createdBy: scope.userId,
    });
    await this.record(tx, scope, 'billing.checkout_started', id, { planCode });
    return { id };
  }

  /** Sağlayıcı çağrısı transaction dışındadır; müşteri bilgisi hiçbir kayda yazılmaz. */
  async start(scope: TenantContext, id: string, customer: CheckoutInput): Promise<CheckoutTicket> {
    const { email, planRef } = await this.database.withTenantContext(scope, async (tx) => {
      const [user] = await tx
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, scope.userId));
      const [plan] = await tx
        .select({ planRef: plans.providerPlanRef })
        .from(plans)
        .where(eq(plans.code, customer.planCode));
      if (!user || !plan) throw notFound();
      return { ...user, ...plan };
    });
    const { token, html } = await this.providers.current.startCheckout({
      agreementId: id,
      planRef,
      email,
      customer,
    });
    await this.database.withTenantContext(scope, (tx) =>
      tx
        .update(billingAgreements)
        .set({ checkoutToken: token })
        .where(and(this.own(scope, id), isNull(billingAgreements.subscriptionRef))),
    );
    return html === null ? { kind: 'test', id } : { kind: 'form', id, html };
  }

  /**
   * Formdan dönen kullanıcının abonelik kodunu sağlayıcıdan okuyup bağlar. Hak vermez: süre
   * yalnızca imzalı ödeme bildirimiyle başlar.
   */
  async complete(scope: TenantContext, id: string): Promise<void> {
    const agreement = await this.database.withTenantContext(scope, async (tx) => {
      const [row] = await tx.select().from(billingAgreements).where(this.own(scope, id));
      if (!row) throw notFound();
      return row;
    });
    if (agreement.subscriptionRef) {
      this.audit.markHandled();
      return;
    }
    const provider = this.providers.named(agreement.provider);
    const result = agreement.checkoutToken
      ? await provider.checkoutResult(agreement.checkoutToken)
      : null;
    if (!result) {
      throw new AppException(409, 'CHECKOUT_INCOMPLETE', 'Ödeme adımı tamamlanmadı.');
    }
    await this.database.withTenantContext(scope, async (tx) => {
      await tx
        .update(billingAgreements)
        .set({ subscriptionRef: result.subscriptionRef })
        .where(and(this.own(scope, id), isNull(billingAgreements.subscriptionRef)));
      await this.record(tx, scope, 'billing.checkout_completed', id);
    });
  }

  /** Yalnızca sahte sağlayıcıda vardır; bildirimi gerçek webhook yolundan geçirir. */
  async testPayment(scope: TenantContext, id: string, { outcome }: TestPaymentInput) {
    const { fake } = this.providers;
    await this.complete(scope, id);
    const subscriptionRef = await this.database.withTenantContext(scope, async (tx) => {
      const [row] = await tx
        .select({ ref: billingAgreements.subscriptionRef })
        .from(billingAgreements)
        .where(this.own(scope, id));
      if (!row?.ref) throw notFound();
      return row.ref;
    });
    const { body, headers } = fake.createWebhook({
      type: outcome === 'SUCCESS' ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED',
      subscriptionRef,
      orderRef: randomUUID(),
    });
    await this.webhooks.receive('fake', body, headers);
  }

  /** Ödenmiş süre sonuna kadar plan geçerli kalır; sağlayıcı reddederse hiçbir şey değişmez. */
  async cancel(tx: Transaction, scope: TenantContext): Promise<void> {
    const subscription = await this.subscription(tx, scope.tenantId, true);
    if (subscription.status === 'CANCELED') {
      throw new AppException(409, 'SUBSCRIPTION_CANCELED', 'Aboneliğiniz zaten iptal edilmiş.');
    }
    await tx
      .update(subscriptions)
      .set({ status: 'CANCELED' })
      .where(eq(subscriptions.tenantId, scope.tenantId));
    await this.record(tx, scope, 'billing.canceled', scope.tenantId, {
      planCode: subscription.planCode,
    });
    if (!subscription.agreementId) return;
    const [agreement] = await tx
      .update(billingAgreements)
      .set({ status: 'CANCELED' })
      .where(this.own(scope, subscription.agreementId))
      .returning();
    if (!agreement?.subscriptionRef) throw new Error('Abonelik kodu eksik');
    await this.providers.named(agreement.provider).cancel(agreement.subscriptionRef);
  }

  private async subscription(tx: Transaction, tenantId: string, lock = false) {
    const query = tx.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId));
    const [row] = await (lock ? query.for('update') : query);
    if (!row) throw new Error('Hesabın abonelik kaydı yok');
    return row;
  }

  private own(scope: TenantContext, id: string) {
    return and(eq(billingAgreements.tenantId, scope.tenantId), eq(billingAgreements.id, id));
  }

  private record(
    tx: Transaction,
    scope: TenantContext,
    action: string,
    entityId: string,
    after: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.record(tx, {
      action,
      entityType: 'billing',
      entityId,
      actorUserId: scope.userId,
      tenantId: scope.tenantId,
      after,
    });
  }
}
