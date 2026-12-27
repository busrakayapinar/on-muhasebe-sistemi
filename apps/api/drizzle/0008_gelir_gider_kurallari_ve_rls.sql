-- Gelir/gider belgesi ve eşleştirme: durum görünümleri, tutar sınırları, RLS ve yetkiler (ADR-008).
-- Ters kaydı alınan işlem ile karşılıksız veya iade çıkan çek borcu kapatmaz. Taslak tahsilatın
-- ayırdığı tutar sayılır; aynı fatura onay beklerken ikinci kez kapatılamaz.
CREATE VIEW active_allocations WITH (security_invoker = true) AS
SELECT a.id, a.tenant_id, a.company_id, a.document_id, a.journal_entry_id, a.amount
FROM payment_allocations a
JOIN journal_entries e
  ON e.tenant_id = a.tenant_id AND e.company_id = a.company_id AND e.id = a.journal_entry_id
LEFT JOIN cheques_notes c
  ON e.source_type = 'CHEQUE' AND c.tenant_id = e.tenant_id AND c.company_id = e.company_id
    AND c.id = e.source_id
WHERE (c.id IS NULL OR c.status NOT IN ('BOUNCED', 'RETURNED'))
  AND NOT EXISTS (SELECT 1 FROM journal_entries r
                  WHERE r.tenant_id = a.tenant_id AND r.company_id = a.company_id
                    AND r.reversal_of_id = a.journal_entry_id AND r.status = 'POSTED');
--> statement-breakpoint
CREATE VIEW document_states WITH (security_invoker = true) AS
SELECT s.document_id, s.tenant_id, s.company_id, s.status,
  CASE WHEN s.status = 'REVERSED' OR s.settled THEN 0::numeric(19,4)
       ELSE (s.payable_total - coalesce((
         SELECT sum(a.amount) FROM active_allocations a
         WHERE a.tenant_id = s.tenant_id AND a.company_id = s.company_id
           AND a.document_id = s.document_id), 0))::numeric(19,4)
  END AS open_amount
FROM (
  SELECT d.id AS document_id, d.tenant_id, d.company_id, d.payable_total,
    d.paid_treasury_account_id IS NOT NULL AS settled,
    CASE WHEN r.id IS NOT NULL THEN 'REVERSED' ELSE e.status END AS status
  FROM financial_documents d
  JOIN journal_entries e
    ON e.tenant_id = d.tenant_id AND e.company_id = d.company_id AND e.id = d.journal_entry_id
  LEFT JOIN journal_entries r
    ON r.tenant_id = d.tenant_id AND r.company_id = d.company_id
      AND r.reversal_of_id = d.journal_entry_id AND r.status = 'POSTED') s;
--> statement-breakpoint
-- Onaylı fişin belgesi ve satırları kalıcıdır.
CREATE FUNCTION financial_documents_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM journal_entries WHERE id = OLD.journal_entry_id AND status = 'POSTED') THEN
    PERFORM journal_reject('journal_entry_immutable', 'Onaylı belge silinemez');
  END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER financial_documents_guard BEFORE DELETE ON financial_documents
  FOR EACH ROW EXECUTE FUNCTION financial_documents_guard();
--> statement-breakpoint
CREATE FUNCTION financial_document_lines_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  document uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.document_id ELSE NEW.document_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM financial_documents d JOIN journal_entries e ON e.id = d.journal_entry_id
             WHERE d.id = document AND e.status = 'POSTED') THEN
    PERFORM journal_reject('journal_entry_immutable', 'Onaylı belgenin satırları değiştirilemez');
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER financial_document_lines_guard BEFORE INSERT OR DELETE ON financial_document_lines
  FOR EACH ROW EXECUTE FUNCTION financial_document_lines_guard();
