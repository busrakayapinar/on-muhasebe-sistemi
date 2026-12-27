# ADR-013: Banka Mutabakatı, Kurallar ve Dış Entegrasyonlar

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 11

## Bağlam

Banka ekstresinin faturalarla elle eşleştirilmesi muhasebecinin en çok zaman alan işidir. Otomatik öneri zaman kazandırır, ama yanlış veya çift kayıt defteri bozar. Ayrıca belgelerin e-postayla gelmesi ve ileride bir e-Fatura entegratörünün bağlanabilmesi gerekiyor.

## Karar

### Ekstre

1. Excel, CSV ve MT940 okunur. Tabloda sütunları kullanıcı seçer; başlık satırı ilk 30 satırda aranır. Dosya saklanmaz, yalnızca hareketler kaydedilir. Ekstre deftere yazmaz.
2. MT940'ta açılış bakiyesi ile hareketlerin toplamı kapanış bakiyesini vermezse dosya reddedilir. Bir dosyada tek hesap olur. Dosyadaki IBAN veya para birimi seçilen hesaptan farklıysa yükleme durur.
3. Hareketin parmak izi tarih, tutar, açıklama ve referanstan; tekrar sayısı dosyadaki sırasından oluşur. Dönemleri kesişen ekstrelerde yalnızca yeni hareketler eklenir; aynı gün aynı tutarda iki gerçek hareket korunur.

### Eşleştirme

4. Üç tür öneri vardır: önceden girilmiş fiş (aynı hesap ve tutar, ±3 gün), açık fatura ve kural. Fatura puanı tutar, belge no, VKN, IBAN, unvan ve tarih kanıtlarının toplamıdır. ±3 gün dışındaki fatura düşük puanla yine önerilir; ödemeler çoğu zaman vadede yapılmaz.
5. **Hiçbir öneri kendiliğinden uygulanmaz.** Onay yetkisi olmayan kullanıcının kaydı taslak kalır.
6. Hareket kilitlenerek işlenir ve bir kez eşleşir; bir fiş aynı banka hesabında tek harekete bağlanır. Fişin tutarı hareketle aynı değilse bağı veritabanı tetikleyicisi reddeder.
7. Hareketin durumu saklanmaz, `bank_line_states` görünümünden okunur. Fişin ters kaydı alınırsa hareket kendiliğinden yeniden açılır.
8. Eşleştirme kaldırılınca var olan fişle bağ çözülür; bu ekrandan oluşturulmuş taslak silinir, onaylı fişin ters kaydı yazılır.

### Kurallar

9. Kural, açıklamada geçen metni hesaba ve KDV'ye bağlar. Kendiliğinden çalışmaz ve yalnızca **taslak** oluşturur.
10. Uygulama, önizlemede görülen hareketlerin kimliklerini ister. O arada biri değiştiyse hiçbir şey yazılmaz (`RULE_PREVIEW_STALE`). Bir seferde en fazla 200 hareket işlenir.
11. Geri alma hâlâ taslak olan kayıtları siler; onaylanmış fişe dokunmaz.

### E-posta ile belge toplama

12. Adres `fatura+{anahtar}{imza}@alan` biçimindedir; imzası tutmayan adres veritabanına sorulmaz. Yenilenen adres eskisini kapatır. Adres denetim izine ve veri paketine yazılmaz.
13. Webhook gövdesi sağlayıcıdan bağımsızdır: `HMAC-SHA256(zaman damgası + "." + gövde)`, 5 dakika geçerlilik, `messageId` ile tekillik. Seçilecek posta servisi bu biçime çevrilir.
14. Ekler yüklemeyle aynı denetimden geçer: gerçek dosya türü, 15 MB, kota, mükerrer içerik. 10 KB'tan küçük görseller (imza logoları) alınmaz. Sonuç OCR kuyruğuna gider; onayı yine kullanıcı verir. Şirket başına saatte 60 e-posta işlenir.
15. Gönderen adresi doğrulanmış sayılmaz; ekranda yalnızca bilgi olarak gösterilir.

### e-Fatura ve e-Arşiv

16. Entegratör `EInvoiceProviderInterface` arkasındadır. Bugün `disabled` (varsayılan) ve hiçbir yere belge göndermeyen `fake` vardır; `fake` production'da başlamaz.
17. Gönderim kaydı önce yazılır, kimliği ETTN'dir. Yanıt kaybolursa aynı ETTN ile yeniden gönderilir. Reddedilen fatura yeni ETTN alır.
18. Sonuç yalnızca imzalı bildirimle değişir; tekrarlanan veya geç gelen bildirim kesinleşmiş durumu bozmaz.
19. Arayüzde e-Fatura ekranı ve "resmî gönderim" ifadesi yoktur. `[UZMAN ONAYI]`

## Sonuçlar

- **Olumlu:** Çift kayıt; parmak izi, satır kilidi ve veritabanı kısıtlarıyla engellenir. Her otomatik adım önceden görülür ve geri alınır.
- **Olumsuz:** Bir harekete tek fiş bağlanır. Tek havaleyle ödenen birden çok fatura için ekranda "Cariye işle" seçilir, dağıtım belgeden yapılır (API birden çok faturayı destekler).
- **Olumsuz:** Eski `.xls` biçimi okunmaz.
- **Açık — banka dosyaları:** Ayrıştırıcılar uydurma örneklerle denendi. Pilot öncesi her bankanın gerçek dosyasıyla doğrulanmalıdır.
- **Açık — posta servisi:** Alan adı, MX kaydı ve sağlayıcı seçilmedi. Webhook gövdesi 25 MB'a kadar belleğe alınır; canlıda ters vekil sunucuda hız sınırı konmalıdır (Faz 12).
- **Açık — entegratör:** Sağlayıcı seçimi, UBL-TR çevirisi, tevkifat ve kuruş yuvarlama teyidi sözleşmeden sonra yapılır. `[UZMAN ONAYI]`
