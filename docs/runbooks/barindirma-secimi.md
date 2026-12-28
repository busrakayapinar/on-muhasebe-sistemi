# Barındırma Seçimi

Araştırma tarihi: 28.12.2026. Fiyatlar aylık ve KDV hariçtir; sipariş öncesi yeniden bakılmalıdır. Sağlayıcıların hizmet kalitesi denenmedi; bilgiler kendi sayfalarındandır (Hetzner hariç).

## Öneri

**Veri Türkiye'de kalsın.** Yurt dışı sunucuda kişisel veri aktarımı gündeme gelir; standart sözleşme yapılırsa imzadan sonra 5 iş günü içinde KVKK'ya bildirilir. Bildirmemenin 2026 cezası 90.308 – 1.806.377 TL'dir. `[UZMAN ONAYI]`

**Boyut: 8 vCPU, 16 GB.** Alt sınır 4 çekirdek ve 8 GB'tır; iki API kopyası, belge okuma ve veritabanı aynı makinede çalıştığı için pilotta pay bırakılır.

| Seçenek | 8 vCPU / 16 GB | Disk | Konum | Not |
|---|---|---|---|---|
| [Noma Bilişim](https://nomabilisim.com/bulut-sunucu) | 49,90 USD | 200 GB | İstanbul | ISO 27001 belgeli veri merkezi, günlük yedek (3 gün) ve DDoS koruması dahil |
| [sunucu.com.tr](https://sunucu.com.tr/bulut-sunucu) | 2.247 TL | 240 GB NVMe | Türkiye veya Fransa | Siparişte Türkiye seçilmeli; yedek ve gelişmiş güvenlik duvarı ek ücretli |
| [Hetzner CPX42](https://trackvps.com/hetzner-cloud-pricing) | ~69,49 EUR | 320 GB | Almanya | Üçüncü taraf fiyat bilgisi; yurt dışı aktarım yükümlülüğü doğurur |

İlk aday Noma Bilişim: verinin Türkiye'de kaldığını ve ISO 27001 belgesini açıkça yazıyor. Yedek aday sunucu.com.tr.

## Açık kalan: dosya deposu

Uygulama ayrı bir S3 deposu ister (`canliya-alma.md`, bölüm 3). Türkiye'de veri tuttuğunu yazan aday [Narbulut](https://narbulut.com/en/narbulut-object-storage-service-noss-s3/); fiyatı, sürümleme ve silme kilidi desteği sayfasında yok. **Bu yanıt gelmeden sunucu satın alınmamalı.**

## Sağlayıcılara gönderilecek sorular

Sunucu:

1. Sunucu ve yedekler yalnızca Türkiye'de mi tutuluyor? Sözleşmeye yazılıyor mu?
2. KVKK veri işleme sözleşmesi imzalıyor musunuz? Alt yükleniciler kimler?
3. Disk şifrelemesi var mı, yoksa biz LUKS kurabilir miyiz?
4. Güncel ISO 27001 belgesi, SLA oranı ve kesinti tazminatı nedir?
5. vCPU'lar ayrılmış mı, paylaşımlı mı?

Dosya deposu:

1. S3 imzalı adres (presigned URL), CORS ve sürümleme destekleniyor mu?
2. Object Lock (silmeye karşı kilit) var mı?
3. İki ayrı bucket için yetkisi sınırlı ayrı anahtarlar verilebiliyor mu?
4. GB ve trafik ücreti nedir? Veri hangi şehirde?
