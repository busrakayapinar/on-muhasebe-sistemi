# ADR-003: Çift Taraflı Kayıt ve Değişmez Defter

- **Tarih:** 2026-12-23
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 1 (uygulama: Faz 5)

## Bağlam

Kasa, banka, cari ve rapor bakiyeleri aynı gerçeğe dayanmalı; geçmiş kayıtlar sonradan fark edilmeden değiştirilememelidir. Yalnızca "gelir/gider" satırı tutan ve bakiyeyi güncelleyen bir model, tutarsızlığı ve geçmişe müdahaleyi tespit edemez.

## Karar

### 1. Tek doğruluk kaynağı yevmiyedir

- Her finansal hareket `journal_entries` ve en az iki `journal_lines` satırı üretir.
- Kullanıcı basit "tahsilat" veya "gider" formu görür; dengeli fişi sistem oluşturur.
- `treasury_accounts.current_balance` türetilmiş bir özettir. Fiş onayıyla aynı transaction'da güncellenir, düzenli olarak yevmiyeden yeniden hesaplanıp karşılaştırılır.

### 2. Denge

- Onay anında `SUM(base_debit) = SUM(base_credit)` zorunludur.
- Fişteki tüm satırlar aynı para birimindeyse `SUM(debit) = SUM(credit)` de zorunludur. Karma para birimli fişte farklı birimler toplanamayacağı için ana para birimi esas alınır.
- Bir satırda borç veya alacaktan yalnızca biri sıfırdan büyük olur; negatif tutar yoktur (`CHECK`).
- Tolerans yoktur. Kur veya kuruş farkı açık bir satırla kaydedilir.
- Denge hem serviste hem onay anında çalışan DB trigger'ında kontrol edilir.

### 3. Yaşam döngüsü

| Durum | Düzenleme | Silme | Bakiyeye etkisi |
|---|---|---|---|
| `DRAFT` | Evet | Evet | Yok |
| `POSTED` | Hayır | Hayır | Var |

- `entry_no` onay anında, şirket ve mali yıl bazında kilitli sayaçtan verilir. PostgreSQL `SEQUENCE` geri alınan işlemlerde boşluk bıraktığı için kullanılmaz. Boşluksuz numaranın yasal gerekliliği `[UZMAN ONAYI]`.
- `POSTED` fiş ve satırlarına `UPDATE`/`DELETE`, ayrıca onaylı fişe satır ekleme DB trigger'ı ile reddedilir.

### 4. Ters kayıt

- Ters kayıt yeni bir `POSTED` fiştir; satırların borç ve alacağı yer değiştirir, orijinal kur korunur ve `reversal_of_id` orijinali gösterir.
- `reversal_of_id` için kısmi benzersiz indeks, bir fişin ikinci kez ters çevrilmesini engeller. Ters kaydın ters kaydı alınmaz; gerekirse yeni fiş girilir.
- `REVERSED` veritabanında saklanmaz. Orijinal satır `POSTED` kalır; API, ona bağlı ters kayıt varsa durumu `REVERSED` olarak gösterir. Böylece "onaylı kayıt asla güncellenmez" kuralı istisnasız uygulanır.

### 5. Dönem kilidi

- Dönemi `transaction_date` belirler.
- `OPEN`: kayıt serbest. `SOFT_CLOSED`: yalnızca `period.override` izni ve gerekçeyle. `LOCKED`: kimse kayıt atamaz.
- Kilitli dönemdeki hata, açık döneme atılan ters kayıtla düzeltilir. Bunun mevzuata uygunluğu `[UZMAN ONAYI]`.
- Onay işlemi dönem satırını paylaşımlı, dönem kapatma ise özel kilitle okur; kapanış anında kayıt sızmaz.

### 6. İzlenebilirlik

Onay, ters kayıt ve dönem değişikliği `audit_logs` kaydını aynı transaction'da yazar. Onay isteği `Idempotency-Key` ile korunur (bkz. [API_CONVENTIONS.md](../API_CONVENTIONS.md)).

## Alternatifler ve Neden Elendikleri

- **Tek taraflı gelir/gider kaydı:** Basittir, ancak denge denetimi ve mali müşavire uygun çıktı sağlamaz.
- **Düzenlenebilir kayıt + geçmiş tablosu:** Raporlar geriye dönük değişir; kullanıcı aynı dönem için farklı sonuç görür.
- **Tam event sourcing:** Aynı denetlenebilirliği verir, ancak MVP için projeksiyon ve sürümleme karmaşıklığı fazladır.
- **`POSTED → REVERSED` güncellemesine tek istisna tanımak:** Uygulanabilir; ancak trigger'da istisna açar ve değişmezlik kuralını zayıflatır.

## Sonuçlar ve Riskler

- **Olumlu:** Bakiyeler yeniden hesaplanabilir, geçmiş raporlar tekrar üretilebilir, denetim izi güçlüdür.
- **Risk — kullanıcı deneyimi:** "Düzelt" işlemi arka planda ters kayıt ve yeni fiş üretir; arayüz bunu açıkça anlatmalı.
- **Risk — sayaç çekişmesi:** Aynı şirkette yoğun onay sıraya girer; toplu import tek transaction'da numara bloğu almalı.
- **Risk — ayrıcalıklı erişim:** Tablo sahibi trigger'ı kapatabilir. Migration rolü uygulamada kullanılmamalı.
- **Doğrulama (Faz 5):** Dengesiz fiş, onaylı fişi doğrudan SQL ile değiştirme, çift ters kayıt, kilitli dönem, eşzamanlı onay/kapanış ve tekrar istek testleri.
