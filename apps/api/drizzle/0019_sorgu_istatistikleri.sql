-- Şirket tek hesaba aittir; PostgreSQL bunu bilmeden iki koşulu bağımsız sayar, satır sayısını
-- onlarca kat düşük tahmin eder ve büyük tablolarda iç içe döngü seçer (yük testi, Faz 12).
CREATE STATISTICS journal_entries_scope (dependencies) ON tenant_id, company_id FROM journal_entries;
--> statement-breakpoint
CREATE STATISTICS journal_lines_scope (dependencies) ON tenant_id, company_id FROM journal_lines;
--> statement-breakpoint
CREATE STATISTICS financial_documents_scope (dependencies) ON tenant_id, company_id FROM financial_documents;
--> statement-breakpoint
CREATE STATISTICS payment_allocations_scope (dependencies) ON tenant_id, company_id FROM payment_allocations;
--> statement-breakpoint
CREATE STATISTICS counterparties_scope (dependencies) ON tenant_id, company_id FROM counterparties;
--> statement-breakpoint
ANALYZE journal_entries, journal_lines, financial_documents, payment_allocations, counterparties;
