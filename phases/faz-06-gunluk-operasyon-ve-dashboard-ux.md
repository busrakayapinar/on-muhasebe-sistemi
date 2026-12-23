# FAZ 6 — Günlük Ön Muhasebe Operasyonları ve Yönetici Dashboard

**Hedef:** Muhasebeci ve şirket sahiplerinin her gün kullanacağı hızlı gelir/gider kayıt ekranlarını, cari ekstreleri, CSV/Excel toplu içe aktarmayı ve ana KPI dashboard'unu geliştirmek.  
**Tahmini Süre:** 2 Antigravity Oturumu  
**Branch:** `feat/faz-06-operations-dashboard`

## Görev Listesi (TODO)
- [ ] **Hızlı Gelir / Gider Fişi Ekranı:** Tek ekranda cari seçimi, belge tarihi, vade tarihi, satır kalemleri, KDV oranı ve otomatik toplam/KDV hesabı; arka planda otomatik yevmiye fişi üretimi.
- [ ] **Tahsilat ve Ödeme Ekranı:** Cari hesaba mahsuben nakit/banka tahsilatı veya ödemesi; açık faturalarla eşleştirme.
- [ ] **Cari Hesap Ekstresi:** Seçilen müşteri/tedarikçinin tarih aralığına göre borç, alacak, yürüyen bakiye (running balance) listesi ve PDF/Excel çıktısı.
- [ ] **Vade Takip Merkezi:** Vadesi geçmiş alacaklar, bu hafta ödenecek borçlar ve yaklaşan çek/senetler.
- [ ] **Akıllı CSV / Excel İçe Aktarma Sihirbazı:** Dosya yükleme → kolon eşleme → satır bazlı önizleme ve hata listesi → onaylı toplu kayıt.
- [ ] **Ana Dashboard (Özet Ekranı):**
  - Günlük nakit girişi / çıkışı ve güncel toplam kasa-banka bakiyesi.
  - Aylık gelir-gider karşılaştırma grafiği + erişilebilir veri tablosu görünümü.
  - Kategori bazlı harcama dağılımı ve önceki aya göre değişim yüzdesi.
  - Ödenmemiş borç/alacak ve yaklaşan vadeler widget'ı.
  - Redis özet cache ve yeni finansal kayıt sonrası otomatik cache invalidation.

## Çıkış ve Kabul Kriterleri
- [ ] Yeni bir gelir veya gider kaydı açıldığında hem cari bakiye hem kasa/banka hem de dashboard KPI'ları anında ve tutarlı güncelleniyor.
- [ ] CSV/Excel import hatalı satırları (ör. geçersiz tarih veya negatif tutar) satır numarasıyla raporluyor ve kısmi bozuk veri yazmıyor.
- [ ] Tüm parasal tablolar mobilde yatay kaydırmalı ve `tabular-nums` hizalı.
