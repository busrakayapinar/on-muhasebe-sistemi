# ADR-011: Yazılı ve Sesli Finans Asistanı

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 9

## Bağlam

Kullanıcı finans sorusunu yazarak veya konuşarak sormak istiyor. Yanıt Raporlar ekranıyla aynı olmalı, asistan SQL üretememeli, soru ve ses dışarı çıkmamalı.

## Karar

### Soruyu anlama

1. **Dil modeli yok:** Soru yerel kurallarla beş izinli niyete çevrilir (`question.parser.ts`). Çıktı Zod ile doğrulanır; istemciden dönen niyet de aynı şemadan geçer.
2. **Tahmin yok:** Dönem, cari, kategori veya konu belirsizse asistan soru sorar ve çalıştırılabilir seçenekler sunar. Kullanmadığı sözcükleri yanıtta bildirir.
3. Kayıt değiştirme, başka şirket ve SQL/talimat denemeleri kurallar başlamadan reddedilir. Ret, denetim izine **yalnızca nedeniyle** yazılır; soru metni saklanmaz. Bu süzgeç kolaylıktır: asıl güvence, asistanın beş niyet dışında yapabileceği bir şey olmamasıdır.

### Yanıt

4. **Tek hesap:** Rakam, Raporlar, Vade takibi ve cari ekstre servislerinden okunur; asistanın kendi hesabı yoktur. Eşitlik entegrasyon testiyle korunur.
5. `modules/assistant` veritabanı katmanını içe aktaramaz (ESLint kuralı). Yanıtlar `AnswerService` (reporting) üzerinden gelir.
6. **Çift yetki:** Guard'dan sonra `AnswerService` üyeliği, şirketi ve rolü veritabanından yeniden okur. Finans personeli gelir-gider ve KDV yanıtı alamaz.
7. Kaynak listesi en çok 100 kayıt gösterir; adet ve toplam bütün kayıtları kapsar. KDV mahsup fişleri raporda olduğu gibi listede de yoktur.
8. Yeni tablo yoktur; konuşma yalnızca açık sayfada durur.

### Ses

9. **Yerel Whisper** (`services/stt-worker`, faster-whisper `small`): Model görüntüye sabit sürüm ve özetle gömülür. Ses diske yazılmaz; kapsayıcı salt okunurdur. Kayıt 30 saniye ve 2 MB ile sınırlıdır.
10. `onnxruntime` varsayılan olarak Microsoft'a kullanım verisi gönderir. `ORT_DISABLE_TELEMETRY=1` ile kapatıldı; kapsayıcı ayrıca dış alan adı çözemez.
11. Serviste kimlik doğrulama yoktur; yalnızca iç ağdan erişilmelidir. Yerelde `127.0.0.1`'e bağlıdır.
12. **Sesli okuma** yalnızca cihazda yüklü seslerle yapılır. Tarayıcının bulut sesleri metni dışarı gönderdiği için kullanılmaz; yerel ses yoksa düğme görünmez.

## Sonuçlar

- **Olumlu:** Soru, ses ve tutarlar sistemden çıkmaz; soru başına ücret yoktur; aynı soru aynı yanıtı verir.
- **Olumsuz:** Alışılmadık cümleler netleştirme sorusuna düşer; yeni kalıp için kural yazmak gerekir. Ses servisi yaklaşık 700 MB bellek kullanır ve gürültüde yanlış duyabilir; duyulan metin bu yüzden ekranda gösterilir.
