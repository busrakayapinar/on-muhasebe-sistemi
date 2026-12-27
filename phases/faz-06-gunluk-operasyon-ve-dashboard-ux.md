# FAZ 6 — Günlük Ön Muhasebe Operasyonları ve Yönetici Dashboard

**Hedef:** Muhasebeci ve şirket sahiplerinin her gün kullanacağı hızlı gelir/gider kayıt ekranlarını, cari ekstreleri, CSV/Excel toplu içe aktarmayı ve ana KPI dashboard'unu geliştirmek; ortak görsel tasarımı yenilemek ve ürünü tanıtan açılış sayfasını eklemek.  
**Tahmini Süre:** 2-3 Antigravity Oturumu  
**Branch:** `feat/faz-06-operations-dashboard`

## Görev Listesi (TODO)
- [ ] **Görsel Tasarım Yenileme (önce yapılır; yeni ekranlar bunun üzerine kurulur):**
  - Renk paleti, yazı tipi, boşluk ve köşe ölçüleri `globals.css` içindeki tasarım değişkenlerinde toplanır; gelir, gider, uyarı ve grafik renkleri eklenir. Açık ve koyu tema birlikte güncellenir.
  - Logo ve favicon. Kodlamadan önce logo ve renk için 2-3 seçenek sunulur, kullanıcı seçer.
  - Menü düzeni: Üst menü ile şirket içi bölüm menüsü tek düzende toplanır; masaüstünde yan menü, mobilde açılır menü.
  - Ortak bileşenler (buton, form, tablo, diyalog, boş/yükleniyor/hata durumları) yenilenir ve Faz 2-5'te yapılan tüm ekranlara uygulanır.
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
- [ ] **Açılış Sayfası (Landing):**
  - Oturumu olmayan ziyaretçi `/` adresinde ürün tanıtımını görür; oturumu olan bugünkü gibi kendi ekranına yönlendirilir.
  - İçerik: kısa değer önerisi, hedef kitle (KOBİ ve mali müşavir ofisi), hazır özellikler, güvenlik özeti, "Kayıt ol" ve "Giriş yap" düğmeleri.
  - Metinler Türkçe ve İngilizce mesaj dosyalarındadır; sayfa başlığı, açıklaması ve paylaşım görseli tanımlanır.
  - Uydurma müşteri yorumu, sayı veya fiyat kullanılmaz; henüz yapılmamış özellik hazır gibi gösterilmez. "Resmî e-Defter" ve "Beyanname Gönderimi" ibareleri yer almaz.

## Çıkış ve Kabul Kriterleri
- [ ] Yeni bir gelir veya gider kaydı açıldığında hem cari bakiye hem kasa/banka hem de dashboard KPI'ları anında ve tutarlı güncelleniyor.
- [ ] CSV/Excel import hatalı satırları (ör. geçersiz tarih veya negatif tutar) satır numarasıyla raporluyor ve kısmi bozuk veri yazmıyor.
- [ ] Tüm parasal tablolar mobilde yatay kaydırmalı ve `tabular-nums` hizalı.
- [ ] Faz 2-5 ekranları dahil tüm ekranlar yeni tasarımı kullanıyor; açık/koyu temada ve mobilde (375 px) taşma yok, WCAG AA kontrastı sağlanıyor ve menü klavyeyle kullanılabiliyor.
- [ ] Açılış sayfası oturumsuz ziyaretçiye iki dilde de açılıyor, API kapalıyken de görüntüleniyor; oturumu olan kullanıcı kendi ekranına yönleniyor.
