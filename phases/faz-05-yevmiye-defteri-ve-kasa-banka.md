# FAZ 5 — Çift Taraflı Yevmiye Motoru, Dönem Kilidi ve Kasa/Banka

**Hedef:** Sistemin kalbi olan değişmez (immutable) çift taraflı muhasebe motorunu, ters kayıt (reversal) mekanizmasını, mali dönem kilidini ve kasa/banka/çek-senet takibini kurmak.  
**Tahmini Süre:** 2 Antigravity Oturumu  
**Branch:** `feat/faz-05-ledger-treasury`

## Görev Listesi (TODO)
- [x] Veritabanı tablolarını oluştur: `fiscal_periods`, `journal_entries`, `journal_lines`, `treasury_accounts`, `cheques_notes`.
- [x] **Yevmiye Kayıt Motoru (`LedgerService`):**
  - Tek DB transaction içinde `SUM(debit) === SUM(credit)` kontrolü (fark varsa rollback).
  - `Idempotency-Key` ile aynı işlemin iki kez işlenmesini engelleme.
  - `POSTED` durumundaki kayıtlar için DB seviyesinde `UPDATE/DELETE` engelleyici trigger.
  - Düzeltme için **Ters Kayıt (`createReversalEntry`)** akışı (orijinal kayda referans veren zıt yönlü yeni yevmiye fişi).
- [x] **Mali Dönem Kilidi (`FiscalPeriodService`):** Ay/yıl bazlı dönem kapatma; kapalı döneme tarihli kayıt atılmaya çalışıldığında anlamlı hata döndürme.
- [x] **Kasa, Banka ve POS Hesapları:** Çoklu dövizli kasa/banka tanımlama, hesaplar arası virman (transfer) işlemi (otomatik karşılıklı yevmiye üretimi).
- [x] **Çek ve Senet Portföyü:** Alınan/verilen çek ve senet kaydı, vade takibi ve durum geçişleri (`Portföyde -> Tahsil Edildi / Ciro Edildi / Karşılıksız`).

## Çıkış ve Kabul Kriterleri
- [x] Borç ve alacağı eşit olmayan hiçbir kayıt veritabanına yazılamıyor (entegrasyon testi).
- [x] `POSTED` bir kaydı SQL veya API ile güncelleme girişimi hata veriyor; ters kayıt bakiyeyi sıfırlıyor.
- [x] Kasa/banka bakiyeleri ile ilgili yevmiye hesaplarının toplamı %100 mutabık.

> **Not:** Kararlar [ADR-007](../docs/adr/007-yevmiye-kasa-ve-cek.md) içindedir.
