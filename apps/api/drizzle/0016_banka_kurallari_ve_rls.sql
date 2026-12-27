-- Banka mutabakatı, gelen e-posta ve e-Fatura sınırı: kurallar, RLS ve yetkiler (ADR-013).
-- Fişi ters çevrilen eşleşme geçersizdir; hareket kendiliğinden yeniden açılır.
CREATE VIEW bank_line_states WITH (security_invoker = true) AS
SELECT l.id AS line_id, l.tenant_id, l.company_id,
  CASE WHEN m.id IS NOT NULL THEN 'MATCHED' WHEN l.ignored_at IS NOT NULL THEN 'IGNORED' ELSE 'OPEN' END AS status,
  m.id AS match_id
FROM bank_statement_lines l
LEFT JOIN bank_matches m
  ON m.tenant_id = l.tenant_id AND m.company_id = l.company_id AND m.line_id = l.id
    AND NOT EXISTS (SELECT 1 FROM journal_entries r
                    WHERE r.tenant_id = m.tenant_id AND r.company_id = m.company_id
                      AND r.reversal_of_id = m.journal_entry_id AND r.status = 'POSTED');
--> statement-breakpoint
-- Fişin bir kasa/banka hesabına yazdığı net tutar, hesabın para biriminde (artı: giren).
CREATE FUNCTION treasury_entry_amount(entry uuid, treasury uuid) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(l.debit - l.credit), 0)
  FROM treasury_accounts t
  JOIN journal_lines l ON l.tenant_id = t.tenant_id AND l.company_id = t.company_id
    AND l.account_id = t.account_id
  WHERE t.id = treasury AND l.journal_entry_id = entry
$$;
--> statement-breakpoint
-- Hareket yalnızca bankaya tam o tutarı yazan, geçerli bir fişe bağlanabilir. Elle girilen taslak
-- sonradan değiştirilebildiği için onaylanmadan bağlanamaz.
CREATE FUNCTION bank_matches_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  line bank_statement_lines;
  entry journal_entries;
BEGIN
  SELECT * INTO STRICT line FROM bank_statement_lines
    WHERE tenant_id = NEW.tenant_id AND company_id = NEW.company_id AND id = NEW.line_id FOR UPDATE;
  SELECT * INTO STRICT entry FROM journal_entries
    WHERE tenant_id = NEW.tenant_id AND company_id = NEW.company_id AND id = NEW.journal_entry_id
    FOR NO KEY UPDATE;
  IF line.ignored_at IS NOT NULL OR line.treasury_account_id <> NEW.treasury_account_id
    OR entry.reversal_of_id IS NOT NULL
    OR (entry.status <> 'POSTED' AND entry.source_type = 'MANUAL')
    OR EXISTS (SELECT 1 FROM journal_entries r WHERE r.tenant_id = NEW.tenant_id
                 AND r.company_id = NEW.company_id AND r.reversal_of_id = entry.id AND r.status = 'POSTED')
    OR treasury_entry_amount(entry.id, line.treasury_account_id) <> line.amount THEN
    PERFORM journal_reject('bank_match_invalid', 'Fiş bu banka hareketiyle uyuşmuyor');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER bank_matches_guard BEFORE INSERT ON bank_matches
  FOR EACH ROW EXECUTE FUNCTION bank_matches_guard();
--> statement-breakpoint
CREATE FUNCTION bank_rule_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.undone_at IS NOT NULL THEN
    PERFORM journal_reject('bank_rule_run_undone', 'Geri alınan uygulama değiştirilemez');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER bank_rule_runs_guard BEFORE UPDATE ON bank_rule_runs
  FOR EACH ROW EXECUTE FUNCTION bank_rule_runs_guard();
--> statement-breakpoint
CREATE FUNCTION inbox_addresses_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL THEN
    PERFORM journal_reject('inbox_address_revoked', 'Kapatılan adres yeniden açılamaz');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER inbox_addresses_guard BEFORE UPDATE ON inbox_addresses
  FOR EACH ROW EXECUTE FUNCTION inbox_addresses_guard();
--> statement-breakpoint
-- Geç gelen bildirim sonucu geri alamaz.
CREATE FUNCTION einvoice_submissions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('ACCEPTED', 'REJECTED') OR (OLD.status = 'SENT' AND NEW.status = 'QUEUED') THEN
    PERFORM journal_reject('einvoice_submission_closed', 'Sonuçlanan gönderim değiştirilemez');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER einvoice_submissions_guard BEFORE UPDATE ON einvoice_submissions
  FOR EACH ROW EXECUTE FUNCTION einvoice_submissions_guard();
--> statement-breakpoint
-- Bildirimler şirketi bilmez; imzası doğrulanan adresin veya gönderimin tek satırı açılır.
CREATE FUNCTION app_lookup_inbox_key() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.lookup_inbox_key', true), '') $$;
--> statement-breakpoint
CREATE FUNCTION app_lookup_einvoice_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.lookup_einvoice_id', true), '')::uuid $$;
--> statement-breakpoint
ALTER TABLE bank_statements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bank_statements FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bank_statements_isolation ON bank_statements FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE bank_statement_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bank_statement_lines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bank_statement_lines_isolation ON bank_statement_lines FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE bank_rules ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bank_rules FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bank_rules_isolation ON bank_rules FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE bank_rule_runs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bank_rule_runs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bank_rule_runs_isolation ON bank_rule_runs FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE bank_matches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE bank_matches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY bank_matches_isolation ON bank_matches FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE inbox_addresses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inbox_addresses FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY inbox_addresses_isolation ON inbox_addresses FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE inbox_messages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inbox_messages FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY inbox_messages_isolation ON inbox_messages FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE inbox_attachments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inbox_attachments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY inbox_attachments_isolation ON inbox_attachments FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE einvoice_submissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE einvoice_submissions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY einvoice_submissions_isolation ON einvoice_submissions FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE einvoice_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE einvoice_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY einvoice_events_isolation ON einvoice_events FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
CREATE POLICY inbox_addresses_lookup ON inbox_addresses FOR SELECT
  USING (address_key = app_lookup_inbox_key() AND revoked_at IS NULL);
--> statement-breakpoint
CREATE POLICY einvoice_submissions_lookup ON einvoice_submissions FOR SELECT
  USING (id = app_lookup_einvoice_id());
--> statement-breakpoint
GRANT SELECT ON bank_line_states TO app_user;
--> statement-breakpoint
-- Ekstre ancak hiçbir hareketi deftere bağlanmamışsa silinebilir (yabancı anahtar korur).
GRANT SELECT, INSERT, DELETE ON bank_statements, bank_statement_lines, bank_matches TO app_user;
--> statement-breakpoint
GRANT UPDATE (ignored_at) ON bank_statement_lines TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name, keyword, direction, account_id, tax_code, vat_exemption_reason, is_active, version)
  ON bank_rules TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (undone_at) ON bank_rule_runs TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (revoked_at) ON inbox_addresses TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON inbox_messages, inbox_attachments, einvoice_events TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, failure_code) ON einvoice_submissions TO app_user;
