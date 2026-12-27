CREATE TABLE "report_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"report_type" text NOT NULL,
	"format" text NOT NULL,
	"filters_json" jsonb NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"failure_code" text,
	"data_cutoff_at" timestamp with time zone,
	"file_s3_key" text,
	"sha256_hash" text,
	"generated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_snapshots_type" CHECK ("report_snapshots"."report_type" IN ('INCOME_EXPENSE', 'CASH_FLOW', 'AGING', 'SPENDING', 'VAT_PRECHECK', 'LEDGER_DRAFT')),
	CONSTRAINT "report_snapshots_format" CHECK ("report_snapshots"."format" IN ('pdf', 'xlsx', 'csv', 'xml')),
	CONSTRAINT "report_snapshots_status" CHECK ("report_snapshots"."status" IN ('QUEUED', 'READY', 'FAILED')),
	CONSTRAINT "report_snapshots_ready" CHECK (num_nonnulls("report_snapshots"."data_cutoff_at", "report_snapshots"."file_s3_key", "report_snapshots"."sha256_hash") = CASE "report_snapshots"."status" WHEN 'READY' THEN 3 ELSE 0 END),
	CONSTRAINT "report_snapshots_failed" CHECK (("report_snapshots"."status" = 'FAILED') = ("report_snapshots"."failure_code" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "report_snapshots" ADD CONSTRAINT "report_snapshots_generated_by_users_id_fk" FOREIGN KEY ("generated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_snapshots" ADD CONSTRAINT "report_snapshots_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "report_snapshots_date" ON "report_snapshots" USING btree ("tenant_id","company_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "report_snapshots_status" ON "report_snapshots" USING btree ("tenant_id","status");