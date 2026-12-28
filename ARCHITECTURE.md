# Teknik Mimari ve Sistem Tasarımı

## 1. Kesinleştirilmiş Teknoloji Yığını (Sürüm Sabitli)

Kararsızlıkları ve bağlam kaybını önlemek için proje boyunca aşağıdaki standart yığın kullanılacaktır:

| Katman | Seçilen Teknoloji | Sürüm / Standart | Seçim Gerekçesi |
|---|---|---|---|
| **Monorepo Yönetimi** | Turborepo + pnpm | pnpm 9.x | Hızlı build cache, ortak tip paylaşımı (`packages/shared`) |
| **Frontend Web** | Next.js (App Router) + React + TypeScript | Next.js 15 / TS 5.6 | SSR/CSR dengesi, güçlü routing, hızlı arayüz |
| **UI & Tasarım Sistemi** | Tailwind CSS + shadcn/ui + Lucide Icons | Tailwind v4 | Erişilebilir (WCAG AA), temiz, tutarlı finansal arayüz |
| **State & Veri Çekme** | TanStack Query + React Hook Form + Zod | Zod v3 | Frontend/Backend ortak şema doğrulama, cache yönetimi |
| **Backend API** | NestJS + TypeScript (Modüler Monolit) | NestJS 11 | Katı modül sınırları, Guard/Interceptor mimarisi, kolay test |
| **Veritabanı** | PostgreSQL | PostgreSQL 17 | ACID transaction, `NUMERIC(19,4)`, native Row-Level Security (RLS) |
| **ORM & Migration** | Drizzle ORM + Drizzle Kit | Drizzle ORM 0.45.4 / Kit 0.31.11 (ADR-004) | Sıfır runtime şişkinliği, saf SQL kontrolü, hızlı tip çıkarımı |
| **Kuyruk & Cache** | Redis + BullMQ | Redis 7.x | OCR, PDF/Excel rapor, toplu import ve webhook işleri |
| **Dosya Depolama** | SeaweedFS (Yerel, ADR-004) / AWS S3 veya Cloudflare R2 (Prod) | S3 API Uyumlu | Private bucket, 5 dk süreli imzalı URL (presigned URL) |
| **OCR & AI Worker** | Python FastAPI mikro-worker | Python 3.12 + FastAPI | Belge ön işleme, OCR adaptörü, güven skoru hesaplama |
| **Kimlik & Oturum** | Kendi Auth Modülümüz (Argon2id + HttpOnly Cookie + TOTP MFA) | RFC 6238 TOTP | Tam tenant/oturum kontrolü, dış bağımlılık riski yok |
| **Gözlemlenebilirlik** | Pino (Structured JSON Log) + OpenTelemetry + Sentry | OTel standardı | Maskelenmiş hassas veri, dağıtık izleme |

## 2. Sistem Mimarisi ve Modül Sınırları

```text
[ Next.js 15 Web / Mobil PWA ]
              │ (HTTPS / TLS 1.3 + HttpOnly Secure Cookie)
              ▼
[ NestJS 11 Modüler Monolit API (/api/v1) ]
  ├── AuthModule          (Kayıt, Login, TOTP MFA, Oturum İptali)
  ├── TenantModule        (Organizasyon, Çoklu Şirket, Mali Müşavir Geçişi, RBAC)
  ├── AccountingModule    (Hesap Planı, Yevmiye Defteri, Ters Kayıt, Dönem Kilidi)
  ├── TreasuryModule      (Kasa, Banka, Tahsilat, Ödeme, Çek/Senet)
  ├── ReconciliationModule (Banka Ekstresi, Eşleştirme Önerisi, Kurallar)
  ├── CounterpartyModule  (Müşteri/Tedarikçi Kartları, Cari Ekstre, Yaşlandırma)
  ├── DocumentModule      (Private S3 Upload, Hash Mükerrer Kontrolü, İnsan Onayı)
  ├── InboxModule         (E-Posta ile Belge Toplama, İmzalı Webhook)
  ├── EInvoiceModule      (Entegratör Arayüzü, Gönderim Kaydı, İmzalı Webhook)
  ├── ReportingModule     (Gelir-Gider, Nakit Akış, KDV Ön Kontrol, Excel/PDF)
  ├── AssistantModule     (İzinli ReportIntent Eşleştirici, STT/TTS Köprüsü)
  └── BillingAdminModule  (billing: Planlar, Kotalar, Webhook · platform: Admin, Break-Glass · tenant-export: Veri Paketi)
              │                         │
              ▼                         ▼
    [ PostgreSQL 17 ]           [ Redis + BullMQ ]
    (RLS + ACID + Audit)                │
                                        ▼
                            [ Python FastAPI Worker ]
                            (OCR Extraction + Doğrulama)
```

## 3. Veritabanı Çekirdek Tablo Tasarımı

