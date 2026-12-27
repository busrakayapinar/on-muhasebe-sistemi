CREATE TABLE "financial_document_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"line_no" smallint NOT NULL,
	"description" text NOT NULL,
	"account_id" uuid NOT NULL,
	"quantity" numeric(19, 4) NOT NULL,
	"unit_price" numeric(19, 4) NOT NULL,
	"net_amount" numeric(19, 4) NOT NULL,
	"tax_rate_id" uuid,
	"vat_amount" numeric(19, 4) NOT NULL,
	"vat_exemption_reason" text,
	CONSTRAINT "financial_document_lines_no" UNIQUE("tenant_id","company_id","document_id","line_no"),
	CONSTRAINT "financial_document_lines_amounts" CHECK ("financial_document_lines"."quantity" > 0 AND "financial_document_lines"."unit_price" > 0 AND "financial_document_lines"."net_amount" > 0 AND "financial_document_lines"."vat_amount" >= 0),
	CONSTRAINT "financial_document_lines_exemption" CHECK (("financial_document_lines"."tax_rate_id" IS NULL) = ("financial_document_lines"."vat_exemption_reason" IS NOT NULL) AND ("financial_document_lines"."tax_rate_id" IS NOT NULL OR "financial_document_lines"."vat_amount" = 0))
);
--> statement-breakpoint
CREATE TABLE "financial_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"document_type" text NOT NULL,
	"document_no" text,
	"document_date" date NOT NULL,
	"due_date" date NOT NULL,
	"counterparty_id" uuid,
	"currency" text NOT NULL,
	"net_total" numeric(19, 4) NOT NULL,
	"vat_total" numeric(19, 4) NOT NULL,
	"payable_total" numeric(19, 4) NOT NULL,
	"paid_treasury_account_id" uuid,
	"journal_entry_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "financial_documents_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "financial_documents_entry" UNIQUE("tenant_id","company_id","journal_entry_id"),
	CONSTRAINT "financial_documents_direction" CHECK ("financial_documents"."direction" IN ('INCOMING', 'OUTGOING')),
	CONSTRAINT "financial_documents_type" CHECK ("financial_documents"."document_type" IN ('INVOICE', 'RECEIPT')),
	CONSTRAINT "financial_documents_invoice" CHECK ("financial_documents"."document_type" <> 'INVOICE' OR ("financial_documents"."document_no" IS NOT NULL AND "financial_documents"."counterparty_id" IS NOT NULL)),
	CONSTRAINT "financial_documents_settled" CHECK (num_nonnulls("financial_documents"."counterparty_id", "financial_documents"."paid_treasury_account_id") > 0),
	CONSTRAINT "financial_documents_dates" CHECK ("financial_documents"."due_date" >= "financial_documents"."document_date"),
	CONSTRAINT "financial_documents_totals" CHECK ("financial_documents"."net_total" > 0 AND "financial_documents"."vat_total" >= 0 AND "financial_documents"."payable_total" = "financial_documents"."net_total" + "financial_documents"."vat_total")
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"amount" numeric(19, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_pair" UNIQUE("tenant_id","company_id","document_id","journal_entry_id"),
	CONSTRAINT "payment_allocations_amount" CHECK ("payment_allocations"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "journal_entries" DROP CONSTRAINT "journal_entries_source";--> statement-breakpoint
ALTER TABLE "financial_document_lines" ADD CONSTRAINT "financial_document_lines_tax_rate_id_tax_rates_id_fk" FOREIGN KEY ("tax_rate_id") REFERENCES "public"."tax_rates"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_document_lines" ADD CONSTRAINT "financial_document_lines_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_document_lines" ADD CONSTRAINT "financial_document_lines_document_fk" FOREIGN KEY ("tenant_id","company_id","document_id") REFERENCES "public"."financial_documents"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_document_lines" ADD CONSTRAINT "financial_document_lines_account_fk" FOREIGN KEY ("tenant_id","company_id","account_id") REFERENCES "public"."accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_documents" ADD CONSTRAINT "financial_documents_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_documents" ADD CONSTRAINT "financial_documents_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_documents" ADD CONSTRAINT "financial_documents_counterparty_fk" FOREIGN KEY ("tenant_id","company_id","counterparty_id") REFERENCES "public"."counterparties"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_documents" ADD CONSTRAINT "financial_documents_treasury_fk" FOREIGN KEY ("tenant_id","company_id","paid_treasury_account_id") REFERENCES "public"."treasury_accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_documents" ADD CONSTRAINT "financial_documents_entry_fk" FOREIGN KEY ("tenant_id","company_id","journal_entry_id") REFERENCES "public"."journal_entries"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_document_fk" FOREIGN KEY ("tenant_id","company_id","document_id") REFERENCES "public"."financial_documents"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_entry_fk" FOREIGN KEY ("tenant_id","company_id","journal_entry_id") REFERENCES "public"."journal_entries"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "financial_documents_date" ON "financial_documents" USING btree ("tenant_id","company_id","document_date" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "financial_documents_due" ON "financial_documents" USING btree ("tenant_id","company_id","due_date");--> statement-breakpoint
CREATE INDEX "financial_documents_counterparty" ON "financial_documents" USING btree ("tenant_id","company_id","counterparty_id",upper("document_no"));--> statement-breakpoint
CREATE INDEX "payment_allocations_entry" ON "payment_allocations" USING btree ("tenant_id","company_id","journal_entry_id");--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_source" CHECK ("journal_entries"."source_type" IN ('MANUAL', 'REVERSAL', 'TRANSFER', 'CHEQUE', 'DOCUMENT', 'PAYMENT'));