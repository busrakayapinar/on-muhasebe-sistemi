CREATE TABLE "billing_agreements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"plan_code" text NOT NULL,
	"amount" numeric(19, 4) NOT NULL,
	"currency" text NOT NULL,
	"checkout_token" text,
	"subscription_ref" text,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_agreements_tenant_id" UNIQUE("tenant_id","id"),
	CONSTRAINT "billing_agreements_ref" UNIQUE("provider","subscription_ref"),
	CONSTRAINT "billing_agreements_provider" CHECK ("billing_agreements"."provider" IN ('fake', 'iyzico')),
	CONSTRAINT "billing_agreements_status" CHECK ("billing_agreements"."status" IN ('PENDING', 'ACTIVE', 'CANCELED'))
);
--> statement-breakpoint
CREATE TABLE "billing_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"type" text NOT NULL,
	"order_ref" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_events_once" UNIQUE("provider","type","order_ref"),
	CONSTRAINT "billing_events_type" CHECK ("billing_events"."type" IN ('PAYMENT_SUCCEEDED', 'PAYMENT_FAILED'))
);
--> statement-breakpoint
CREATE TABLE "break_glass_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"reason" text NOT NULL,
	"admin_user_id" uuid,
	"admin_reason" text,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "break_glass_sessions_admin" CHECK (("break_glass_sessions"."admin_user_id" IS NULL) = ("break_glass_sessions"."admin_reason" IS NULL)),
	CONSTRAINT "break_glass_sessions_approval" CHECK (num_nonnulls("break_glass_sessions"."approved_by", "break_glass_sessions"."approved_at", "break_glass_sessions"."expires_at") IN (0, 3) AND ("break_glass_sessions"."approved_by" IS NULL OR "break_glass_sessions"."admin_user_id" IS NOT NULL)),
	CONSTRAINT "break_glass_sessions_self" CHECK ("break_glass_sessions"."approved_by" <> "break_glass_sessions"."admin_user_id"),
	CONSTRAINT "break_glass_sessions_duration" CHECK ("break_glass_sessions"."expires_at" > "break_glass_sessions"."approved_at" AND "break_glass_sessions"."expires_at" <= "break_glass_sessions"."approved_at" + interval '2 hours')
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"code" text PRIMARY KEY NOT NULL,
	"company_limit" integer NOT NULL,
	"user_limit" integer NOT NULL,
	"monthly_ocr_limit" integer NOT NULL,
	"storage_limit_bytes" bigint NOT NULL,
	"monthly_price" numeric(19, 4),
	"currency" text DEFAULT 'TRY' NOT NULL,
	"provider_plan_ref" text,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "plans_code" CHECK ("plans"."code" IN ('STARTER', 'PRO', 'ACCOUNTANT_OFFICE')),
	CONSTRAINT "plans_limits" CHECK (least("plans"."company_limit", "plans"."user_limit", "plans"."monthly_ocr_limit", "plans"."storage_limit_bytes") > 0),
	CONSTRAINT "plans_price" CHECK ("plans"."monthly_price" > 0)
);
--> statement-breakpoint
CREATE TABLE "subscription_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"agreement_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"order_ref" text NOT NULL,
	"plan_code" text NOT NULL,
	"amount" numeric(19, 4) NOT NULL,
	"currency" text NOT NULL,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_payments_order" UNIQUE("provider","order_ref"),
	CONSTRAINT "subscription_payments_period" CHECK (num_nonnulls("subscription_payments"."period_start", "subscription_payments"."period_end") IN (0, 2))
);
--> statement-breakpoint
CREATE TABLE "subscriptions" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"plan_code" text NOT NULL,
	"status" text NOT NULL,
	"period_start" timestamp with time zone DEFAULT now() NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"agreement_id" uuid,
	CONSTRAINT "subscriptions_status" CHECK ("subscriptions"."status" IN ('TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELED')),
	CONSTRAINT "subscriptions_period" CHECK ("subscriptions"."period_end" > "subscriptions"."period_start")
);
--> statement-breakpoint
CREATE TABLE "tenant_exports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"file_s3_key" text,
	"size_bytes" bigint,
	"expires_at" timestamp with time zone,
	"requested_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_exports_status" CHECK ("tenant_exports"."status" IN ('QUEUED', 'READY', 'FAILED')),
	CONSTRAINT "tenant_exports_ready" CHECK (num_nonnulls("tenant_exports"."file_s3_key", "tenant_exports"."size_bytes", "tenant_exports"."expires_at") = CASE "tenant_exports"."status" WHEN 'READY' THEN 3 ELSE 0 END)
);
--> statement-breakpoint
CREATE TABLE "usage_counters" (
	"tenant_id" uuid NOT NULL,
	"month" date NOT NULL,
	"ocr_count" integer DEFAULT 0 NOT NULL,
	"storage_bytes" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_counters_pk" PRIMARY KEY("tenant_id","month"),
	CONSTRAINT "usage_counters_values" CHECK (least("usage_counters"."ocr_count", "usage_counters"."storage_bytes") >= 0)
);
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "platform_seen_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "break_glass_id" uuid;--> statement-breakpoint
ALTER TABLE "billing_agreements" ADD CONSTRAINT "billing_agreements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_agreements" ADD CONSTRAINT "billing_agreements_plan_code_plans_code_fk" FOREIGN KEY ("plan_code") REFERENCES "public"."plans"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_agreements" ADD CONSTRAINT "billing_agreements_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_agreements" ADD CONSTRAINT "billing_agreements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_agreement_fk" FOREIGN KEY ("tenant_id","agreement_id") REFERENCES "public"."billing_agreements"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "break_glass_sessions" ADD CONSTRAINT "break_glass_sessions_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "break_glass_sessions" ADD CONSTRAINT "break_glass_sessions_admin_user_id_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "break_glass_sessions" ADD CONSTRAINT "break_glass_sessions_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "break_glass_sessions" ADD CONSTRAINT "break_glass_sessions_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_agreement_fk" FOREIGN KEY ("tenant_id","agreement_id") REFERENCES "public"."billing_agreements"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_code_plans_code_fk" FOREIGN KEY ("plan_code") REFERENCES "public"."plans"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_agreement_fk" FOREIGN KEY ("tenant_id","agreement_id") REFERENCES "public"."billing_agreements"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_exports" ADD CONSTRAINT "tenant_exports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_exports" ADD CONSTRAINT "tenant_exports_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_counters" ADD CONSTRAINT "usage_counters_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_agreements_status" ON "billing_agreements" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "billing_events_date" ON "billing_events" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "break_glass_sessions_date" ON "break_glass_sessions" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "subscription_payments_date" ON "subscription_payments" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tenant_exports_date" ON "tenant_exports" USING btree ("tenant_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_exports_single" ON "tenant_exports" USING btree ("tenant_id") WHERE "tenant_exports"."status" = 'QUEUED';--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_break_glass_id_break_glass_sessions_id_fk" FOREIGN KEY ("break_glass_id") REFERENCES "public"."break_glass_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenants" DROP COLUMN "plan_id";