**Genel tip kararları:** Birincil anahtar `uuid`; para `NUMERIC(19,4)`, kur `NUMERIC(19,8)`, oran `NUMERIC(7,4)`; iş tarihi `date`, zaman damgası `timestamptz` (UTC). Şirket kapsamlı tablolar arasındaki yabancı anahtarlar bileşiktir: `(tenant_id, company_id, ...)`. `version` kolonu taslak ve ana veride iyimser kilit içindir.

### Kimlik ve Çok Kiracılı Yapı (Multi-Tenant)
- `users`: `id, email, password_hash, full_name, email_verified_at, mfa_secret_enc, mfa_enabled, mfa_last_step, is_platform_admin, created_at`
- `tenants`: `id, name, slug, status, country_code, disabled_features, created_at` (Muhasebe ofisi veya ana şirket grubu)
- `tenant_memberships`: `id, tenant_id, user_id, role_id, status`
- `roles`: `id, code, name, scope (TENANT|COMPANY)` (Sabit sistem rolleri. Yalnızca şirket rolü olan üyede `tenant_memberships.role_id` boş olabilir)
- `sessions`: `id, user_id, active_tenant_id, token_hash, user_agent, mfa_verified_at, created_at, expires_at, revoked_at`
- `companies`: `id, tenant_id, legal_name, tax_office, tax_number, base_currency, fiscal_year_start, timezone, version` (Bir tenant altında N şirket — mali müşavirler için kritik)
- `company_permissions`: `id, tenant_id, user_id, company_id, permission_set`
- `legal_acceptances`: `user_id, version, accepted_at` (Yalnızca eklenir)
- `user_tokens`: `id, user_id, purpose (EMAIL_VERIFICATION|PASSWORD_RESET), token_hash, created_at, expires_at, used_at`
- `mfa_recovery_codes`: `id, user_id, code_hash, used_at`
- `invitations`: `id, tenant_id, company_id, email, role_code, token_hash, invited_by, created_at, expires_at, accepted_at, revoked_at`
- `audit_logs`: `id, tenant_id, company_id, actor_user_id, action, entity_type, entity_id, before_json, after_json, ip_hash, created_at` (Append-only)
- `idempotency_records`: `tenant_id, user_id, key, request_hash, status, response_code, response_json, expires_at` (Benzersiz: `tenant_id, user_id, key`)
- `break_glass_sessions`: `id, tenant_id, admin_user_id, reason, approved_by, started_at, expires_at, ended_at`

### Finansal Çekirdek (Double-Entry & Immutable)
- `accounts`: `id, tenant_id, company_id, code, name, type (ASSET|LIABILITY|EQUITY|REVENUE|EXPENSE), parent_id, is_system, is_active, version`
- `counterparties`: `id, tenant_id, company_id, type (CUSTOMER|VENDOR|BOTH), name, tax_number, email, phone, iban, payment_term_days, risk_limit, tags, is_active, version`
- `currencies`: `code, name, minor_unit` (Sistem geneli, salt okunur)
- `tax_rates`: `id, tenant_id, company_id, country_code, code, name, rate (NUMERIC(7,4)), valid_from, valid_to` (Şirket oranı aynı koddaki sistem oranının yerine geçer, bkz. ADR-006)
- `withholding_rates`: `id, tenant_id, country_code, tax_type (VAT|INCOME), code, name, numerator, denominator, buyer_scope, valid_from, valid_to` (`tax_rates` ve bu tabloda `tenant_id` boşsa satır sistem genelidir: herkes okur, uygulama rolü değiştiremez)
- `statutory_limits`: `id, country_code, code, amount (NUMERIC(19,4)), currency, valid_from, valid_to` (Sistem geneli yıllık hadler)
- `exchange_rates`: `id, tenant_id, company_id, base_currency, quote_currency, rate (NUMERIC(19,8)), rate_date, source (TCMB|MANUAL)` (Şirket kapsamlı, bkz. ADR-006)
- `fiscal_periods`: `id, tenant_id, company_id, year, month, status (OPEN|SOFT_CLOSED|LOCKED), closed_by, closed_at`
- `entry_counters`: `tenant_id, company_id, fiscal_year, last_no` (`entry_no` onay anında buradan verilir)
- `financial_documents`: `id, tenant_id, company_id, direction (INCOMING|OUTGOING), document_type (INVOICE|RECEIPT), document_no, document_date, due_date, counterparty_id, currency, net_total, vat_total, payable_total, paid_treasury_account_id, journal_entry_id` (Durum ve kalan tutar saklanmaz, `document_states` görünümünden okunur; tevkifat kolonları ilgili fazda eklenir, bkz. ADR-008)
- `financial_document_lines`: `id, tenant_id, company_id, document_id, line_no, description, account_id, quantity, unit_price, net_amount, tax_rate_id, vat_amount, vat_exemption_reason`
- `payment_allocations`: `id, tenant_id, company_id, document_id, journal_entry_id, amount` (Belgeyi kapatan fiş; bkz. ADR-008)
- `journal_entries`: `id, tenant_id, company_id, fiscal_year, entry_no, document_date, transaction_date, due_date, posted_at, description, status (DRAFT|POSTED), reversal_of_id, source_type, source_id, idempotency_key, override_reason, created_by, version` (`REVERSED` saklanmaz; bağlı ters kayıt varsa API durumu böyle gösterir, bkz. ADR-003)
- `journal_lines`: `id, tenant_id, company_id, journal_entry_id, line_no, description, account_id, counterparty_id, debit (NUMERIC(19,4)), credit (NUMERIC(19,4)), currency, exchange_rate (NUMERIC(19,8)), rate_date, rate_source, base_debit (NUMERIC(19,4)), base_credit (NUMERIC(19,4))`
- `treasury_accounts`: `id, tenant_id, company_id, type (CASH|BANK|POS), account_id, name, bank_name, iban, currency, current_balance (NUMERIC(19,4)), is_active, version` (Her kaydın kendi alt hesabı vardır; bakiyeyi yalnızca fiş onayı değiştirir, bkz. ADR-007)
- `cheques_notes`: `id, tenant_id, company_id, type (CHEQUE|PROMISSORY_NOTE), direction (INCOMING|OUTGOING), serial_no, bank_name, counterparty_id, endorsed_to_counterparty_id, issue_date, due_date, amount, currency, status (PORTFOLIO|ENDORSED|COLLECTED|PAID|RETURNED|BOUNCED), version`
- `cheque_movements`: Çek/senedin her işlemini sırası, önceki ve yeni durumu ve yevmiye fişiyle tutar (bkz. ADR-007)

