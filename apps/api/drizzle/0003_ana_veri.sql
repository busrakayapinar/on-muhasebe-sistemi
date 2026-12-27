CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"parent_id" uuid,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "accounts_company_code" UNIQUE("tenant_id","company_id","code"),
	CONSTRAINT "accounts_type" CHECK ("accounts"."type" IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
	CONSTRAINT "accounts_code" CHECK ("accounts"."code" ~ '^[0-9]+([.][0-9]+)*$'),
	CONSTRAINT "accounts_parent" CHECK ("accounts"."parent_id" <> "accounts"."id")
);
--> statement-breakpoint
CREATE TABLE "counterparties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"tax_number" text,
	"email" text,
	"phone" text,
	"iban" text,
	"payment_term_days" smallint DEFAULT 0 NOT NULL,
	"risk_limit" numeric(19, 4),
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "counterparties_company_id" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "counterparties_company_tax_number" UNIQUE("tenant_id","company_id","tax_number"),
	CONSTRAINT "counterparties_type" CHECK ("counterparties"."type" IN ('CUSTOMER', 'VENDOR', 'BOTH')),
	CONSTRAINT "counterparties_term" CHECK ("counterparties"."payment_term_days" BETWEEN 0 AND 365),
	CONSTRAINT "counterparties_risk_limit" CHECK ("counterparties"."risk_limit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "currencies" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"minor_unit" smallint NOT NULL,
	CONSTRAINT "currencies_code" CHECK ("currencies"."code" ~ '^[A-Z]{3}$'),
	CONSTRAINT "currencies_minor_unit" CHECK ("currencies"."minor_unit" BETWEEN 0 AND 4)
);
--> statement-breakpoint
CREATE TABLE "exchange_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"base_currency" text NOT NULL,
	"quote_currency" text NOT NULL,
	"rate" numeric(19, 8) NOT NULL,
	"rate_date" date NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exchange_rates_day" UNIQUE("tenant_id","company_id","base_currency","quote_currency","rate_date"),
	CONSTRAINT "exchange_rates_rate" CHECK ("exchange_rates"."rate" > 0),
	CONSTRAINT "exchange_rates_pair" CHECK ("exchange_rates"."base_currency" <> "exchange_rates"."quote_currency"),
	CONSTRAINT "exchange_rates_source" CHECK ("exchange_rates"."source" IN ('TCMB', 'MANUAL'))
);
--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"company_id" uuid,
	"country_code" text DEFAULT 'TR' NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"rate" numeric(7, 4) NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_scope_check" CHECK (("tax_rates"."tenant_id" IS NULL) = ("tax_rates"."company_id" IS NULL)),
	CONSTRAINT "tax_rates_rate" CHECK ("tax_rates"."rate" BETWEEN 0 AND 100),
	CONSTRAINT "tax_rates_dates" CHECK ("tax_rates"."valid_to" >= "tax_rates"."valid_from")
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_parent_fk" FOREIGN KEY ("tenant_id","company_id","parent_id") REFERENCES "public"."accounts"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counterparties" ADD CONSTRAINT "counterparties_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_base_currency_currencies_code_fk" FOREIGN KEY ("base_currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_quote_currency_currencies_code_fk" FOREIGN KEY ("quote_currency") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."companies"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "counterparties_company_name" ON "counterparties" USING btree ("tenant_id","company_id","name");--> statement-breakpoint
CREATE INDEX "exchange_rates_scope" ON "exchange_rates" USING btree ("tenant_id","company_id","rate_date" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tax_rates_scope" ON "tax_rates" USING btree ("tenant_id","company_id","valid_from" DESC NULLS LAST);