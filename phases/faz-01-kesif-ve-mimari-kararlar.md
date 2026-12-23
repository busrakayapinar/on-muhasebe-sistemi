# FAZ 1 — Keşif, Ürün Kapsamı ve Mimari Kararlar

**Hedef:** Kod yazmaya başlamadan önce MVP sınırlarını, kullanıcı rollerini, Türkiye ön muhasebe iş kurallarını ve temel ADR kararlarını netleştirmek.  
**Tahmini Süre:** 1 Antigravity Oturumu  
**Branch:** `docs/faz-01-kesif`

## Görev Listesi (TODO)
- [x] `docs/PRD.md` oluştur: Hedef kitle (KOBİ'ler + Çoklu mükellef yöneten Mali Müşavir Ofisleri), MVP kapsamı ve kapsam dışı (Faz 2+ özellikleri) listesini yaz.
- [x] `docs/RBAC_MATRIX.md` oluştur: 6 temel rolün (`PlatformAdmin`, `TenantOwner`, `CompanyAdmin`, `Accountant`, `FinanceStaff`, `ReadOnlyAuditor`) modül bazlı izin matrisini çıkar.
- [x] `docs/TR_ACCOUNTING_RULES.md` oluştur: Türkiye ön muhasebe terimleri sözlüğü, KDV oranları (%1, %10, %20), tevkifat ön kontrol kuralları, belge türleri (Fatura, Fiş, Serbest Meslek Makbuzu, Müstahsil) ve yuvarlama politikasını (Half-Even / Bankacı yuvarlaması) belgele.
- [x] `docs/API_CONVENTIONS.md` oluştur: `/api/v1` URL standardı, standart hata yanıtı (`{ code, message, details, traceId }`), cursor/offset pagination ve `Idempotency-Key` başlık kurallarını yaz.
- [x] İlk 3 ADR belgesini oluştur (`docs/adr/`):
  - `001-moduler-monolit-ve-drizzle.md`
  - `002-postgresql-rls-multi-tenant.md`
  - `003-double-entry-ve-immutable-ledger.md`

## Çıkış ve Kabul Kriterleri
- [x] Tüm dokümanlar çelişkisiz ve `ARCHITECTURE.md` ile uyumlu.
- [x] Hiçbir hukuki/mevzuat varsayımı kesin hüküm gibi yazılmadı; `[UZMAN ONAYI]` etiketi eklendi.
- [x] Geliştirme ortamı kurulumuna geçmek için tüm veri modeli alanları netleşti.