### Belge, OCR ve Raporlama
- `document_files`: `id, tenant_id, company_id, s3_key, original_name, mime_type, size_bytes, sha256_hash, scan_status, uploaded_by, created_at` (Denetlenen dosya değiştirilemez; bkz. ADR-009)
- `ocr_extractions`: `id, tenant_id, company_id, document_file_id, status, attempt, queued_at, failure_code, raw_json, suggested_json, normalized_fields_json, corrections_json, overall_confidence, duplicate_of_document_id, financial_document_id, reviewed_by, reviewed_at, version`
- `report_snapshots`: `id, tenant_id, company_id, report_type, format, filters_json, status (QUEUED|READY|FAILED), failure_code, data_cutoff_at, file_s3_key, sha256_hash, generated_by, created_at` (Sonuçlanan kayıt değiştirilemez; bkz. ADR-010)
- `plans`: `code, company_limit, user_limit, monthly_ocr_limit, storage_limit_bytes, monthly_price, provider_plan_ref`
- `subscriptions`: `tenant_id, plan_code, status, period_start, period_end, agreement_id` (Hesap başına tek satır; kota kilidi)
- `usage_counters`: `tenant_id, month, ocr_count, storage_bytes` (Şirket ve kullanıcı sayısı doğrudan tablolarından sayılır)
- `billing_agreements`, `billing_events`, `subscription_payments`: Sağlayıcı aboneliği, tekil bildirim ve ödeme kayıtları
- `break_glass_sessions`: `tenant_id, company_id, requested_by, admin_user_id, approved_by, expires_at, ended_at`
- `tenant_exports`: `tenant_id, status, file_s3_key, expires_at`

### Banka Mutabakatı ve Entegrasyonlar (ADR-013)
- `bank_statements`, `bank_statement_lines`: Yüklenen ekstre ve hareketleri (Benzersiz: hesap + parmak izi + tekrar sırası; durum `bank_line_states` görünümünden okunur)
- `bank_matches`: Hareketi yevmiye fişine bağlar (Hareket başına tek kayıt; tutar uyumunu tetikleyici denetler)
- `bank_rules`, `bank_rule_runs`: Kategori kuralları ve geri alınabilir uygulamaları
- `inbox_addresses`, `inbox_messages`, `inbox_attachments`: Şirketin imzalı adresi, gelen e-posta ve eklerinin sonucu
- `einvoice_submissions`, `einvoice_events`: Gönderim kaydı (`id` = ETTN) ve entegratörün tekil bildirimleri

## 4. Performans ve Ölçekleme Stratejisi
- **Kompozit İndeksler:** `transaction_date` taşıyan tablolarda `(tenant_id, company_id, transaction_date DESC)`, diğer şirket tablolarında kendi tarih kolonuyla aynı düzen; `status` taşıyan tablolarda `(tenant_id, status)` indeksi zorunludur.
- **Dashboard Özet Cache:** Redis anahtarı şirketin onaylı fiş sayısını taşır; her onay ve ters kayıttan sonra yeni anahtar okunur, eskisi 5 dakikada silinir (ADR-008).
- **Doğrudan S3 Yükleme:** Dosyalar API sunucusunu meşgul etmeden istemciden doğrudan pre-signed URL ile private bucket'a yüklenir; istemci tamamlandığını bildirince API içeriği denetler ve BullMQ OCR işini başlatır. Python worker veritabanına yazmaz; sonucu ikinci bir kuyrukla API'ye döner (ADR-009).
