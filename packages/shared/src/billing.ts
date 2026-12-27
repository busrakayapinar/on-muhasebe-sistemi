import { z } from 'zod';
import { moneyStringSchema, uuidSchema } from './schemas';

export const PLAN_CODES = ['STARTER', 'PRO', 'ACCOUNTANT_OFFICE'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

export const SUBSCRIPTION_STATUSES = ['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const QUOTA_METRICS = ['company', 'user', 'ocr', 'storage'] as const;
export type QuotaMetric = (typeof QUOTA_METRICS)[number];

export const BILLING_PROVIDERS = ['disabled', 'fake', 'iyzico'] as const;
export type BillingProviderName = (typeof BILLING_PROVIDERS)[number];

export const TRIAL_DAYS = 30;
/** Yenileme bildirimi dönem bitiminden sonra gelir; bu sürede ücretli plan düşürülmez. */
export const RENEWAL_GRACE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Süresi biten abonelik Starter limitlerine iner; veri silinmez, erişim kesilmez. */
export function effectivePlan(
  subscription: { planCode: PlanCode; status: SubscriptionStatus; periodEnd: Date },
  now: Date,
): PlanCode {
  const renews = subscription.status === 'ACTIVE' || subscription.status === 'PAST_DUE';
  const end = subscription.periodEnd.getTime() + (renews ? RENEWAL_GRACE_DAYS * DAY_MS : 0);
  return now.getTime() < end ? subscription.planCode : 'STARTER';
}

/** Eklenecek miktar sınırı aşıyor mu? Zaten aşılmış sınırda da yeni ekleme durur. */
export const exceedsQuota = (used: number, amount: number, limit: number) => used + amount > limit;

const timestamp = z.string().datetime();
const count = z.number().int().nonnegative();

export const planSchema = z
  .object({
    code: z.enum(PLAN_CODES),
    companyLimit: count,
    userLimit: count,
    monthlyOcrLimit: count,
    storageLimitBytes: count,
    /** Fiyatı belirlenmemiş plan satın alınamaz. */
    monthlyPrice: moneyStringSchema.nullable(),
    currency: z.string(),
  })
  .strict();
export type Plan = z.infer<typeof planSchema>;

const usageSchema = z.object({ metric: z.enum(QUOTA_METRICS), used: count, limit: count }).strict();
export type Usage = z.infer<typeof usageSchema>;

export const billingOverviewSchema = z
  .object({
    provider: z.enum(BILLING_PROVIDERS),
    planCode: z.enum(PLAN_CODES),
    /** Süre bittiyse abonelikteki plandan farklıdır. */
    effectivePlanCode: z.enum(PLAN_CODES),
    status: z.enum(SUBSCRIPTION_STATUSES),
    periodEnd: timestamp,
    /** Sağlayıcıda kendiliğinden yenilenen abonelik var. */
    renews: z.boolean(),
    usage: z.array(usageSchema),
    plans: z.array(planSchema),
    payments: z.array(
      z
        .object({
          id: uuidSchema,
          planCode: z.enum(PLAN_CODES),
          amount: moneyStringSchema,
          currency: z.string(),
          periodStart: timestamp,
          periodEnd: timestamp,
          createdAt: timestamp,
        })
        .strict(),
    ),
  })
  .strict();
export type BillingOverview = z.infer<typeof billingOverviewSchema>;

/** Ödeme sağlayıcısının istediği fatura kişisi. Sağlayıcıya iletilir; saklanmaz ve loglanmaz. */
export const checkoutSchema = z
  .object({
    planCode: z.enum(PLAN_CODES),
    firstName: z.string().trim().min(2).max(60),
    lastName: z.string().trim().min(2).max(60),
    phone: z.string().regex(/^\+90\d{10}$/),
    identityNumber: z.string().regex(/^\d{11}$/),
    address: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(60),
  })
  .strict();
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const checkoutTicketSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('test'), id: uuidSchema }).strict(),
  z.object({ kind: z.literal('form'), id: uuidSchema, html: z.string() }).strict(),
]);
export type CheckoutTicket = z.infer<typeof checkoutTicketSchema>;

export const testPaymentSchema = z.object({ outcome: z.enum(['SUCCESS', 'FAILURE']) }).strict();
export type TestPaymentInput = z.infer<typeof testPaymentSchema>;

export const TENANT_EXPORT_STATUSES = ['QUEUED', 'READY', 'FAILED'] as const;
export type TenantExportStatus = (typeof TENANT_EXPORT_STATUSES)[number];
export const TENANT_EXPORT_DAYS = 7;

export const tenantExportListSchema = z.object({
  data: z.array(
    z
      .object({
        id: uuidSchema,
        status: z.enum([...TENANT_EXPORT_STATUSES, 'EXPIRED']),
        sizeBytes: count.nullable(),
        createdAt: timestamp,
        expiresAt: timestamp.nullable(),
      })
      .strict(),
  ),
});
export type TenantExportList = z.infer<typeof tenantExportListSchema>;
