-- Açılıp kapatılan bölümler de hesap durumu gibi yalnızca platform yöneticisinindir (ADR-014).
CREATE OR REPLACE FUNCTION tenants_status_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND NOT app_platform_admin() THEN
    PERFORM journal_reject('tenant_status_platform', 'Hesap durumunu yalnızca platform yöneticisi değiştirir');
  END IF;
  IF NEW.disabled_features <> OLD.disabled_features AND NOT app_platform_admin() THEN
    PERFORM journal_reject('tenant_features_platform', 'Kapalı bölümleri yalnızca platform yöneticisi değiştirir');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
GRANT UPDATE (disabled_features) ON tenants TO app_user;
--> statement-breakpoint
ALTER TABLE legal_acceptances ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE legal_acceptances FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY legal_acceptances_own ON legal_acceptances FOR ALL
  USING (user_id = app_user_id()) WITH CHECK (user_id = app_user_id());
--> statement-breakpoint
-- Kabul kaydı kanıttır; değiştirilemez ve silinemez.
GRANT SELECT, INSERT ON legal_acceptances TO app_user;
