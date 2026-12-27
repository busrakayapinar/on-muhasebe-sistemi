-- Abonelik, kota, ödeme, destek erişimi ve veri paketi: kurallar, RLS ve yetkiler (ADR-012).
INSERT INTO plans (code, company_limit, user_limit, monthly_ocr_limit, storage_limit_bytes) VALUES
  ('STARTER', 1, 2, 50, 1073741824),
  ('PRO', 5, 10, 500, 10737418240),
  ('ACCOUNTANT_OFFICE', 50, 30, 3000, 107374182400);
--> statement-breakpoint
-- Mevcut hesaplar da 30 günlük Pro denemesiyle başlar. RLS tablo sahibine de uygulandığından
-- yalnızca bu transaction içinde gevşetilip geri açılır.
ALTER TABLE tenants NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE document_files NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO subscriptions (tenant_id, plan_code, status, period_end)
SELECT id, 'PRO', 'TRIAL', now() + interval '30 days' FROM tenants;
--> statement-breakpoint
-- Eski belgeler depolamaya sayılır; bu ayın OCR hakkından düşülmez.
INSERT INTO usage_counters (tenant_id, month, storage_bytes)
SELECT tenant_id, date_trunc('month', created_at AT TIME ZONE 'Europe/Istanbul')::date, sum(size_bytes)
FROM document_files WHERE scan_status = 'VERIFIED' GROUP BY 1, 2;
--> statement-breakpoint
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE document_files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Platform bağlamı iki koşulu birlikte ister: sunucu bağlamı açmış ve kullanıcı gerçekten yönetici.
CREATE FUNCTION app_platform_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.platform_scope', true), '') = 'on'
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = app_user_id() AND u.is_platform_admin)
$$;
--> statement-breakpoint
-- Webhook tenant'ı bilmez; yalnızca imzalı bildirimdeki aboneliğin tek satırı açılır.
CREATE FUNCTION app_lookup_billing_ref() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.lookup_billing_ref', true), '') $$;
--> statement-breakpoint
CREATE FUNCTION tenants_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND NOT app_platform_admin() THEN
    PERFORM journal_reject('tenant_status_platform', 'Hesap durumunu yalnızca platform yöneticisi değiştirir');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER tenants_status_guard BEFORE UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION tenants_status_guard();
--> statement-breakpoint
-- Onayı yalnızca o hesabın etkin sahibi, erişim isteğini yalnızca platform yöneticisi yazabilir.
CREATE FUNCTION break_glass_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF num_nonnulls(NEW.admin_user_id, NEW.approved_by, NEW.ended_at) > 0 THEN
      PERFORM journal_reject('break_glass_open_first', 'Destek talebi onaysız açılır');
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.ended_at IS NOT NULL THEN
    PERFORM journal_reject('break_glass_ended', 'Sonlanan destek erişimi değiştirilemez');
  END IF;
  IF NEW.admin_user_id IS DISTINCT FROM OLD.admin_user_id OR NEW.admin_reason IS DISTINCT FROM OLD.admin_reason THEN
    IF OLD.approved_by IS NOT NULL OR NOT app_platform_admin() OR NEW.admin_user_id IS DISTINCT FROM app_user_id() THEN
      PERFORM journal_reject('break_glass_admin', 'Erişimi yalnızca platform yöneticisi kendi adına ister');
    END IF;
  END IF;
  IF (NEW.approved_by, NEW.approved_at, NEW.expires_at) IS DISTINCT FROM (OLD.approved_by, OLD.approved_at, OLD.expires_at) THEN
    IF OLD.approved_by IS NOT NULL OR app_platform_admin() OR NEW.approved_by IS DISTINCT FROM app_user_id()
       OR NOT EXISTS (
         SELECT 1 FROM tenant_memberships m JOIN roles r ON r.id = m.role_id
         WHERE m.tenant_id = NEW.tenant_id AND m.user_id = app_user_id()
           AND m.status = 'ACTIVE' AND r.code = 'TENANT_OWNER'
       ) THEN
      PERFORM journal_reject('break_glass_approval', 'Destek erişimini yalnızca hesap sahibi onaylar');
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER break_glass_guard BEFORE INSERT OR UPDATE ON break_glass_sessions
  FOR EACH ROW EXECUTE FUNCTION break_glass_guard();
--> statement-breakpoint
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE plans FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE usage_counters ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE usage_counters FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE billing_agreements ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE billing_agreements FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE billing_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE billing_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE subscription_payments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE subscription_payments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE break_glass_sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE break_glass_sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenant_exports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenant_exports FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY plans_select ON plans FOR SELECT USING (true);
--> statement-breakpoint
CREATE POLICY plans_update ON plans FOR UPDATE
  USING (app_platform_admin()) WITH CHECK (app_platform_admin());
--> statement-breakpoint
CREATE POLICY subscriptions_isolation ON subscriptions FOR ALL
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY usage_counters_isolation ON usage_counters FOR ALL
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY billing_agreements_isolation ON billing_agreements FOR ALL
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY billing_agreements_lookup ON billing_agreements FOR SELECT
  USING (subscription_ref = app_lookup_billing_ref());
--> statement-breakpoint
CREATE POLICY billing_events_isolation ON billing_events FOR ALL
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY subscription_payments_isolation ON subscription_payments FOR ALL
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY break_glass_sessions_isolation ON break_glass_sessions FOR ALL
  USING (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()))
  WITH CHECK (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()));
--> statement-breakpoint
CREATE POLICY tenant_exports_isolation ON tenant_exports FOR ALL
  USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
-- Platform yöneticisinin gördüğü tabloların tamamı. Şirket, defter, cari ve belge tabloları yoktur.
CREATE POLICY tenants_platform ON tenants FOR SELECT USING (app_platform_admin());
--> statement-breakpoint
CREATE POLICY subscriptions_platform ON subscriptions FOR SELECT USING (app_platform_admin());
--> statement-breakpoint
CREATE POLICY usage_counters_platform ON usage_counters FOR SELECT USING (app_platform_admin());
--> statement-breakpoint
CREATE POLICY break_glass_sessions_platform ON break_glass_sessions FOR SELECT USING (app_platform_admin());
--> statement-breakpoint
GRANT SELECT, UPDATE (company_limit, user_limit, monthly_ocr_limit, storage_limit_bytes, monthly_price, provider_plan_ref, version)
  ON plans TO app_user;
--> statement-breakpoint
GRANT UPDATE (status) ON tenants TO app_user;
--> statement-breakpoint
GRANT UPDATE (platform_seen_at, break_glass_id) ON sessions TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (plan_code, status, period_start, period_end, agreement_id) ON subscriptions TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (ocr_count, storage_bytes) ON usage_counters TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (checkout_token, subscription_ref, status) ON billing_agreements TO app_user;
--> statement-breakpoint
-- Bildirim ve ödeme kayıtları yalnızca eklenir.
GRANT SELECT, INSERT ON billing_events, subscription_payments TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (admin_user_id, admin_reason, approved_by, approved_at, expires_at, ended_at)
  ON break_glass_sessions TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, file_s3_key, size_bytes, expires_at) ON tenant_exports TO app_user;
