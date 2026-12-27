# ADR-007: Yevmiye, Dönem, Kasa/Banka ve Çek Uygulama Kararları

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 5

## Bağlam

ADR-003 defterin ilkelerini belirledi. Faz 5'te bu ilkelerin veritabanında nasıl uygulanacağı, kasa/banka hesaplarının hesap planına nasıl bağlanacağı ve çek işlemlerinin hangi fişleri üreteceği kararlaştırıldı.

## Karar

### Yevmiye

1. **Onay tek kapıdır.** Fiş her zaman `DRAFT` eklenir; onay bir `UPDATE`'tir. Tetikleyici dengeyi, satır kurlarını, kasa para birimini, ters kaydı ve dönemi denetler; ardından `entry_no`, `fiscal_year` ve `posted_at` değerlerini verir, kasa bakiyelerini günceller. Sayaç ve bakiye başka yolla değiştirilemez.
2. **Dengesiz taslak da yazılamaz.** ADR-003 dengeyi onayda zorunlu tutuyordu. Kabul kriteri "hiçbir kayıt" dediği için servis isteği, ertelenmiş kısıt tetikleyicisi de commit'i reddeder.
3. **Kayıt yapılabilen hesap:** açık olan ve alt hesabı bulunmayan hesaptır. Ters kayıt bu denetimden muaftır; sonradan kapanan hesaptaki hata da düzeltilebilir.
4. **Cari kart** yalnızca alacak/borç hesaplarında kullanılır, 120 ve 320'de zorunludur. Cari bakiye `journal_lines` toplamıdır ve ana para birimindedir.
5. **Kur:** Satırda kur verilmezse fiş tarihindeki veya en fazla 10 gün önceki kayıtlı kur kullanılır; yoksa işlem reddedilir. Elle yazılan kur `MANUAL` olarak saklanır.

### Mali dönem

6. **Yıl kapatma** 12 aya uygulanır ve kilitli ayları atlar. Bitmemiş ay kilitlenemez; kilit geri açılamaz. `SOFT_CLOSED` döneme kayıt gerekçesi fişte ve denetim izinde saklanır.

### Kasa, banka ve POS

7. **Her kaydın kendi alt hesabı vardır:** kasa `100.nn`, banka `102.nn`, POS `108.nn`. Ana hesaplara doğrudan kayıt yapılamaz; bakiye ile defter toplamı bu sayede bire bir karşılaştırılır. API ikisini de döner, ekran fark varsa uyarır.
8. **Virman** tek fiştir. Para birimleri farklıysa geçen tutar da girilir; ana para birimi farkı 646 (kâr) veya 656 (zarar) hesabına yazılır.

### Çek ve senet

9. **Her işlem bir fiş üretir** ve `cheque_movements` tablosuna yazılır. Durum, fiş onaylanınca değişir; fişin ters kaydı önceki duruma döndürür. Yalnızca son işlem geri alınabilir.

| İşlem | Borç | Alacak |
|---|---|---|
| Alınan çek / senet | 101 / 121 | 120 |
| Tahsil | Kasa/banka | 101 / 121 |
| Ciro | 320 (ciro edilen) | 101 / 121 |
| Portföyden iade veya karşılıksız | 120 | 101 / 121 |
| Ciro sonrası karşılıksız | 120 | 320 (ciro edilen) |
| Verilen çek / senet | 320 | 103 / 321 |
| Ödeme | 103 / 321 | Kasa/banka |
| Verilenin iadesi veya karşılıksızı | 103 / 321 | 320 |

10. Portföy hesabı kayıt günündeki kurla kapanır; kur farkı 646/656'ya gider.
11. **`FINANCE_STAFF`** virman ve çek işlemi girebilir, ancak fiş `journal.post` yetkilisi onaylayana kadar taslak kalır. Bu taslak elle düzenlenmez; silinip yeniden girilir.

## Alternatifler ve Neden Elendikleri

- **Bütün bankaları tek 102 hesabında tutmak:** Bakiye ile hesap toplamı hesap bazında karşılaştırılamaz.
- **Bakiyeyi serviste güncellemek:** Doğrudan SQL ile onaylanan fiş bakiyeyi bozar.
- **Çek durumunu fişten bağımsız değiştirmek:** Portföy ile defter birbirinden kopar.

## Sonuçlar ve Riskler

- **Olumlu:** Denge, değişmezlik, dönem ve bakiye kuralları uygulama hatasına karşı veritabanında da korunur.
- **Eksi bakiye:** Kasa ve banka eksiye düşebilir; sistem engellemez.
- **Ertelendi:** Dönem sonu kur değerlemesi. Dövizi sıfır, ana para birimi karşılığı dolu satır henüz desteklenmez.
- **Kapsam dışı:** Tahsilat ve ödeme formları Faz 6'dadır; o zamana kadar fişle girilir.
- **`[UZMAN ONAYI]`:** Cari kart isteyen hesaplar, POS'un 108'de izlenmesi, 646/656 kullanımı, karşılıksız çekin 120'ye dönmesi, boşluksuz fiş numarası ve kilitli dönemin açık dönemde düzeltilmesi.
