-- Bir büyük (40.000 belge) ve 24 orta şirket (4.000 belge); belgelerin %90'ı tahsil edilmiştir.
-- Metinden hep aynı, geçerli sürümde (v4) UUID.
CREATE FUNCTION pg_temp.kimlik(metin text) RETURNS uuid IMMUTABLE LANGUAGE sql AS
$$SELECT overlay(overlay(md5(metin) PLACING '4' FROM 13) PLACING '8' FROM 17)::uuid$$;
SET session_replication_role = replica;
CREATE TEMP TABLE c AS
SELECT c.id AS company_id, c.tenant_id, (row_number() OVER (ORDER BY c.legal_name) = 1) AS big,
  (SELECT user_id FROM tenant_memberships m WHERE m.tenant_id = c.tenant_id LIMIT 1) AS user_id,
  (SELECT id FROM accounts a WHERE a.company_id = c.id AND a.code = '120') AS receivable,
  (SELECT id FROM accounts a WHERE a.company_id = c.id AND a.code = '600') AS income,
  (SELECT id FROM accounts a WHERE a.company_id = c.id AND a.code = '391') AS vat,
  (SELECT account_id FROM treasury_accounts t WHERE t.company_id = c.id LIMIT 1) AS bank
FROM companies c WHERE c.legal_name LIKE 'Yük Ltd%';

INSERT INTO counterparties (id, tenant_id, company_id, type, name, payment_term_days)
SELECT pg_temp.kimlik(c.company_id || 'cari' || n), c.tenant_id, c.company_id, 'CUSTOMER', 'Müşteri ' || lpad(n::text, 4, '0'), 30
FROM c, generate_series(0, 499) n;

CREATE TEMP TABLE d AS
SELECT c.*, n, pg_temp.kimlik(c.company_id || 'belge' || n) AS doc, pg_temp.kimlik(c.company_id || 'fis' || n) AS entry,
  pg_temp.kimlik(c.company_id || 'odeme' || n) AS payment,
  -- Belge tarihleri bu yılın geçmiş aylarına yayılır.
  (date_trunc('year', now())::date + (n % greatest(extract(doy FROM now())::int - 1, 1))) AS day,
  -- İlk cariler daha çok hareket taşır; gerçek defter de eşit dağılmaz.
  pg_temp.kimlik(c.company_id || 'cari' || floor(power(random(), 2) * 500)::int) AS card,
  (100 + n % 900)::numeric(19, 4) AS net
FROM c, LATERAL generate_series(1, CASE WHEN c.big THEN 40000 ELSE 4000 END) n;

INSERT INTO journal_entries (id, tenant_id, company_id, fiscal_year, entry_no, transaction_date, document_date, posted_at, description, status, source_type, source_id, idempotency_key, created_by)
SELECT entry, tenant_id, company_id, extract(year FROM day), n, day, day, now(), 'Satış ' || n, 'POSTED', 'DOCUMENT', doc, entry, user_id FROM d
UNION ALL
SELECT payment, tenant_id, company_id, extract(year FROM day), n + 50000, day, NULL, now(), 'Tahsilat ' || n, 'POSTED', 'PAYMENT', card, payment, user_id FROM d WHERE n % 10 <> 0;

INSERT INTO journal_lines (tenant_id, company_id, journal_entry_id, line_no, account_id, counterparty_id, debit, credit, currency, exchange_rate, rate_date, rate_source, base_debit, base_credit)
SELECT tenant_id, company_id, entry, l.no, l.account, l.card, l.debit, l.credit, 'TRY', 1, day, l.source, l.debit, l.credit
FROM d, LATERAL (VALUES
  (1, receivable, card, net * 1.2, 0::numeric, 'BASE'), (2, income, NULL::uuid, 0, net, 'BASE'), (3, vat, NULL::uuid, 0, net * 0.2, 'BASE')
) l(no, account, card, debit, credit, source)
UNION ALL
SELECT tenant_id, company_id, payment, l.no, l.account, l.card, l.debit, l.credit, 'TRY', 1, day, 'BASE', l.debit, l.credit
FROM d, LATERAL (VALUES (1, bank, NULL::uuid, net * 1.2, 0::numeric), (2, receivable, card, 0, net * 1.2)) l(no, account, card, debit, credit)
WHERE n % 10 <> 0;

INSERT INTO financial_documents (id, tenant_id, company_id, direction, document_type, document_no, document_date, due_date, counterparty_id, currency, net_total, vat_total, payable_total, journal_entry_id)
SELECT doc, tenant_id, company_id, 'OUTGOING', 'INVOICE', 'YUK' || n, day, day + 30, card, 'TRY', net, net * 0.2, net * 1.2, entry FROM d;
INSERT INTO financial_document_lines (tenant_id, company_id, document_id, line_no, description, account_id, quantity, unit_price, net_amount, tax_rate_id, vat_amount)
SELECT tenant_id, company_id, doc, 1, 'Hizmet', income, 1, net, net,
  (SELECT id FROM tax_rates WHERE code = 'KDV_GENEL' AND rate = 20 AND tenant_id IS NULL), net * 0.2 FROM d;
INSERT INTO payment_allocations (tenant_id, company_id, document_id, journal_entry_id, amount)
SELECT tenant_id, company_id, doc, payment, net * 1.2 FROM d WHERE n % 10 <> 0;
INSERT INTO entry_counters (tenant_id, company_id, fiscal_year, last_no)
SELECT tenant_id, company_id, extract(year FROM now()), 100000 FROM c
ON CONFLICT (tenant_id, company_id, fiscal_year) DO UPDATE SET last_no = excluded.last_no;
UPDATE treasury_accounts t SET current_balance = (SELECT coalesce(sum(l.debit - l.credit), 0)
  FROM journal_lines l WHERE l.company_id = t.company_id AND l.account_id = t.account_id);
ANALYZE;
