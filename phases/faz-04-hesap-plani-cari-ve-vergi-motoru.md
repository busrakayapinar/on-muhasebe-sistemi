# FAZ 4 — Hesap Planı, Cari Kartlar ve Vergi/Kur Motoru

**Hedef:** Ön muhasebe ve çift taraflı defterin temel yapı taşları olan Hesap Planı, Müşteri/Tedarikçi (Cari) Kartları, Vergi Oranları ve Çoklu Para Birimi altyapısını oluşturmak.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `feat/faz-04-master-data`

## Görev Listesi (TODO)
- [x] Veritabanı tablolarını oluştur: `accounts`, `counterparties`, `tax_rates`, `currencies`, `exchange_rates`.
- [x] Yeni şirket oluşturulduğunda otomatik yüklenen **Türkiye Ön Muhasebe & Tek Düzen Uyumlu Varsayılan Hesap Planı Seed** verisini hazırla (100 Kasa, 102 Bankalar, 120 Alıcılar, 191 İndirilecek KDV, 320 Satıcılar, 391 Hesaplanan KDV, 600 Yurtiçi Satışlar, 770 Genel Yönetim Giderleri vb.).
- [x] Cari Kart (Müşteri/Tedarikçi) CRUD API ve arayüzü: VKN/TCKN format doğrulaması (10/11 hane algoritma kontrolü), IBAN doğrulaması, ödeme vadesi (gün), risk limiti ve etiketleme.
- [x] Tarih bazlı KDV/Vergi oranı yönetimi (`valid_from` / `valid_to` ile geçmiş oranların bozulmaması).
- [x] Çoklu para birimi (TRY, USD, EUR, GBP) ve günlük kur kaydı (TCMB veya manuel kur girişi + kur kaynağı/tarihi saklama).
- [x] Frontend ekranları: Ağaç yapılı Hesap Planı görüntüleyici, Cari Kart listesi (hızlı arama, bakiye özeti) ve Cari Kart detay/ekleme modalı.

## Çıkış ve Kabul Kriterleri
- [x] Yeni şirket açıldığında varsayılan hesap planı ve vergi oranları otomatik oluşuyor.
- [x] Geçersiz VKN/TCKN veya IBAN sunucu tarafında Zod ile reddediliyor.
- [x] Kur ve vergi hesaplamaları `Decimal.js` ile kuruş sapması olmadan birim testlerinden geçiyor.

> **Not:** Kararlar [ADR-006](../docs/adr/006-ana-veri-vergi-ve-kur.md) içindedir. Cari bakiye, yevmiye defteri Faz 5'te eklenene kadar 0 döner.
