# Veri Modeli Netleştirme Kararları

- **Tarih:** 2026-12-23
- **Durum:** Kabul Edildi (2026-12-23) ve `ARCHITECTURE.md` Bölüm 3–4 ile `.agents/rules/` dosyalarına işlendi. Güncel şema kaynağı `ARCHITECTURE.md`'dir; bu belge gerekçe kaydıdır, "bulgu" sütunu önceki durumu anlatır.

Faz 1'in "tüm veri modeli alanları netleşti" ölçütü için `ARCHITECTURE.md` Bölüm 3, `AGENTS.md`, `.agents/rules/` ve `SECURITY_COMPLIANCE.md` karşılaştırıldı. Aşağıdaki eksik ve uyuşmazlıklar bulundu.

## A. Kurallarla uyuşmazlıklar

| # | Bulgu | Öneri | Gereken faz |
|---|---|---|---|
| A1 | Kurallar `rate_date` ve `rate_source` ister, `journal_lines` içinde yok | İki kolonu ekle | 5 |
| A2 | `journal_lines` ve `ocr_extractions` içinde `company_id` yok; şirket izolasyonu uygulanamaz | `company_id` ekle | 5, 7 |
| A3 | `journal_entries.status` `REVERSED` içeriyor, ama onaylı kayıt güncellenemez | DB'de `DRAFT\|POSTED`; `REVERSED` API'de türetilir ([ADR-003](adr/003-double-entry-ve-immutable-ledger.md)) | 5 |
| A4 | Redis öneki iki farklı biçimde: `t:{id}:c:{id}` ve `tenant:{id}` | `t:{tenantId}:c:{companyId}:...` | 3 |
| A5 | Kural dosyasında `closed_periods`, mimaride `fiscal_periods` | `fiscal_periods` | 5 |
| A6 | `(tenant_id, company_id, transaction_date)` indeksi "tüm ana tablolarda" isteniyor, kolon çoğunda yok | Yalnızca bu kolonu taşıyan tablolarda; diğerlerinde kendi tarih kolonu | 4–7 |
| A7 | OCR mükerrer kontrolü tedarikçi VKN ve belge no ister, aranabilir kolon yok | B2'deki `financial_documents` alanları | 7 |

## B. Eksik tablo ve kolonlar

| # | Öneri | Alanlar | Neden | Faz |
|---|---|---|---|---|
| B1 | `roles` | `id, code, name, scope (TENANT\|COMPANY)` | `role_id` hedefsiz. Yalnızca şirket rolü olan üyede `role_id` boş olabilir | 3 |
| B2 | `financial_documents` | `id, tenant_id, company_id, document_type (INVOICE\|RECEIPT\|SELF_EMPLOYMENT_RECEIPT\|PRODUCER_RECEIPT), direction (INCOMING\|OUTGOING), is_return, document_no, document_date, due_date, counterparty_id, currency, exchange_rate, rate_date, rate_source, net_total, vat_total, vat_withheld_total, income_tax_withheld_total, other_deductions_total, payable_total, status (DRAFT\|POSTED), document_file_id, journal_entry_id, version` | Fatura, fiş, SMM ve müstahsil bilgisinin yeri yok; `source_id` hedefsiz | 4–6 |
| B3 | `financial_document_lines` | `id, tenant_id, company_id, document_id, line_no, description, quantity, unit_price, net_amount, tax_rate_id, vat_amount, vat_exemption_reason, vat_withholding_rate_id, vat_withheld_amount, income_tax_rate, income_tax_amount` | KDV ön kontrolü ve tevkifat, satır bazında matrah ister | 4–6 |
| B4 | `withholding_rates` | `id, tenant_id, country_code, tax_type (VAT\|INCOME), code, name, numerator, denominator, buyer_scope, valid_from, valid_to` | Tevkifat/stopaj oranları tarihli olmalı | 4 |
| B5 | `statutory_limits` | `id, country_code, code, amount, currency, valid_from, valid_to` | Fatura haddi gibi yıllık tutarlar | 4 |
| B6 | `exchange_rates` | `id, base_currency, quote_currency, rate (NUMERIC(19,8)), rate_date, source` | Kur geçmişi | 4 |
| B7 | `idempotency_records` | `tenant_id, user_id, key, request_hash, status, response_code, response_json, expires_at` | [API_CONVENTIONS.md](API_CONVENTIONS.md) Bölüm 5 | 3 |
| B8 | `sessions` | `id, user_id, active_tenant_id, token_hash, mfa_verified_at, created_at, expires_at, revoked_at` | Oturum iptali | 3 |
| B9 | `break_glass_sessions` | `id, tenant_id, admin_user_id, reason, approved_by, started_at, expires_at, ended_at` | Süreli destek erişimi | 10 |
| B10 | `entry_counters` | `tenant_id, company_id, fiscal_year, last_no` | Boşluksuz `entry_no` | 5 |
| B11 | `journal_lines` ek kolonları | `line_no, description` | Satır sırası ve ekstre açıklaması | 5 |
| B12 | `treasury_accounts` ek kolonu | `account_id` | Kasa/bankanın yevmiye hesabına bağlanması | 5 |
| B13 | `cheques_notes` ek kolonları | `counterparty_id, issue_date, endorsed_to_counterparty_id, version` ve `PAID`, `RETURNED` durumları | Kimden alındığı ve verilen çekin ödenmesi izlenemiyor | 5 |
| B14 | `accounts.is_active`, `counterparties.is_active`, taslak ve ana veride `version` | — | Kullanılmış kart silinemez; çakışma kontrolü | 4 |

`tax_rates` ve `withholding_rates` için `tenant_id` boşsa satır sistem geneli kabul edilir: herkes okur, uygulama rolü değiştiremez.

## C. Genel tip kararları

- Birincil anahtar: `uuid`
- Para `NUMERIC(19,4)`, kur `NUMERIC(19,8)`, oran `NUMERIC(7,4)`
- İş tarihi `date`, zaman damgası `timestamptz` (UTC)
- Bileşik yabancı anahtar: `(tenant_id, company_id, ...)`
