-- Belge dosyası ve OCR: değişmezlik kuralları, RLS ve yetkiler (ADR-009).
-- Denetlenen dosyanın yolu, özeti ve türü bir daha değişmez.
CREATE FUNCTION document_files_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.scan_status <> 'PENDING' THEN
    PERFORM journal_reject('document_file_immutable', 'Denetlenmiş dosya değiştirilemez');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER document_files_guard BEFORE UPDATE ON document_files
  FOR EACH ROW EXECUTE FUNCTION document_files_guard();
--> statement-breakpoint
-- OCR'ın ilk sonucu ve düzeltme geçmişi silinemez; onaylanan veya ayrılan kayıt kapanır.
CREATE FUNCTION ocr_extractions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('APPROVED', 'DISCARDED') THEN
    PERFORM journal_reject('ocr_extraction_closed', 'Sonuçlanan inceleme değiştirilemez');
  END IF;
  IF (OLD.raw_json IS NOT NULL AND NEW.raw_json IS DISTINCT FROM OLD.raw_json)
    OR (OLD.suggested_json IS NOT NULL AND NEW.suggested_json IS DISTINCT FROM OLD.suggested_json) THEN
    PERFORM journal_reject('ocr_result_immutable', 'OCR sonucu değiştirilemez');
  END IF;
  IF OLD.corrections_json <> '[]'::jsonb AND OLD.corrections_json IS DISTINCT FROM (
    SELECT jsonb_agg(item ORDER BY position)
    FROM jsonb_array_elements(NEW.corrections_json) WITH ORDINALITY AS list(item, position)
    WHERE position <= jsonb_array_length(OLD.corrections_json)) THEN
    PERFORM journal_reject('ocr_corrections_append_only', 'Düzeltme geçmişi yalnızca eklenir');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ocr_extractions_guard BEFORE UPDATE ON ocr_extractions
  FOR EACH ROW EXECUTE FUNCTION ocr_extractions_guard();
--> statement-breakpoint
ALTER TABLE document_files ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE document_files FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY document_files_isolation ON document_files FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE ocr_extractions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ocr_extractions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ocr_extractions_isolation ON ocr_extractions FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
-- DELETE yetkisi yok: saklama süresi [UZMAN ONAYI] bekliyor, belge kendiliğinden silinmez.
GRANT SELECT, INSERT, UPDATE (s3_key, sha256_hash, scan_status) ON document_files TO app_user;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, attempt, queued_at, failure_code, raw_json, suggested_json,
  normalized_fields_json, corrections_json, overall_confidence, duplicate_of_document_id,
  financial_document_id, reviewed_by, reviewed_at, version) ON ocr_extractions TO app_user;
