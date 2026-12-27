# ADR-012: Abonelik, Platform Paneli ve Destek Erişimi

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 10

## Bağlam

Ürünün planlara göre satılması, kotaların uygulanması ve platformun yönetilmesi gerekiyor. Bunların hiçbiri müşterinin finansal verisini varsayılan olarak açmamalı.

## Karar

### Plan ve kota

1. Üç plan vardır: Starter (1 şirket, 2 kullanıcı, ayda 50 belge, 1 GB), Pro (5, 10, 500, 10 GB), AccountantOffice (50, 30, 3000, 100 GB). Sınırlar `plans` tablosundadır; platform yöneticisi değiştirebilir.
2. Yeni ve mevcut hesaplar 30 günlük Pro denemesiyle başlar. Süre bitince **Starter sınırları** uygulanır; veri silinmez, okuma ve elle kayıt kapanmaz. Yenilenen abonelikte geciken bildirim için 3 gün beklenir.
3. **Kesin sayım**, abonelik satırı `FOR UPDATE` ile kilitliyken eklemeyle aynı transaction'da yapılır (`QuotaService.reserve`). `UsageQuotaGuard` yalnızca belge yüklemeden önce uyaran ön denetimdir.
4. Bekleyen davetler kullanıcı sayılır. Belge hakkı, dosya doğrulanınca düşer; yeniden okutma ikinci kez düşmez. Ay, Türkiye saatine göredir.

### Ödeme

5. Sağlayıcı `BillingProvider` arayüzünün arkasındadır: `iyzico`, yerel deneme için `fake` (production'da başlamaz) ve `disabled` (varsayılan). Kart bilgisi uygulamadan geçmez; fatura kişisi bilgisi sağlayıcıya iletilir, saklanmaz ve loglanmaz.
6. **Hak yalnızca imzalı bildirimle verilir.** Formun tamamlanması veya tarayıcının geri dönmesi süre açmaz.
7. Olay `sağlayıcı + tür + sipariş`, ödeme `sağlayıcı + sipariş` ile benzersizdir. iyzico'nun `iyziReferenceCode` alanı imzaya girmediği için ayırt edici olarak kullanılmaz.
8. Aynı planın ödemesi süreyi dönem sonundan uzatır. Farklı planda yeni süre bugün başlar; kalan günler aktarılmaz ve ekran bunu söyler. Geçerli olmayan aboneliğe gelen ödeme süresiz saklanır ve loglanır; iade elle değerlendirilir.
9. İptal, ödenmiş sürenin sonunda geçerli olur. Sağlayıcı iptali reddederse uygulamada da iptal edilmez.

### Platform paneli

10. `/admin` normal oturuma ek olarak yeni bir TOTP kodu ister; kurtarma kodu geçmez. 15 dakika işlem yapılmazsa kilitlenir. Süreyi sunucu denetler, ekran da veriyi aynı sürede gizler.
11. Panelin okuduğu tablolar RLS ile sınırlıdır: hesap, abonelik, kullanım sayacı ve destek talebi. Şirket, defter, cari ve belge tablolarına platform bağlamında hiçbir politika yoktur. Bağlam, `app.platform_scope` ile kullanıcının gerçekten yönetici olmasını birlikte ister.
12. Hata oranı Redis'te saatlik sayaçlardan gelir; kişi, hesap veya adres taşımaz.

### Destek erişimi (break-glass)

13. Tek yol: hesap sahibi talep açar → yönetici gerekçesiyle erişim ister → sahip 30, 60 veya 120 dakika onaylar. **Onaysız "acil kayıt" yolu kaldırıldı.** Aynı kurallar veritabanı tetikleyicisi ve kısıtlarında da vardır.
14. Erişim tek şirkete ve salt okunur rapor, defter ve belgelere açılır. Dışa aktarma, asistan, kullanıcılar ve abonelik kapalıdır. Yönetici kendi talebini onaylayamaz.
15. Onay, süre, hesabın durumu ve panel oturumu **her istekte** veritabanından okunur. Sahip sonlandırınca erişim bir sonraki istekte biter.
16. Her görüntüleme, yanıttan önce hesabın `audit_logs` kaydına yazılır; yazılamazsa veri de dönmez. Sahip bu geçmişi ekranda görür.

### Veri paketi

17. Hesap sahibi bütün veriyi tek ZIP olarak ister: tablolar JSON (tam hassasiyet) ve Excel, belgeler özgün hâliyle. Şirket başına `REPEATABLE READ` anlık görüntüsünden, akış hâlinde yazılır. Dosya 7 gün sonra silinir. İptal edilmiş abonelikte de açıktır.
18. Parola özeti, MFA sırrı, bağlantı özeti, depo anahtarı ve IP özeti pakete girmez. `tenant_id` taşıyan yeni bir tablo listeye eklenmez veya bilerek dışlanmazsa entegrasyon testi kırılır.

## Sonuçlar

- **Olumlu:** Eşzamanlı istek kotayı, tekrarlanan bildirim süreyi aşamaz. Müşteri, verisine kimin ne zaman baktığını görür.
- **Olumsuz:** Hesap sahibine ulaşılamıyorsa destek ekibi veriyi göremez. Plan değiştirmek için önce iptal gerekir.
- **Açık — iyzico:** Adaptör belgelere göre yazıldı ve imzaları birim testlidir, ancak gerçek sandbox'ta denenmedi. Üye iş yeri hesabı, anahtarlar, fiyatlar ve iyzico plan kodları gerekir.
- **Açık — fatura:** Abonelik ödemesi için resmî fatura kesilmez; yalnızca ödeme kaydı tutulur. `[UZMAN ONAYI]`
- **Açık — kayıp telefon ve kodlar (ADR-005):** Panelde MFA sıfırlama yoktur; destek ekibi tek başına bir hesabı ele geçirebilmemelidir. Kimlik doğrulama adımları ve iki kişilik onay Faz 12'de, canlıya geçmeden belirlenmelidir.
