# Barındırma Seçimi

Araştırma tarihi: 28.12.2026. Bilgiler sağlayıcıların kendi sayfalarındandır; hizmetler denenmedi. Fiyatlar aylık ve KDV hariçtir, sipariş anında yeniden bakılmalıdır.

## Öneri

Veri Türkiye'de kalır; yurt dışı aktarım bildirimi gündeme gelmez. Son karar `[UZMAN ONAYI]`.

| Parça | Seçim | Fiyat |
|---|---|---|
| Sunucu | [sunucu.com.tr Bulut Sunucu #3](https://sunucu.com.tr/bulut-sunucu): 8 vCPU, 16 GB, 240 GB NVMe, **konum Türkiye**, Ubuntu 24.04 | 2.247 TL |
| Belge deposu | [sunucu.com.tr Object Storage](https://sunucu.com.tr/nesne-depolama) 100 GB, **konum Türkiye** | 361 TL |
| Yedek deposu | [Tres Object Storage](https://tresteknoloji.com/en/object-storage), ayrı sağlayıcı | 0,035 USD/GB; 20 GB için ~0,70 USD |

Toplam yaklaşık 2.610 TL + KDV.

## Neden sunucu.com.tr

| Gereken | Durum |
|---|---|
| Veri yalnızca Türkiye'de | [Sözleşmede yazılı](https://sunucu.com.tr/veri-isleme-sozlesmesi) (m. 4.5); alt veri işleyen yok (m. 4.6) |
| KVKK veri işleme sözleşmesi | Hazır; sipariş sonrası panelden imzalanıyor |
| İhlal bildirimi | En geç 24 saat |
| ISO 27001 | İki veri merkezinde de var (belge veri merkezine ait) |
| İmzalı adres, CORS, sürümleme, yaşam döngüsü | [Destekleniyor](https://sunucu.com.tr/nesne-depolama/belgeler/s3-uyumlulugu) |
| Bucket başına ayrı anahtar | Var |

Yedek için Tres: Object Lock COMPLIANCE kipi, silme yetkisi olmayan anahtar ve taahhütsüz ödeme sunduğunu yazıyor. sunucu.com.tr yalnızca GOVERNANCE kipini destekliyor.

[Noma Bilişim](https://nomabilisim.com/bulut-sunucu) (49,90 USD, günlük yedek dahil) yedek aday: incelenen sayfalarında nesne deposu ve hazır veri işleme sözleşmesi görülmedi.

## Bilinen sınırlar

- vCPU'lar paylaşımlıdır. Yük testi sunucuda tekrarlanır; hedef tutmazsa paket büyütülür.
- Sunucu diskinin şifreli olduğu yazmıyor. Veritabanı diski kurulumda LUKS ile şifrelenir.
- Belge anahtarı eski sürümleri silebiliyor; `canliya-alma.md` bölüm 3'teki "sürüm silme yetkisi yok" şartı bu sağlayıcıda karşılanmayabilir. Object Lock ile denenir.
- Belge bucket'ının anahtarına IP kısıtı **konmaz**: kısıt, tarayıcının kullandığı imzalı adresleri de engeller.

## Hesap sahibinin yapacakları

1. sunucu.com.tr'de şirket adına hesap açıp iki adımlı doğrulamayı etkinleştirin.
2. Sunucuyu ve Object Storage 100 GB paketini **Türkiye** konumuyla, aylık olarak sipariş edin.
3. Panelden veri işleme sözleşmesini hukukçu onayından sonra imzalayın (Sunucu ve Object Storage için ayrı metin var).
4. Tres'te hesap açın.
5. Alan adını alın.

Anahtar ve parolalar sohbete, e-postaya veya depoya yazılmaz; `production.env` dosyasına hesap sahibi girer.
