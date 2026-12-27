# ADR-009: Belge Yükleme, OCR ve İnsan Onayı

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 7

## Bağlam

Gider fişi ve faturaları yüklenip okunacak, kullanıcı onayıyla deftere yazılacak. OCR'ın nerede çalışacağı, dosyanın nasıl denetleneceği ve hata durumunda belgenin nasıl korunacağı kararlaştırıldı.

## Karar

### OCR

1. **OCR yereldir** (kullanıcı kararı). Tesseract ve sabit kurallar kendi worker'ımızda çalışır; belge hiçbir dış servise gönderilmez. Metin katmanı olan PDF, OCR yapılmadan doğrudan okunur.
2. **Belge metni yalnızca veridir.** Bu fazda dil modeli yoktur; metin sabit kalıplarla eşleştirilir. Belgeye gizlenmiş talimat bir alanın değeri olabilir, komut olamaz.
3. **Karekod ek kanıttır.** Yazıyla aynıysa güveni artırır, çelişiyorsa düşürür; tek başına belirleyici değildir.
4. **Güven skoru** alan başınadır. Ara toplam + KDV genel toplamı tutmuyorsa toplamların güveni düşer. 0,85 altındaki her alan belgeyi "Kontrol gerekli" yapar.

### Yükleme ve depolama

5. Tarayıcı dosyayı 5 dakikalık imzalı adresle doğrudan özel depoya yükler. Boyut ve tür imzaya girer.
6. **API içeriği kendisi denetler:** boyut (15 MB), ilk baytlar ve SHA-256. Ardından dosyayı kalıcı yola kendisi yazar; hâlâ geçerli olan yükleme adresiyle denetlenmiş içerik değiştirilemez. Sayfa sınırını (10) worker denetler; aşan belge elle girilir.
7. **Virüs taraması yoktur** (kullanıcı kararı). Dosya sunucuda çalıştırılmaz; worker salt okunur, yetkisiz ve bellek sınırlı bir konteynerdedir. PDF önizlemesi tarayıcıda tuvale çizilir.
8. **Belge kendiliğinden silinmez.** Saklama süresi `[UZMAN ONAYI]` bekler; uygulama rolünün silme yetkisi yoktur.

### Kuyruk

9. API `ocr-read` kuyruğuna iş bırakır, worker sonucu `ocr-result` kuyruğuna koyar. **Worker veritabanına bağlanmaz;** sonucu API şemayla denetleyip RLS kapsamında yazar.
10. **Belge kaybolmaz.** Worker hatası, bozuk sonuç, kapalı kuyruk ve 5 dakikalık süre aşımı belgeyi "Elle girilecek" kuyruğuna düşürür. Süre aşımı okurken hesaplanır; ayrı bir temizlik işine bağlı değildir.
11. Yeniden okutma yeni deneme numarası alır. Eski denemenin geç gelen sonucu ve kullanıcının elle işlediği belgeye gelen sonuç yok sayılır.

### İnceleme ve onay

12. Defter kaydını oluşturan tek yol **"Onayla ve Kaydet"**tir ve Faz 6'nın belge servisini kullanır (ADR-008). Ön muhasebe personeli yükler ve düzeltir, onaylayamaz.
13. OCR'ın ilk sonucu ve düzeltme geçmişi veritabanı tetikleyicisiyle korunur. Denetim izine alan adları yazılır, değerler yazılmaz.
14. **Mükerrer uyarısı yalnızca aynı şirkette aranır:** aynı dosya (SHA-256) veya aynı satıcı, belge no ve toplam. Uyarı onayla geçilebilir; aynı caride aynı fatura numarası ADR-008'e göre yine reddedilir. Başka mükellefin belgesi bildirilmez.
15. Belgede yazan toplam hesaplanandan farklıysa kullanıcı farkı ayrıca onaylar.
16. **Tevkifatlı belge kaydedilemez;** uyarı verilir (ADR-008, madde 4).

## Alternatifler ve Neden Elendikleri

- **Bulut OCR veya dil modeli:** Daha isabetli olabilir ama belge ve VKN dışarı çıkar. Worker'ın sonuç sözleşmesi değişmeden sonra eklenebilir.
- **Dosyayı API üzerinden yüklemek:** Büyük dosyalar API'yi meşgul eder.
- **Worker'ın veritabanına yazması:** RLS ve iş kuralları iki dilde yazılmak zorunda kalırdı.
- **Tarayıcının PDF görüntüleyicisi:** Döndürme ve yakınlaştırma ortak çalışmaz.

## Sonuçlar ve Riskler

- **Olumlu:** Belge sistemden çıkmaz; OCR kapalıyken de elle giriş sürer.
- **İsabet sınırı:** Kurallar uydurma örneklerle denendi. Gerçek fiş fotoğrafı, el yazısı ve soluk termal kâğıtta sonuç düşük olabilir; PRD'deki %80 hedefi pilot belgelerle ölçülmelidir.
- **Kapsam:** Yalnızca gider belgesi okunur. Satıcı numarası şirketin kendisine aitse uyarı verilir.
- **Production deposu:** CORS yalnızca web adresine PUT ve GET izni vermelidir. `uploads/` altında yarım kalan nesneler için depo tarafında kısa süreli temizleme kuralı önerilir.
- **Ertelendi:** Tevkifat, satış faturası okuma, belge kotası (Faz 10).
- **`[UZMAN ONAYI]`:** Belge saklama süresi ve taranmış belgenin aslının yerine geçip geçmediği.