--> statement-breakpoint
-- Fişin, belge yönündeki cari hesaba (120 veya 320) yazdığı mahsup edilebilir tutar.
CREATE FUNCTION allocatable_amount(entry uuid, document financial_documents) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(CASE WHEN document.direction = 'OUTGOING' THEN l.credit ELSE l.debit END), 0)
  FROM journal_lines l
  JOIN accounts a ON a.tenant_id = l.tenant_id AND a.company_id = l.company_id AND a.id = l.account_id
  WHERE l.tenant_id = document.tenant_id AND l.company_id = document.company_id
    AND l.journal_entry_id = entry AND l.counterparty_id = document.counterparty_id
    AND l.currency = document.currency
    AND split_part(a.code, '.', 1) = CASE WHEN document.direction = 'OUTGOING' THEN '120' ELSE '320' END
$$;
--> statement-breakpoint
CREATE FUNCTION payment_allocations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  document financial_documents;
  state record;
  used numeric;
BEGIN
  SELECT * INTO STRICT document FROM financial_documents
    WHERE tenant_id = NEW.tenant_id AND company_id = NEW.company_id AND id = NEW.document_id;
  -- Aynı belgeyi veya aynı hareketi eşzamanlı eşleştirenler sıraya girer.
  PERFORM 1 FROM journal_entries WHERE id IN (document.journal_entry_id, NEW.journal_entry_id)
    ORDER BY id FOR NO KEY UPDATE;
  SELECT * INTO STRICT state FROM document_states WHERE document_id = NEW.document_id;
  IF state.status <> 'POSTED' OR NEW.amount > state.open_amount THEN
    PERFORM journal_reject('allocation_exceeds_document', 'Eşleştirme belgenin kalan tutarını aşıyor');
  END IF;
  SELECT coalesce(sum(a.amount), 0) INTO used
    FROM active_allocations a JOIN financial_documents d ON d.id = a.document_id
    WHERE a.tenant_id = NEW.tenant_id AND a.company_id = NEW.company_id
      AND a.journal_entry_id = NEW.journal_entry_id
      AND d.direction = document.direction AND d.counterparty_id = document.counterparty_id
      AND d.currency = document.currency;
  IF used + NEW.amount > allocatable_amount(NEW.journal_entry_id, document) THEN
    PERFORM journal_reject('allocation_exceeds_entry', 'Eşleştirme hareketin kalan tutarını aşıyor');
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payment_allocations_guard BEFORE INSERT ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION payment_allocations_guard();
--> statement-breakpoint
-- Karşılıksız çekin işlemi geri alınınca eski eşleştirmesi yeniden geçerli olur; o arada fatura
-- başka tahsilatla kapandıysa fazla eşleştirme oluşacağı için reddedilir.
CREATE FUNCTION cheques_notes_allocations() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM payment_allocations a
    JOIN journal_entries e ON e.tenant_id = a.tenant_id AND e.company_id = a.company_id
      AND e.id = a.journal_entry_id AND e.source_type = 'CHEQUE' AND e.source_id = NEW.id
    JOIN document_states s ON s.document_id = a.document_id
    WHERE a.tenant_id = NEW.tenant_id AND a.company_id = NEW.company_id
      AND (s.open_amount < 0 OR s.status = 'REVERSED')) THEN
    PERFORM journal_reject('allocation_exceeds_document', 'Çekin kapattığı fatura başka işlemle kapanmış');
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER cheques_notes_allocations AFTER UPDATE OF status ON cheques_notes
  FOR EACH ROW WHEN (OLD.status IN ('BOUNCED', 'RETURNED') AND NEW.status NOT IN ('BOUNCED', 'RETURNED'))
  EXECUTE FUNCTION cheques_notes_allocations();
--> statement-breakpoint
ALTER TABLE financial_documents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE financial_documents FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY financial_documents_isolation ON financial_documents FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE financial_document_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE financial_document_lines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY financial_document_lines_isolation ON financial_document_lines FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY payment_allocations_isolation ON payment_allocations FOR ALL
  USING (tenant_id = app_tenant_id() AND company_id = app_company_id())
  WITH CHECK (tenant_id = app_tenant_id() AND company_id = app_company_id());
--> statement-breakpoint
-- UPDATE yetkisi yok: belge ve eşleştirme değiştirilmez.
GRANT SELECT, INSERT, DELETE ON financial_documents, financial_document_lines, payment_allocations
  TO app_user;
--> statement-breakpoint
GRANT SELECT ON active_allocations, document_states TO app_user;
