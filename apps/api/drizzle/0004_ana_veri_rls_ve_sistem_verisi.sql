-- Ana verinin satır düzeyi güvenliği, app_user yetkileri ve sistem verisi (ADR-002, ADR-006).
INSERT INTO currencies (code, name, minor_unit) VALUES
  ('TRY', 'Türk lirası', 2),
  ('USD', 'ABD doları', 2),
  ('EUR', 'Euro', 2),
  ('GBP', 'İngiliz sterlini', 2);
--> statement-breakpoint
-- Genel KDV oranları: 2007/13033 sayılı BKK (30.12.2007) ve 7346 sayılı CK (10.07.2023).
-- [UZMAN ONAYI] üretimden önce Resmî Gazete metniyle doğrulanmalı.
INSERT INTO tax_rates (code, name, rate, valid_from, valid_to) VALUES
  ('KDV_GENEL', 'KDV genel oran', 18, '2007-12-30', '2023-07-09'),
  ('KDV_GENEL', 'KDV genel oran', 20, '2023-07-10', NULL),
  ('KDV_INDIRIMLI_2', 'KDV indirimli oran (II sayılı liste)', 8, '2007-12-30', '2023-07-09'),
  ('KDV_INDIRIMLI_2', 'KDV indirimli oran (II sayılı liste)', 10, '2023-07-10', NULL),
  ('KDV_INDIRIMLI_1', 'KDV indirimli oran (I sayılı liste)', 1, '2007-12-30', NULL);
--> statement-breakpoint
-- Aynı kapsam ve kodda iki oran aynı güne denk gelemez (iki uç da dahil).
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE tax_rates ADD CONSTRAINT tax_rates_no_overlap EXCLUDE USING gist (
  (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
  country_code WITH =,
  code WITH =,
  daterange(valid_from, valid_to, '[]') WITH &&
);
--> statement-breakpoint
-- Oran satırı yalnızca bir kez kapatılabilir; kapanmış dönemin tarihi bir daha değişmez.
CREATE FUNCTION tax_rates_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.valid_to IS NOT NULL OR NEW.valid_to IS NULL THEN
    RAISE EXCEPTION 'Geçmiş vergi oranı değiştirilemez';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tax_rates_no_rewrite BEFORE UPDATE ON tax_rates
  FOR EACH ROW EXECUTE FUNCTION tax_rates_history();
--> statement-breakpoint
-- Aramada büyük/küçük harf ve Türkçe harf farkını kaldırır: "ISIK" yazan "Işık"ı bulur.
CREATE FUNCTION search_fold(value text) RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT lower(translate(value, 'İIıŞşĞğÜüÖöÇçÂâÎîÛû', 'iiissgguuooccaaiiuu')) $$;
--> statement-breakpoint
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE counterparties ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE counterparties FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tax_rates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tax_rates FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE exchange_rates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE exchange_rates FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Şirket bağlamı kurulmamışsa hiçbir satır görünmez; tenant geneli okuma yoktur.
CREATE POLICY accounts_isolation ON accounts FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY counterparties_isolation ON counterparties FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY exchange_rates_isolation ON exchange_rates FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
-- Sistem oranlarını herkes okur, uygulama rolü değiştiremez.
CREATE POLICY tax_rates_select ON tax_rates FOR SELECT
  USING (tenant_id IS NULL OR (tenant_id = app_tenant_id() AND company_id = app_company_id()));
--> statement-breakpoint
CREATE POLICY tax_rates_insert ON tax_rates FOR INSERT
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY tax_rates_update ON tax_rates FOR UPDATE
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
GRANT SELECT ON currencies TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON accounts TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE,
  UPDATE (type, name, tax_number, email, phone, iban, payment_term_days, risk_limit, tags, is_active, version)
  ON counterparties TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (valid_to) ON tax_rates TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (rate, source) ON exchange_rates TO app_user;
