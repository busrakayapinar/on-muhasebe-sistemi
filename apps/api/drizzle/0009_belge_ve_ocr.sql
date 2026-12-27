CREATE TABLE "document_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"s3_key" text,
	"original_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256_hash" text,
	"scan_status" text DEFAULT 'PENDING' NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_files_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "document_files_type" CHECK ("document_files"."mime_type" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "document_files_scan" CHECK ("document_files"."scan_status" IN ('PENDING', 'VERIFIED', 'REJECTED')),
	CONSTRAINT "document_files_size" CHECK ("document_files"."size_bytes" BETWEEN 1 AND 15728640),
	CONSTRAINT "document_files_verified" CHECK ("document_files"."scan_status" <> 'VERIFIED' OR ("document_files"."s3_key" IS NOT NULL AND "document_files"."sha256_hash" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "ocr_extractions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_file_id" uuid NOT NULL,
	"status" text NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"failure_code" text,
	"raw_json" jsonb,
	"suggested_json" jsonb,
	"normalized_fields_json" jsonb NOT NULL,
	"corrections_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"overall_confidence" numeric(5, 4),
	"duplicate_of_document_id" uuid,
	"financial_document_id" uuid,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ocr_extractions_file" UNIQUE("tenant_id","company_id","document_file_id"),
	CONSTRAINT "ocr_extractions_document" UNIQUE("tenant_id","company_id","financial_document_id"),
	CONSTRAINT "ocr_extractions_status" CHECK ("ocr_extractions"."status" IN ('QUEUED', 'READY', 'NEEDS_REVIEW', 'MANUAL', 'APPROVED', 'DISCARDED')),
	CONSTRAINT "ocr_extractions_approved" CHECK (("ocr_extractions"."status" = 'APPROVED') = ("ocr_extractions"."financial_document_id" IS NOT NULL) AND ("ocr_extractions"."status" <> 'APPROVED' OR "ocr_extractions"."reviewed_by" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_files" ADD CONSTRAINT "document_files_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocr_extractions" ADD CONSTRAINT "ocr_extractions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocr_extractions" ADD CONSTRAINT "ocr_extractions_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocr_extractions" ADD CONSTRAINT "ocr_extractions_file_fk" FOREIGN KEY ("tenant_id","company_id","document_file_id") REFERENCES "public"."document_files"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocr_extractions" ADD CONSTRAINT "ocr_extractions_document_fk" FOREIGN KEY ("tenant_id","company_id","financial_document_id") REFERENCES "public"."financial_documents"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ocr_extractions" ADD CONSTRAINT "ocr_extractions_duplicate_fk" FOREIGN KEY ("tenant_id","company_id","duplicate_of_document_id") REFERENCES "public"."financial_documents"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_files_hash" ON "document_files" USING btree ("tenant_id","company_id","sha256_hash");--> statement-breakpoint
CREATE INDEX "ocr_extractions_date" ON "ocr_extractions" USING btree ("tenant_id","company_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ocr_extractions_status" ON "ocr_extractions" USING btree ("tenant_id","status");