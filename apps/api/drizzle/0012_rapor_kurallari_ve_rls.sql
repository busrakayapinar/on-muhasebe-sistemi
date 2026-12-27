-- Rapor çıktıları: değişmezlik kuralı, RLS ve yetkiler (ADR-010).
CREATE FUNCTION report_snapshots_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'QUEUED' THEN
    PERFORM journal_reject('report_snapshot_immutable', 'Sonuçlanan rapor çıktısı değiştirilemez');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER report_snapshots_guard BEFORE UPDATE ON report_snapshots
  FOR EACH ROW EXECUTE FUNCTION report_snapshots_guard();
--> statement-breakpoint
ALTER TABLE report_snapshots ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE report_snapshots FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY report_snapshots_isolation ON report_snapshots FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
-- DELETE yetkisi yok; üretilen raporun izi kalıcıdır.
GRANT SELECT, INSERT, UPDATE (status, failure_code, data_cutoff_at, file_s3_key, sha256_hash)
  ON report_snapshots TO app_user;
