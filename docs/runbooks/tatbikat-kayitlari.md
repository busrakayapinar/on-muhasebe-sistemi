# Tatbikat ve Ölçüm Kayıtları

Yeni kayıt en üste eklenir. Komutlar: [yedek ve geri yükleme](yedek-ve-geri-yukleme.md).

## 2026-12-28 — Faz 12

Yer: geliştirme bilgisayarında yayın kurulumunun kopyası (`docker-compose.prod.yml`). **Gerçek sunucuda henüz yapılmadı; ilk müşteri verisinden önce orada yinelenmelidir.**

### Geri yükleme

| Ölçüt | Hedef | Sonuç |
|---|---|---|
| Veri kaybı (RPO) | < 15 dk | WAL en geç 5 dakikada bir arşive gider (`archive_timeout`); tatbikatta arşiv hatası 0 |
| Geri yükleme (RTO) | < 1 saat | 4,5 ve 7,3 sn (yaklaşık 656 bin fiş satırı) |

- Yedek, şifreli (AES-256) olarak S3 uyumlu depodan ayrı bir sunucuya, belirli bir ana geri yüklendi.
- Satır sayıları ve kuruş toplamı kaynakla aynı; dengesiz fiş 0; RLS 47 tabloda zorunlu.
- Son yedekten sonra yazılan kayıt geri geldi, hedef andan sonraki kayıt gelmedi.
- Süre yalnızca veritabanının açılmasıdır. Yeni sunucu kurmak, DNS ve insan süresi dahil değildir.

### Belge sürümleme

Aynı nesne iki kez yazılıp silindi; ilk sürümü okunup geri yazıldı. Deneme yerel SeaweedFS ile yapıldı, seçilecek sağlayıcıda yinelenmelidir.

### Yük testi

100 eş zamanlı kullanıcı, 25 hesap (biri 40.000, diğerleri 4.000 belgeli), 10 saniyeye yayılan 100 belge yüklemesi, yaklaşık bir dakika. Son sürümün son koşusu, 6.771 istek:

| Ölçüt | Hedef (p95) | Sonuç (p95) |
|---|---|---|
| Liste | 500 ms | 108 ms |
| Ekstre | 500 ms | 97 ms |
| Özet (önbellekli) | 300 ms | 203 ms |
| Özet (yeni kayıttan sonra) | — | 259 ms |
| Rapor | 3 sn | 186 ms |
| Kayıt | 1 sn | 257 ms |
| Belge okuma | %95'i < 60 sn | %100; p95 20 sn |
| Hatalı istek | < %1 | 0 |

**Sınırı:** aynı sürümün bir önceki koşusu hedefleri tutturamadı (hatalı istek %0,96; liste p95 2,7 sn). O sırada bütün `commit` işlemleri aynı anda 2 saniye bekledi; bilgisayarın diski OneDrive eşitlemesi ve diğer servislerle paylaşılıyordu. Kesin sonuç için test, ayrılacak sunucuda yinelenmelidir. Yüklemelerin tamamı aynı anda başlarsa diğer istekler ilk 5-10 saniye 1-2 saniyeye kadar yavaşlar.

Testin bulduğu ve düzeltilen sorunlar:

| Sorun | Önce | Sonra |
|---|---|---|
| Yoğun caride belge kaydı 10 saniyelik sınıra takılıp 500 dönüyordu | 3,5-10 sn | 0,13 sn |
| Belge listesi bütün belgelerin durumunu hesaplıyordu (40.000 belge) | 120 ms | 19 ms |
| Vade sorgusu her belge için ayrı toplama yapıyordu | 411 ms | 107 ms |
| Yaşlandırma raporunun çoğu JIT derlemesiydi | 2,5 sn | 0,4-0,6 sn |
| Hesap ile şirket ilişkisi istatistiklerde yoktu (4.000 belge) | 570 ms | 60-110 ms |
| Tek API kopyası bir çekirdeği dolduruyordu | 1 kopya | 2 kopya |
| 500 satırlık içe aktarma aynı tanımları her satırda yeniden okuyordu (12.026 sorgu) | 26 sn | 15 sn (5.536 sorgu) |
