CREATE TABLE "cheque_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"cheque_id" uuid NOT NULL,
	"seq" smallint NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"endorsed_to_counterparty_id" uuid,
	"journal_entry_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cheque_movements_seq" UNIQUE("tenant_id","company_id","cheque_id","seq"),
	CONSTRAINT "cheque_movements_entry" UNIQUE("tenant_id","company_id","journal_entry_id")
);
--> statement-breakpoint
CREATE TABLE "cheques_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"type" text NOT NULL,
	"direction" text NOT NULL,
	"serial_no" text NOT NULL,
	"bank_name" text,
	"counterparty_id" uuid NOT NULL,
	"endorsed_to_counterparty_id" uuid,
	"issue_date" date NOT NULL,
	"due_date" date NOT NULL,
	"amount" numeric(19, 4) NOT NULL,
	"currency" text NOT NULL,
	"status" text DEFAULT 'PORTFOLIO' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cheques_notes_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "cheques_notes_type" CHECK ("cheques_notes"."type" IN ('CHEQUE', 'PROMISSORY_NOTE')),
	CONSTRAINT "cheques_notes_direction" CHECK ("cheques_notes"."direction" IN ('INCOMING', 'OUTGOING')),
	CONSTRAINT "cheques_notes_status" CHECK ("cheques_notes"."status" IN ('PORTFOLIO', 'ENDORSED', 'COLLECTED', 'PAID', 'RETURNED', 'BOUNCED')),
	CONSTRAINT "cheques_notes_amount" CHECK ("cheques_notes"."amount" > 0),
	CONSTRAINT "cheques_notes_dates" CHECK ("cheques_notes"."due_date" >= "cheques_notes"."issue_date")
);
--> statement-breakpoint
CREATE TABLE "entry_counters" (
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"fiscal_year" smallint NOT NULL,
	"last_no" integer NOT NULL,
	CONSTRAINT "entry_counters_pk" PRIMARY KEY("tenant_id","company_id","fiscal_year")
);
--> statement-breakpoint
CREATE TABLE "fiscal_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"year" smallint NOT NULL,
	"month" smallint NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"closed_by" uuid,
	"closed_at" timestamp with time zone,
	CONSTRAINT "fiscal_periods_month" UNIQUE("tenant_id","company_id","year","month"),
	CONSTRAINT "fiscal_periods_month_range" CHECK ("fiscal_periods"."month" BETWEEN 1 AND 12),
	CONSTRAINT "fiscal_periods_status" CHECK ("fiscal_periods"."status" IN ('OPEN', 'SOFT_CLOSED', 'LOCKED')),
	CONSTRAINT "fiscal_periods_closed" CHECK (("fiscal_periods"."status" = 'OPEN') = ("fiscal_periods"."closed_at" IS NULL) AND ("fiscal_periods"."closed_at" IS NULL) = ("fiscal_periods"."closed_by" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"fiscal_year" smallint,
	"entry_no" integer,
	"document_date" date,
	"transaction_date" date NOT NULL,
	"due_date" date,
	"posted_at" timestamp with time zone,
	"description" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"reversal_of_id" uuid,
	"source_type" text NOT NULL,
	"source_id" uuid,
	"override_reason" text,
	"idempotency_key" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entries_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "journal_entries_no" UNIQUE("tenant_id","company_id","fiscal_year","entry_no"),
	CONSTRAINT "journal_entries_idempotency" UNIQUE("tenant_id","company_id","idempotency_key"),
	CONSTRAINT "journal_entries_status" CHECK ("journal_entries"."status" IN ('DRAFT', 'POSTED')),
	CONSTRAINT "journal_entries_source" CHECK ("journal_entries"."source_type" IN ('MANUAL', 'REVERSAL', 'TRANSFER', 'CHEQUE')),
	CONSTRAINT "journal_entries_reversal_source" CHECK (("journal_entries"."source_type" = 'REVERSAL') = ("journal_entries"."reversal_of_id" IS NOT NULL)),
	CONSTRAINT "journal_entries_posted" CHECK (num_nonnulls("journal_entries"."posted_at", "journal_entries"."fiscal_year", "journal_entries"."entry_no") = CASE "journal_entries"."status" WHEN 'POSTED' THEN 3 ELSE 0 END)
);
--> statement-breakpoint
CREATE TABLE "journal_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"line_no" smallint NOT NULL,
	"description" text,
	"account_id" uuid NOT NULL,
	"counterparty_id" uuid,
	"debit" numeric(19, 4) NOT NULL,
	"credit" numeric(19, 4) NOT NULL,
	"currency" text NOT NULL,
	"exchange_rate" numeric(19, 8) NOT NULL,
	"rate_date" date NOT NULL,
	"rate_source" text NOT NULL,
	"base_debit" numeric(19, 4) NOT NULL,
	"base_credit" numeric(19, 4) NOT NULL,
	CONSTRAINT "journal_lines_no" UNIQUE("tenant_id","company_id","journal_entry_id","line_no"),
	CONSTRAINT "journal_lines_side" CHECK (("journal_lines"."debit" > 0 AND "journal_lines"."base_debit" > 0 AND "journal_lines"."credit" = 0 AND "journal_lines"."base_credit" = 0)
        OR ("journal_lines"."credit" > 0 AND "journal_lines"."base_credit" > 0 AND "journal_lines"."debit" = 0 AND "journal_lines"."base_debit" = 0)),
	CONSTRAINT "journal_lines_rate" CHECK ("journal_lines"."exchange_rate" > 0),
	CONSTRAINT "journal_lines_rate_source" CHECK ("journal_lines"."rate_source" IN ('TCMB', 'MANUAL', 'BASE')),
	CONSTRAINT "journal_lines_base" CHECK ("journal_lines"."rate_source" <> 'BASE' OR ("journal_lines"."exchange_rate" = 1 AND "journal_lines"."debit" = "journal_lines"."base_debit" AND "journal_lines"."credit" = "journal_lines"."base_credit"))
);
--> statement-breakpoint
CREATE TABLE "treasury_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"type" text NOT NULL,
	"account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"bank_name" text,
	"iban" text,
	"currency" text NOT NULL,
	"current_balance" numeric(19, 4) DEFAULT '0' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "treasury_accounts_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "treasury_accounts_account" UNIQUE("tenant_id","company_id","account_id"),
	CONSTRAINT "treasury_accounts_type" CHECK ("treasury_accounts"."type" IN ('CASH', 'BANK', 'POS'))
);
--> statement-breakpoint
ALTER TABLE "cheque_movements" ADD CONSTRAINT "cheque_movements_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheque_movements" ADD CONSTRAINT "cheque_movements_cheque_fk" FOREIGN KEY ("tenant_id","company_id","cheque_id") REFERENCES "public"."cheques_notes"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheque_movements" ADD CONSTRAINT "cheque_movements_entry_fk" FOREIGN KEY ("tenant_id","company_id","journal_entry_id") REFERENCES "public"."journal_entries"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheque_movements" ADD CONSTRAINT "cheque_movements_endorsed_fk" FOREIGN KEY ("tenant_id","company_id","endorsed_to_counterparty_id") REFERENCES "public"."counterparties"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques_notes" ADD CONSTRAINT "cheques_notes_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques_notes" ADD CONSTRAINT "cheques_notes_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques_notes" ADD CONSTRAINT "cheques_notes_counterparty_fk" FOREIGN KEY ("tenant_id","company_id","counterparty_id") REFERENCES "public"."counterparties"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cheques_notes" ADD CONSTRAINT "cheques_notes_endorsed_fk" FOREIGN KEY ("tenant_id","company_id","endorsed_to_counterparty_id") REFERENCES "public"."counterparties"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_counters" ADD CONSTRAINT "entry_counters_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiscal_periods" ADD CONSTRAINT "fiscal_periods_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reversal_fk" FOREIGN KEY ("tenant_id","company_id","reversal_of_id") REFERENCES "public"."journal_entries"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_fk" FOREIGN KEY ("tenant_id","company_id","journal_entry_id") REFERENCES "public"."journal_entries"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_fk" FOREIGN KEY ("tenant_id","company_id","account_id") REFERENCES "public"."accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_counterparty_fk" FOREIGN KEY ("tenant_id","company_id","counterparty_id") REFERENCES "public"."counterparties"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury_accounts" ADD CONSTRAINT "treasury_accounts_currency_currencies_code_fk" FOREIGN KEY ("currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury_accounts" ADD CONSTRAINT "treasury_accounts_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treasury_accounts" ADD CONSTRAINT "treasury_accounts_account_fk" FOREIGN KEY ("tenant_id","company_id","account_id") REFERENCES "public"."accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cheques_notes_due" ON "cheques_notes" USING btree ("tenant_id","company_id","due_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "cheques_notes_status" ON "cheques_notes" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "fiscal_periods_status" ON "fiscal_periods" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "journal_entries_reversal" ON "journal_entries" USING btree ("tenant_id","company_id","reversal_of_id") WHERE "journal_entries"."reversal_of_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "journal_entries_date" ON "journal_entries" USING btree ("tenant_id","company_id","transaction_date" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "journal_entries_status" ON "journal_entries" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "journal_lines_account" ON "journal_lines" USING btree ("tenant_id","company_id","account_id");--> statement-breakpoint
CREATE INDEX "journal_lines_counterparty" ON "journal_lines" USING btree ("tenant_id","company_id","counterparty_id");