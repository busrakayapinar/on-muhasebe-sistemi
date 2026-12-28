import { z } from 'zod';
import { PLAN_CODES, planSchema, SUBSCRIPTION_STATUSES } from './billing';
import { TENANT_FEATURES } from './features';
import { moneyStringSchema, uuidSchema } from './schemas';

/** Bu süre işlem yapılmazsa platform paneli yeniden doğrulama kodu ister. */
export const PLATFORM_IDLE_MINUTES = 15;
export const SUPPORT_ACCESS_MAX_MINUTES = 120;
export const SUPPORT_DURATIONS = [30, 60, 120] as const;

export const SUPPORT_STATUSES = ['OPEN', 'ACCESS_REQUESTED', 'ACTIVE', 'ENDED'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

const timestamp = z.string().datetime();
const count = z.number().int().nonnegative();
const reason = z.string().trim().min(10).max(500);

export const createSupportRequestSchema = z.object({ companyId: uuidSchema, reason }).strict();
export type CreateSupportRequestInput = z.infer<typeof createSupportRequestSchema>;
export const requestAccessSchema = z.object({ reason }).strict();
export const approveAccessSchema = z
  .object({
    /** Onaylanan kişi ve gerekçe ekranda görülenle aynı olmalı. */
    adminReason: z.string().min(1).max(500),
    minutes: z.union([z.literal(30), z.literal(60), z.literal(120)]),
  })
  .strict();
export type ApproveAccessInput = z.infer<typeof approveAccessSchema>;

const supportFields = {
  id: uuidSchema,
  status: z.enum(SUPPORT_STATUSES),
  reason: z.string(),
  adminReason: z.string().nullable(),
  createdAt: timestamp,
  approvedAt: timestamp.nullable(),
  expiresAt: timestamp.nullable(),
  endedAt: timestamp.nullable(),
};
export const supportRequestListSchema = z.object({
  data: z.array(z.object({ ...supportFields, companyName: z.string() }).strict()),
});
export type SupportRequestList = z.infer<typeof supportRequestListSchema>;

export const supportEventListSchema = z.object({
  data: z.array(
    z
      .object({ id: uuidSchema, action: z.string(), path: z.string().nullable(), at: timestamp })
      .strict(),
  ),
});
export type SupportEventList = z.infer<typeof supportEventListSchema>;

/** Şirket adı bilerek yoktur: onaydan önce yönetici yalnızca hesabın adını görür. */
export const platformSupportListSchema = z.object({
  data: z.array(z.object({ ...supportFields, tenantName: z.string(), mine: z.boolean() }).strict()),
});
export type PlatformSupportList = z.infer<typeof platformSupportListSchema>;
export const enteredSupportSchema = z.object({ companyId: uuidSchema }).strict();
export type EnteredSupport = z.infer<typeof enteredSupportSchema>;

export const platformTenantQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type PlatformTenantQuery = z.infer<typeof platformTenantQuerySchema>;

export const TENANT_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export const tenantStatusSchema = z.object({ status: z.enum(TENANT_STATUSES) }).strict();
export type TenantStatusInput = z.infer<typeof tenantStatusSchema>;

export const platformTenantListSchema = z.object({
  data: z.array(
    z
      .object({
        id: uuidSchema,
        name: z.string(),
        status: z.enum(TENANT_STATUSES),
        disabledFeatures: z.array(z.enum(TENANT_FEATURES)),
        createdAt: timestamp,
        planCode: z.enum(PLAN_CODES),
        effectivePlanCode: z.enum(PLAN_CODES),
        subscriptionStatus: z.enum(SUBSCRIPTION_STATUSES),
        periodEnd: timestamp,
        ocrCount: count,
        storageBytes: count,
      })
      .strict(),
  ),
  page: z.object({
    page: count,
    pageSize: count,
    totalItems: count,
    totalPages: count,
  }),
});
export type PlatformTenantList = z.infer<typeof platformTenantListSchema>;

export const platformPlanSchema = planSchema
  .extend({ providerPlanRef: z.string().nullable(), version: z.number().int() })
  .strict();
export type PlatformPlan = z.infer<typeof platformPlanSchema>;
export const platformPlanListSchema = z.object({ data: z.array(platformPlanSchema) });
const limit = z.number().int().min(1).max(1_000_000);
export const updatePlanSchema = z
  .object({
    companyLimit: limit,
    userLimit: limit,
    monthlyOcrLimit: limit,
    storageLimitBytes: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    monthlyPrice: moneyStringSchema
      .refine((value) => !value.startsWith('-') && /[1-9]/.test(value))
      .nullable(),
    providerPlanRef: z.string().trim().min(1).max(100).nullable(),
    version: z.number().int().positive(),
  })
  .strict();
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;

export const platformOverviewSchema = z
  .object({
    tenants: z.object({ active: count, suspended: count }).strict(),
    subscriptions: z.array(
      z.object({ status: z.enum(SUBSCRIPTION_STATUSES), total: count }).strict(),
    ),
    /** Kuyruğa ulaşılamazsa sayılar `null` olur. */
    queues: z.array(
      z
        .object({
          name: z.string(),
          counts: z.object({ waiting: count, active: count, failed: count }).strict().nullable(),
        })
        .strict(),
    ),
    /** Son 24 saat; ölçüm okunamazsa `null`. */
    errors: z
      .object({ requests: count, serverErrors: count, rejectedWebhooks: count })
      .strict()
      .nullable(),
  })
  .strict();
export type PlatformOverview = z.infer<typeof platformOverviewSchema>;
