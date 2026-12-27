-- Yevmiye değişmezliği, denge, dönem kilidi, satır düzeyi güvenlik ve yetkiler (ADR-003, ADR-007).
-- Hatalar `CONSTRAINT` adı taşır; API bunları kullanıcı mesajına çevirir.
CREATE FUNCTION journal_reject(rule text, message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%', message USING ERRCODE = 'check_violation', CONSTRAINT = rule;
END $$;
--> statement-breakpoint
-- Tolerans yoktur. Bütün satırlar aynı para birimindeyse o birimde de eşitlik aranır.
CREATE FUNCTION journal_assert_balanced(entry uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  total record;
BEGIN
  SELECT count(*) AS lines, count(DISTINCT currency) AS currencies,
         sum(debit) - sum(credit) AS difference, sum(base_debit) - sum(base_credit) AS base_difference
    INTO total FROM journal_lines WHERE journal_entry_id = entry;
  IF total.lines < 2 OR total.base_difference <> 0
     OR (total.currencies = 1 AND total.difference <> 0) THEN
    PERFORM journal_reject('journal_entry_unbalanced', 'Fişin borç ve alacak toplamları eşit değil');
  END IF;
END $$;
--> statement-breakpoint
CREATE FUNCTION journal_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  company record;
  period_status text;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    PERFORM journal_reject('journal_entry_immutable', 'Yevmiye toplu silinemez');
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'DRAFT' THEN
      PERFORM journal_reject('journal_entry_draft_first', 'Fiş önce taslak olarak eklenir');
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'POSTED' THEN
    PERFORM journal_reject('journal_entry_immutable', 'Onaylı fiş değiştirilemez veya silinemez');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  IF NEW.status <> 'POSTED' THEN
    RETURN NEW;
  END IF;

  -- Onay. Eşzamanlı satır ekleme, satır tetikleyicisinin aldığı fiş kilidinde bekler.
  PERFORM journal_assert_balanced(NEW.id);

  SELECT base_currency, fiscal_year_start INTO STRICT company
    FROM companies WHERE tenant_id = NEW.tenant_id AND id = NEW.company_id;
  IF EXISTS (SELECT 1 FROM journal_lines WHERE journal_entry_id = NEW.id
             AND (currency = company.base_currency) <> (rate_source = 'BASE')) THEN
    PERFORM journal_reject('journal_line_rate', 'Satır kuru şirketin ana para birimiyle uyuşmuyor');
  END IF;
  IF EXISTS (SELECT 1 FROM journal_lines l JOIN treasury_accounts t
               ON t.tenant_id = l.tenant_id AND t.company_id = l.company_id AND t.account_id = l.account_id
             WHERE l.journal_entry_id = NEW.id AND l.currency <> t.currency) THEN
    PERFORM journal_reject('journal_treasury_currency', 'Kasa veya banka satırı hesabın para biriminde olmalı');
  END IF;
  IF NEW.reversal_of_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM journal_entries o
    WHERE o.id = NEW.reversal_of_id AND o.status = 'POSTED' AND o.reversal_of_id IS NULL) THEN
    PERFORM journal_reject('journal_reversal_target', 'Yalnızca onaylı ve ters kayıt olmayan fiş ters çevrilir');
  END IF;

  -- Dönem satırı paylaşımlı kilitlenir; kapatma özel kilit ister, arada kayıt sızamaz.
  INSERT INTO fiscal_periods (tenant_id, company_id, year, month)
    VALUES (NEW.tenant_id, NEW.company_id,
            extract(year FROM NEW.transaction_date), extract(month FROM NEW.transaction_date))
    ON CONFLICT DO NOTHING;
  SELECT status INTO STRICT period_status FROM fiscal_periods
    WHERE tenant_id = NEW.tenant_id AND company_id = NEW.company_id
      AND year = extract(year FROM NEW.transaction_date)
      AND month = extract(month FROM NEW.transaction_date)
    FOR SHARE;
  IF period_status = 'LOCKED' OR (period_status = 'SOFT_CLOSED' AND NEW.override_reason IS NULL) THEN
    PERFORM journal_reject('journal_period_closed', 'Dönem kayda kapalı');
  END IF;

  NEW.posted_at := now();
  NEW.fiscal_year := extract(year FROM NEW.transaction_date)
    - CASE WHEN extract(month FROM NEW.transaction_date) < company.fiscal_year_start THEN 1 ELSE 0 END;
  INSERT INTO entry_counters AS c (tenant_id, company_id, fiscal_year, last_no)
    VALUES (NEW.tenant_id, NEW.company_id, NEW.fiscal_year, 1)
    ON CONFLICT (tenant_id, company_id, fiscal_year) DO UPDATE SET last_no = c.last_no + 1
    RETURNING last_no INTO NEW.entry_no;

  -- Kasa/banka özeti fişle aynı transaction'da değişir. Sabit sıra kilitlenmeyi önler.
  PERFORM 1 FROM treasury_accounts t
    WHERE t.tenant_id = NEW.tenant_id AND t.company_id = NEW.company_id
      AND t.account_id IN (SELECT account_id FROM journal_lines WHERE journal_entry_id = NEW.id)
    ORDER BY t.id FOR UPDATE;
  UPDATE treasury_accounts t SET current_balance = t.current_balance + l.change
    FROM (SELECT account_id, sum(debit) - sum(credit) AS change
          FROM journal_lines WHERE journal_entry_id = NEW.id GROUP BY account_id) l
    WHERE t.tenant_id = NEW.tenant_id AND t.company_id = NEW.company_id AND t.account_id = l.account_id;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_entries_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entries_guard();
--> statement-breakpoint
CREATE TRIGGER journal_entries_no_truncate BEFORE TRUNCATE ON journal_entries
  FOR EACH STATEMENT EXECUTE FUNCTION journal_entries_guard();
--> statement-breakpoint
CREATE TRIGGER journal_lines_no_truncate BEFORE TRUNCATE ON journal_lines
  FOR EACH STATEMENT EXECUTE FUNCTION journal_entries_guard();
--> statement-breakpoint
-- Satır yalnızca taslak fişte eklenir, değişir veya silinir.
CREATE FUNCTION journal_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  posted boolean;
BEGIN
  -- Durumdan bağımsız kilitlenir: aynı anda onaylanan fişin sonucu beklenir ve öyle bakılır.
  SELECT bool_or(e.status = 'POSTED') INTO posted FROM (
    SELECT status FROM journal_entries
    WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.journal_entry_id END,
                 CASE WHEN TG_OP <> 'DELETE' THEN NEW.journal_entry_id END)
    FOR SHARE) e;
  IF posted THEN
    PERFORM journal_reject('journal_entry_immutable', 'Onaylı fişin satırları değiştirilemez');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION journal_lines_guard();
