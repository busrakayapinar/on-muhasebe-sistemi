# FAZ 8 — Finansal Raporlama, KDV Ön Kontrol ve Excel/PDF Export

**Hedef:** Mali müşavir ve yöneticiler için denetlenebilir, snapshot'lı finansal rapor motorunu ve kurumsal logolu Excel/PDF dışa aktarma altyapısını kurmak.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `feat/faz-08-reporting-export`

## Görev Listesi (TODO)
- [ ] **Çekirdek Rapor Motoru (`ReportingService`):** Tüm raporlarda zorunlu metadata (`company_name`, `date_range`, `currency`, `filters`, `data_cutoff_at`).
- [ ] **Rapor Türleri:**
  - Gelir-Gider Tablosu (Aylık / Çeyreklik / Yıllık karşılaştırmalı).
  - Nakit Akış Raporu (Dönem başı nakit, girişler, çıkışlar, dönem sonu nakit).
  - Cari Alacak ve Borç Yaşlandırma Raporu (0-30, 31-60, 61-90, 90+ gün kırılımı).
  - Kategori ve Tedarikçi Bazlı Harcama Analizi.
  - **KDV Ön Kontrol Raporu:** Hesaplanan KDV vs İndirilecek KDV özeti (arayüzde *"Resmî beyanname yerine geçmez, mali müşavir ön kontrol tablosudur"* uyarısı ile).
- [ ] **Asenkron Excel & PDF Üretimi:**
  - Büyük tarih aralıklarında BullMQ kuyruğu üzerinden `.xlsx` (biçimlendirilmiş başlıklar ve formüllü toplamlar) ve kurumsal logolu `.pdf` üretimi.
  - Üretilen dosyaların private S3'te `report_snapshots` kaydıyla saklanması ve audit log yazılması.
- [ ] **e-Defter / GİB Uyumluluk Hazırlık Şeması:** Yevmiye kayıtlarının GİB e-Defter veri alanlarıyla (belge türü, ödeme yöntemi, yevmiye madde no) uyumlu taslak XML/CSV önizlemesi (resmî gönderim iddiası olmadan).

## Çıkış ve Kabul Kriterleri
- [ ] Gelir-Gider ve Nakit Akış rapor toplamları, yevmiye defteri hesap bakiyeleriyle birebir örtüşüyor (mutabakat testi).
- [ ] Export yetkisi olmayan rol rapor indiremiyor; her indirme `audit_logs` tablosuna işleniyor.
