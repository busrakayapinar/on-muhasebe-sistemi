-- Satır düzeyi güvenlik, app_user yetkileri ve sistem rolleri (ADR-002, ADR-005).
-- Bağlam `withContext` tarafından transaction başında kurulur; kurulmamışsa değer NULL olur ve
-- hiçbir satır eşleşmez.
INSERT INTO roles (code, name, scope) VALUES
  ('TENANT_OWNER', 'Hesap sahibi', 'TENANT'),
  ('COMPANY_ADMIN', 'Şirket yöneticisi', 'COMPANY'),
  ('ACCOUNTANT', 'Muhasebeci', 'COMPANY'),
  ('FINANCE_STAFF', 'Finans personeli', 'COMPANY'),
  ('READ_ONLY_AUDITOR', 'Salt okunur denetçi', 'COMPANY');
--> statement-breakpoint
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.current_tenant_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_company_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.current_company_id', true), '')::uuid $$;
--> statement-breakpoint
-- Kimlik henüz bilinmezken tek satırı açan arama değerleri (e-posta veya token özeti).
CREATE FUNCTION app_lookup_email() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.lookup_email', true), '') $$;
--> statement-breakpoint
CREATE FUNCTION app_lookup_token_hash() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.lookup_token_hash', true), '') $$;
--> statement-breakpoint
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenant_memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tenant_memberships FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE companies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE company_permissions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE company_permissions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE user_tokens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE mfa_recovery_codes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE idempotency_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY users_select ON users FOR SELECT
  USING (
    id = app_user_id()
    OR email = app_lookup_email()
    OR EXISTS (
      SELECT 1 FROM tenant_memberships m
      WHERE m.user_id = users.id AND m.tenant_id = app_tenant_id()
    )
  );
--> statement-breakpoint
CREATE POLICY users_insert ON users FOR INSERT
  WITH CHECK (email = app_lookup_email() AND NOT is_platform_admin);
--> statement-breakpoint
CREATE POLICY users_update ON users FOR UPDATE
  USING (id = app_user_id())
  WITH CHECK (id = app_user_id());
--> statement-breakpoint
CREATE POLICY tenants_select ON tenants FOR SELECT
  USING (
    id = app_tenant_id()
    OR (
      app_tenant_id() IS NULL
      AND EXISTS (
        SELECT 1 FROM tenant_memberships m
        WHERE m.tenant_id = tenants.id AND m.user_id = app_user_id()
      )
    )
  );
--> statement-breakpoint
CREATE POLICY tenants_insert ON tenants FOR INSERT
  WITH CHECK (id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY tenants_update ON tenants FOR UPDATE
  USING (id = app_tenant_id())
  WITH CHECK (id = app_tenant_id());
--> statement-breakpoint
-- Kullanıcı kendi üyeliklerini yalnızca tenant seçilmeden önce tenant'lar arası görebilir.
CREATE POLICY memberships_select ON tenant_memberships FOR SELECT
  USING (
    tenant_id = app_tenant_id()
    OR (app_tenant_id() IS NULL AND user_id = app_user_id())
  );
--> statement-breakpoint
CREATE POLICY memberships_insert ON tenant_memberships FOR INSERT
  WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE POLICY memberships_update ON tenant_memberships FOR UPDATE
  USING (tenant_id = app_tenant_id())
  WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
-- Şirket bağlamı kuruluysa aynı tenant'ın diğer şirketleri de görünmez.
CREATE POLICY companies_isolation ON companies FOR ALL
  USING (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR id = app_company_id()))
  WITH CHECK (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR id = app_company_id()));
--> statement-breakpoint
CREATE POLICY company_permissions_isolation ON company_permissions FOR ALL
  USING (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()))
  WITH CHECK (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()));
--> statement-breakpoint
CREATE POLICY sessions_select ON sessions FOR SELECT
  USING (user_id = app_user_id() OR token_hash = app_lookup_token_hash());
--> statement-breakpoint
CREATE POLICY sessions_insert ON sessions FOR INSERT
  WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY sessions_update ON sessions FOR UPDATE
  USING (user_id = app_user_id())
  WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY user_tokens_select ON user_tokens FOR SELECT
  USING (user_id = app_user_id() OR token_hash = app_lookup_token_hash());
--> statement-breakpoint
CREATE POLICY user_tokens_insert ON user_tokens FOR INSERT
  WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY user_tokens_update ON user_tokens FOR UPDATE
  USING (user_id = app_user_id())
  WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY mfa_recovery_codes_owner ON mfa_recovery_codes FOR ALL
  USING (user_id = app_user_id())
  WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
CREATE POLICY invitations_select ON invitations FOR SELECT
  USING ((tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()))
    OR token_hash = app_lookup_token_hash());
--> statement-breakpoint
CREATE POLICY invitations_insert ON invitations FOR INSERT
  WITH CHECK (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()) AND invited_by = app_user_id());
--> statement-breakpoint
CREATE POLICY invitations_update ON invitations FOR UPDATE
  USING (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()))
  WITH CHECK (tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()));
--> statement-breakpoint
CREATE POLICY audit_logs_select ON audit_logs FOR SELECT
  USING ((tenant_id = app_tenant_id() AND (app_company_id() IS NULL OR company_id = app_company_id()))
    OR (tenant_id IS NULL AND actor_user_id = app_user_id()));
--> statement-breakpoint
CREATE POLICY audit_logs_insert ON audit_logs FOR INSERT
  WITH CHECK (
    tenant_id IS NOT DISTINCT FROM app_tenant_id()
    AND (app_company_id() IS NULL OR company_id = app_company_id())
    AND (actor_user_id IS NULL OR actor_user_id = app_user_id())
  );
--> statement-breakpoint
CREATE POLICY idempotency_records_owner ON idempotency_records FOR ALL
  USING (tenant_id = app_tenant_id() AND user_id = app_user_id())
  WITH CHECK (tenant_id = app_tenant_id() AND user_id = app_user_id());
--> statement-breakpoint
CREATE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs yalnızca ekleme kabul eder';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_append_only();
--> statement-breakpoint
GRANT SELECT ON roles TO app_user;
--> statement-breakpoint
-- is_platform_admin UPDATE listesinde yok, INSERT politikası da onu reddeder: uygulama kimseyi
-- platform yöneticisi yapamaz.
GRANT SELECT, INSERT,
  UPDATE (password_hash, full_name, email_verified_at, mfa_secret_enc, mfa_enabled, mfa_last_step)
  ON users TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name) ON tenants TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (role_id, status) ON tenant_memberships TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (legal_name, tax_office, tax_number, version) ON companies TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (permission_set), DELETE ON company_permissions TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (active_tenant_id, token_hash, mfa_verified_at, expires_at, revoked_at)
  ON sessions TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (used_at) ON user_tokens TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (used_at), DELETE ON mfa_recovery_codes TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (accepted_at, revoked_at) ON invitations TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_logs TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON idempotency_records TO app_user;