--> statement-breakpoint
-- Dengesiz fiş taslak olarak da kaydedilemez: satırlar tamamlanınca, commit anında bakılır.
CREATE FUNCTION journal_lines_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_entry_id ELSE NEW.journal_entry_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM journal_entries WHERE id = entry) THEN
    PERFORM journal_assert_balanced(entry);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_lines_balance AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_lines_balance();
--> statement-breakpoint
-- Kasa bakiyesi ve fiş sayacı yalnızca fiş onayının içinden değişir, doğrudan yazılamaz.
CREATE FUNCTION journal_posting_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    PERFORM journal_reject('journal_posting_only', 'Bu değer yalnızca fiş onayıyla değişir');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER treasury_balance_update BEFORE UPDATE OF current_balance ON treasury_accounts
  FOR EACH ROW EXECUTE FUNCTION journal_posting_only();
--> statement-breakpoint
CREATE TRIGGER treasury_balance_insert BEFORE INSERT ON treasury_accounts
  FOR EACH ROW WHEN (NEW.current_balance <> 0) EXECUTE FUNCTION journal_posting_only();
--> statement-breakpoint
CREATE TRIGGER entry_counters_guard BEFORE INSERT OR UPDATE ON entry_counters
  FOR EACH ROW EXECUTE FUNCTION journal_posting_only();
--> statement-breakpoint
CREATE FUNCTION fiscal_periods_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'LOCKED' THEN
    PERFORM journal_reject('fiscal_period_locked', 'Kilitli dönem değiştirilemez');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER fiscal_periods_guard BEFORE UPDATE ON fiscal_periods
  FOR EACH ROW EXECUTE FUNCTION fiscal_periods_guard();
--> statement-breakpoint
-- Onaylı fişin çek hareketi de kalıcıdır.
CREATE FUNCTION cheque_movements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM journal_entries WHERE id = OLD.journal_entry_id AND status = 'POSTED') THEN
    PERFORM journal_reject('journal_entry_immutable', 'Onaylı fişin çek hareketi silinemez');
  END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER cheque_movements_guard BEFORE DELETE ON cheque_movements
  FOR EACH ROW EXECUTE FUNCTION cheque_movements_guard();
--> statement-breakpoint
-- Şirket bağlamı kurulmamışsa hiçbir satır görünmez.
ALTER TABLE fiscal_periods ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE fiscal_periods FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY fiscal_periods_isolation ON fiscal_periods FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE entry_counters ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE entry_counters FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY entry_counters_isolation ON entry_counters FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY journal_entries_isolation ON journal_entries FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE journal_lines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY journal_lines_isolation ON journal_lines FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE treasury_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE treasury_accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY treasury_accounts_isolation ON treasury_accounts FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE cheques_notes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE cheques_notes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY cheques_notes_isolation ON cheques_notes FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE cheque_movements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE cheque_movements FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY cheque_movements_isolation ON cheque_movements FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, closed_by, closed_at) ON fiscal_periods TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (last_no) ON entry_counters TO app_user;
--> statement-breakpoint
-- Numara, mali yıl ve onay zamanı listede yok: onları yalnızca tetikleyici yazar.
GRANT SELECT, INSERT, DELETE,
  UPDATE (document_date, transaction_date, due_date, description, status, override_reason, version)
  ON journal_entries TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON journal_lines TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name, bank_name, iban, is_active, version, current_balance)
  ON treasury_accounts TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE, UPDATE (status, endorsed_to_counterparty_id, version)
  ON cheques_notes TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON cheque_movements TO app_user;
--> statement-breakpoint
-- Kasa/banka adı değişince bağlı hesabın adı da değişir.
GRANT UPDATE (name, is_active, version) ON accounts TO app_user;
