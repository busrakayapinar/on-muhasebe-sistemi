CREATE TABLE "bank_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"line_id" uuid NOT NULL,
	"treasury_account_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"rule_run_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_matches_line" UNIQUE("tenant_id","company_id","line_id"),
	CONSTRAINT "bank_matches_entry" UNIQUE("tenant_id","company_id","journal_entry_id","treasury_account_id"),
	CONSTRAINT "bank_matches_kind" CHECK ("bank_matches"."kind" IN ('ENTRY', 'PAYMENT', 'RECEIPT'))
);
--> statement-breakpoint
CREATE TABLE "bank_rule_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"line_count" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	CONSTRAINT "bank_rule_runs_company_id" UNIQUE("tenant_id","company_id","id")
);
--> statement-breakpoint
CREATE TABLE "bank_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"keyword" text NOT NULL,
	"direction" text NOT NULL,
	"account_id" uuid NOT NULL,
	"tax_code" text,
	"vat_exemption_reason" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_rules_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "bank_rules_direction" CHECK ("bank_rules"."direction" IN ('INCOMING', 'OUTGOING')),
	CONSTRAINT "bank_rules_tax" CHECK (num_nonnulls("bank_rules"."tax_code", "bank_rules"."vat_exemption_reason") = 1)
);
--> statement-breakpoint
CREATE TABLE "bank_statement_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"statement_id" uuid NOT NULL,
	"treasury_account_id" uuid NOT NULL,
	"transaction_date" date NOT NULL,
	"amount" numeric(19, 4) NOT NULL,
	"description" text NOT NULL,
	"reference" text,
	"counter_iban" text,
	"fingerprint" text NOT NULL,
	"occurrence" smallint NOT NULL,
	"ignored_at" timestamp with time zone,
	CONSTRAINT "bank_statement_lines_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "bank_statement_lines_once" UNIQUE("tenant_id","company_id","treasury_account_id","fingerprint","occurrence"),
	CONSTRAINT "bank_statement_lines_amount" CHECK ("bank_statement_lines"."amount" <> 0)
);
--> statement-breakpoint
CREATE TABLE "bank_statements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"treasury_account_id" uuid NOT NULL,
	"format" text NOT NULL,
	"file_name" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_statements_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "bank_statements_format" CHECK ("bank_statements"."format" IN ('TABLE', 'MT940'))
);
--> statement-breakpoint
CREATE TABLE "einvoice_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"event_ref" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "einvoice_events_once" UNIQUE("tenant_id","company_id","submission_id","event_ref"),
	CONSTRAINT "einvoice_events_status" CHECK ("einvoice_events"."status" IN ('QUEUED', 'SENT', 'ACCEPTED', 'REJECTED'))
);
--> statement-breakpoint
CREATE TABLE "einvoice_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"failure_code" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "einvoice_submissions_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "einvoice_submissions_kind" CHECK ("einvoice_submissions"."kind" IN ('EINVOICE', 'EARCHIVE')),
	CONSTRAINT "einvoice_submissions_status" CHECK ("einvoice_submissions"."status" IN ('QUEUED', 'SENT', 'ACCEPTED', 'REJECTED'))
);
--> statement-breakpoint
CREATE TABLE "inbox_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"address_key" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "inbox_addresses_address_key_unique" UNIQUE("address_key"),
	CONSTRAINT "inbox_addresses_company_id" UNIQUE("tenant_id","company_id","id")
);
--> statement-breakpoint
CREATE TABLE "inbox_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"file_name" text NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"document_file_id" uuid,
	CONSTRAINT "inbox_attachments_position" UNIQUE("tenant_id","company_id","message_id","position"),
	CONSTRAINT "inbox_attachments_status" CHECK ("inbox_attachments"."status" IN ('ACCEPTED', 'DUPLICATE', 'REJECTED')),
	CONSTRAINT "inbox_attachments_result" CHECK (("inbox_attachments"."status" = 'REJECTED') = ("inbox_attachments"."reason" IS NOT NULL) AND ("inbox_attachments"."status" = 'REJECTED') = ("inbox_attachments"."document_file_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "inbox_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"address_id" uuid NOT NULL,
	"message_ref" text NOT NULL,
	"sender" text NOT NULL,
	"subject" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inbox_messages_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "inbox_messages_once" UNIQUE("tenant_id","company_id","message_ref")
);
--> statement-breakpoint
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_line_fk" FOREIGN KEY ("tenant_id","company_id","line_id") REFERENCES "public"."bank_statement_lines"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_treasury_fk" FOREIGN KEY ("tenant_id","company_id","treasury_account_id") REFERENCES "public"."treasury_accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_entry_fk" FOREIGN KEY ("tenant_id","company_id","journal_entry_id") REFERENCES "public"."journal_entries"("tenant_id","company_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_matches" ADD CONSTRAINT "bank_matches_run_fk" FOREIGN KEY ("tenant_id","company_id","rule_run_id") REFERENCES "public"."bank_rule_runs"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_rule_runs" ADD CONSTRAINT "bank_rule_runs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_rule_runs" ADD CONSTRAINT "bank_rule_runs_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_rule_runs" ADD CONSTRAINT "bank_rule_runs_rule_fk" FOREIGN KEY ("tenant_id","company_id","rule_id") REFERENCES "public"."bank_rules"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_account_fk" FOREIGN KEY ("tenant_id","company_id","account_id") REFERENCES "public"."accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_statement_fk" FOREIGN KEY ("tenant_id","company_id","statement_id") REFERENCES "public"."bank_statements"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statement_lines" ADD CONSTRAINT "bank_statement_lines_treasury_fk" FOREIGN KEY ("tenant_id","company_id","treasury_account_id") REFERENCES "public"."treasury_accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_statements" ADD CONSTRAINT "bank_statements_treasury_fk" FOREIGN KEY ("tenant_id","company_id","treasury_account_id") REFERENCES "public"."treasury_accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_events" ADD CONSTRAINT "einvoice_events_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_events" ADD CONSTRAINT "einvoice_events_submission_fk" FOREIGN KEY ("tenant_id","company_id","submission_id") REFERENCES "public"."einvoice_submissions"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_submissions" ADD CONSTRAINT "einvoice_submissions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_submissions" ADD CONSTRAINT "einvoice_submissions_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einvoice_submissions" ADD CONSTRAINT "einvoice_submissions_document_fk" FOREIGN KEY ("tenant_id","company_id","document_id") REFERENCES "public"."financial_documents"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_addresses" ADD CONSTRAINT "inbox_addresses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_addresses" ADD CONSTRAINT "inbox_addresses_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_attachments" ADD CONSTRAINT "inbox_attachments_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_attachments" ADD CONSTRAINT "inbox_attachments_message_fk" FOREIGN KEY ("tenant_id","company_id","message_id") REFERENCES "public"."inbox_messages"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_attachments" ADD CONSTRAINT "inbox_attachments_file_fk" FOREIGN KEY ("tenant_id","company_id","document_file_id") REFERENCES "public"."document_files"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_messages" ADD CONSTRAINT "inbox_messages_address_fk" FOREIGN KEY ("tenant_id","company_id","address_id") REFERENCES "public"."inbox_addresses"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bank_matches_run" ON "bank_matches" USING btree ("tenant_id","company_id","rule_run_id");--> statement-breakpoint
CREATE INDEX "bank_rule_runs_date" ON "bank_rule_runs" USING btree ("tenant_id","company_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "bank_statement_lines_date" ON "bank_statement_lines" USING btree ("tenant_id","company_id","transaction_date" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "bank_statement_lines_statement" ON "bank_statement_lines" USING btree ("tenant_id","company_id","statement_id");--> statement-breakpoint
CREATE INDEX "bank_statements_date" ON "bank_statements" USING btree ("tenant_id","company_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "einvoice_submissions_active" ON "einvoice_submissions" USING btree ("tenant_id","company_id","document_id") WHERE "einvoice_submissions"."status" <> 'REJECTED';--> statement-breakpoint
CREATE INDEX "einvoice_submissions_date" ON "einvoice_submissions" USING btree ("tenant_id","company_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "einvoice_submissions_status" ON "einvoice_submissions" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_addresses_active" ON "inbox_addresses" USING btree ("tenant_id","company_id") WHERE "inbox_addresses"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "inbox_messages_date" ON "inbox_messages" USING btree ("tenant_id","company_id","received_at" DESC NULLS LAST);