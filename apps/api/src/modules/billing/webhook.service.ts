import { Injectable, Logger } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { IncomingHttpHeaders } from 'node:http';
import { AuditService } from '../../common/audit/audit.service';
import { AppException, notFound } from '../../common/errors/app.exception';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  billingAgreements,
  billingEvents,
  subscriptionPayments,
  subscriptions,
} from '../../infrastructure/database/schema';
import { setContext, type Transaction } from '../../infrastructure/database/tenant-context';
import { MetricsService } from '../../infrastructure/redis/metrics.service';
import { BillingProviders } from './billing.provider';
import type { BillingEvent } from './providers/provider';

type Agreement = typeof billingAgreements.$inferSelect;
type Subscription = typeof subscriptions.$inferSelect;

/**
 * Ödeme bildirimi. Aynı bildirim kaç kez gelirse gelsin tek kez işlenir: olay ve ödeme kayıtları
 * veritabanında benzersizdir ve abonelik satırı kilitliyken yazılır.
 */
@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly providers: BillingProviders,
    private readonly metrics: MetricsService,
  ) {}

  async receive(providerName: string, body: unknown, headers: IncomingHttpHeaders): Promise<void> {
    const provider = this.providers.named(providerName);
    const event = Buffer.isBuffer(body) ? provider.readWebhook(body, headers) : 'invalid';
    if (event === 'invalid') {
      this.metrics.count('rejectedWebhooks');
      this.audit.markHandled();
      throw new AppException(401, 'WEBHOOK_SIGNATURE_INVALID', 'Bildirim imzası geçersiz.');
    }
    if (event === 'ignored') {
      this.audit.markHandled();
      return;
    }
    await this.database.withContext({ lookupBillingRef: event.subscriptionRef }, async (tx) => {
      const [found] = await tx
        .select({ id: billingAgreements.id, tenantId: billingAgreements.tenantId })
        .from(billingAgreements)
        .where(
          and(
            eq(billingAgreements.provider, provider.name),
            eq(billingAgreements.subscriptionRef, event.subscriptionRef),
          ),
        );
      // Abonelik kodu henüz bağlanmamış olabilir; başarısız yanıt alan sağlayıcı yeniden gönderir.
      if (!found) throw notFound();
      await setContext(tx, { tenantId: found.tenantId });
      await this.apply(tx, found.tenantId, found.id, event);
    });
  }

  private async apply(tx: Transaction, tenantId: string, agreementId: string, event: BillingEvent) {
    const [subscription] = await tx
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, tenantId))
      .for('update');
    const [agreement] = await tx
      .select()
      .from(billingAgreements)
      .where(and(eq(billingAgreements.tenantId, tenantId), eq(billingAgreements.id, agreementId)));
    if (!subscription || !agreement) throw new Error('Abonelik kaydı eksik');
    const { type, orderRef } = event;
    const recorded = await tx
      .insert(billingEvents)
      .values({ tenantId, agreementId, provider: agreement.provider, type, orderRef })
      .onConflictDoNothing()
      .returning({ id: billingEvents.id });
    if (recorded.length === 0) {
      this.audit.markHandled();
      return;
    }
    const applied =
      type === 'PAYMENT_SUCCEEDED'
        ? await this.succeed(tx, subscription, agreement, orderRef)
        : await this.fail(tx, subscription, agreement, orderRef);
    await this.audit.record(tx, {
      action: type === 'PAYMENT_SUCCEEDED' ? 'billing.payment_succeeded' : 'billing.payment_failed',
      entityType: 'billing_agreement',
      entityId: agreementId,
      tenantId,
      after: { planCode: agreement.planCode, applied },
    });
  }

  private async succeed(
    tx: Transaction,
    subscription: Subscription,
    agreement: Agreement,
    orderRef: string,
  ): Promise<boolean> {
    const { tenantId, planCode, provider, amount, currency } = agreement;
    const current = subscription.agreementId === agreement.id;
    const replaceable = subscription.status === 'TRIAL' || subscription.status === 'CANCELED';
    const applied = current || (agreement.status === 'PENDING' && replaceable);
    // Kalan süre yalnızca aynı planda korunur; başka planın süresi yeni plana çevrilmez.
    const start = subscription.planCode === planCode && subscription.periodEnd > new Date();
    const periodStart = start ? subscription.periodEnd : sql<Date>`now()`;
    const [payment] = await tx
      .insert(subscriptionPayments)
      .values({
        tenantId,
        agreementId: agreement.id,
        provider,
        orderRef,
        planCode,
        amount,
        currency,
        ...(applied
          ? {
              periodStart,
              periodEnd: start
                ? sql`${subscription.periodEnd.toISOString()}::timestamptz + interval '1 month'`
                : sql`now() + interval '1 month'`,
            }
          : {}),
      })
      .returning();
    if (!payment?.periodStart || !payment.periodEnd) {
      // Para alınmış ama hak verilmemiştir; iade elle değerlendirilmeli.
      this.logger.error({ agreementId: agreement.id }, 'Geçerli olmayan aboneliğe ödeme geldi');
      return false;
    }
    if (agreement.status === 'PENDING') {
      await tx
        .update(billingAgreements)
        .set({ status: 'ACTIVE' })
        .where(
          and(eq(billingAgreements.tenantId, tenantId), eq(billingAgreements.id, agreement.id)),
        );
    }
    await tx
      .update(subscriptions)
      .set({
        planCode,
        agreementId: agreement.id,
        status: agreement.status === 'CANCELED' ? 'CANCELED' : 'ACTIVE',
        periodStart: payment.periodStart,
        periodEnd: payment.periodEnd,
      })
      .where(eq(subscriptions.tenantId, tenantId));
    return true;
  }

  /** Geç gelen başarısızlık, aynı siparişin tahsil edilmiş ödemesini geri almaz. */
  private async fail(
    tx: Transaction,
    subscription: Subscription,
    agreement: Agreement,
    orderRef: string,
  ): Promise<boolean> {
    const { tenantId, provider } = agreement;
    const paid = await tx
      .select({ id: subscriptionPayments.id })
      .from(subscriptionPayments)
      .where(
        and(
          eq(subscriptionPayments.tenantId, tenantId),
          eq(subscriptionPayments.provider, provider),
          eq(subscriptionPayments.orderRef, orderRef),
        ),
      );
    const relevant = subscription.agreementId === agreement.id && subscription.status === 'ACTIVE';
    if (paid.length > 0 || !relevant) return false;
    await tx
      .update(subscriptions)
      .set({ status: 'PAST_DUE' })
      .where(eq(subscriptions.tenantId, tenantId));
    return true;
  }
}
