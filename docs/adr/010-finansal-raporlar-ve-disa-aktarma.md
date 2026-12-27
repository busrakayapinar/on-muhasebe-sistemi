# ADR-010: Finansal Raporlar ve Dışa Aktarma

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 8

## Bağlam

Mali müşavir ve yöneticiler için defterle örtüşen raporlar, bunların Excel/PDF çıktısı ve e-Defter alanlarına yakın bir hazırlık taslağı gerekiyor.

## Karar

### Raporlar

1. **Tek biçim:** Her rapor başlık, zorunlu bilgiler (şirket, aralık, para birimi, süzgeç, veri anı) ve tablolardan oluşur. Ekran, PDF ve Excel aynı veriden çizilir. Etiketler bu yüzden web sözlüğünde değil, API'dedir (`report.text.ts`).
2. **Tek veri anı:** Bir raporun bütün sorguları salt okunur `REPEATABLE READ` transaction içinde çalışır; araya giren fiş tabloları birbirinden ayıramaz.
3. Toplam satırı elle verilmez, işaret edilen satırlardan hesaplanır. Excel formülü aynı işaretten yazılır.
4. **Nakit akışı** özet ekranıyla aynı kuralı kullanır: giriş ve çıkış fiş başına nettir, virman sayılmaz. Yalnızca kasa/banka/POS olarak tanımlı hesapları kapsar.
5. **Yaşlandırma** seçilen günün durumudur. 0-30 gün, vadesi o gün dolanı da içerir; vadesi gelmemiş tutar ayrı sütundadır. Mutabakat tablosu açık belgeleri carinin defter bakiyesine bağlar. Karşılıksız veya iade çek, geçmiş güne bakılsa da bugünkü durumuyla değerlendirilir.
6. **Tedarikçi harcaması:** Gider satırı cari taşımaz; fişte tek cari varsa o sayılır.
7. **KDV ön kontrol** 391/191 hareketini ve 190'ın dönem başı bakiyesini kullanır. Yalnızca KDV hesapları ve 360'tan oluşan, 391'i borçlandıran veya 191'i alacaklandıran fiş mahsup sayılır ve dışarıda kalır. `[UZMAN ONAYI]`
8. Gelir-gider, harcama, KDV ve yevmiye taslağı `report.performance` ister; finans personeli göremez (RBAC_MATRIX Not 2).

### Dosyalar

9. **Bütün rapor dosyaları kuyrukta üretilir**; aralığa göre iki ayrı yol yoktur. Aynı anda tek dosya üretilir. Cari ekstre eskisi gibi anında iner (ADR-008).
10. İş yalnızca kimlik taşır; süzgeçler `report_snapshots` satırından RLS kapsamında okunur. 10 dakikada bitmeyen iş "üretilemedi" görünür.
11. Dosya özel depoda saklanır. Sonuçlanan kayıt değiştirilemez, uygulama rolü silemez. Saklama süresi `[UZMAN ONAYI]` bekler.
12. **Her indirme** önce denetim izine yazılır, sonra 5 dakikalık adres verilir. Bu uçta idempotency yoktur: tekrar yanıtı kaydı atlatırdı.
13. **Logo:** PDF başlığında ürün logosu ve şirket unvanı yer alır. Şirketin kendi logosunu yüklemesi sonraya bırakıldı.

### Yevmiye hazırlık taslağı

14. CSV ve XML **kendi taslak şemamızdır**, GİB'in imzalı XBRL-GL dosyası değildir; XML'de `official="false"` yazar. Belge türü kodları kılavuza yaklaşık karşılıktır `[UZMAN ONAYI]`. Madde numarası onay sırasını izler, tarih sırasını değil.
15. Taslak 20.000 satırla sınırlıdır.

## Sonuçlar

- **Olumlu:** Ekran ve dosya aynı sayıyı gösterir; mutabakat testle korunur.
- **Olumsuz:** Küçük raporlar da birkaç saniye kuyrukta bekler. Dosyalar birikir.
