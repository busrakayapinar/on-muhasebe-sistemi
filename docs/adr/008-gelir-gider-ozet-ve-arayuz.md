# ADR-008: Gelir/Gider, Eşleştirme, Özet ve Arayüz Kararları

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 6

## Bağlam

Faz 6'da günlük kayıt ekranları, cari ekstre, vade takibi, toplu aktarma ve özet ekranı eklendi; arayüz yenilendi. Belgelerin deftere nasıl bağlanacağı, tahsilatın faturayı nasıl kapatacağı ve özetin nasıl güncel kalacağı kararlaştırıldı.

## Karar

### Belge ve yevmiye

1. **Her belge tek fiş üretir** ve aynı transaction'da yazılır. Tutarları sunucu hesaplar; ekrandaki hesap aynı ortak işlevi kullanır.

| Belge | Borç | Alacak |
|---|---|---|
| Gelir | 120; peşinse aynı fişte kasa/banka ile kapanır. Cari yoksa doğrudan kasa/banka | Gelir hesabı, 391 |
| Gider | Gider veya stok hesabı, 191 | 320; peşinse aynı fişte kasa/banka ile kapanır. Cari yoksa doğrudan kasa/banka |

2. **Belgenin durumu saklanmaz.** Taslak, onaylı ve ters kayıtlı durumu fişten; kalan tutar geçerli eşleştirmelerden okunur (`document_states`). İki yerde tutulan durum birbirinden kopamaz.
3. **Mükerrer belge:** Aynı caride ve aynı yönde fatura numarası tekrar edemez; fişte denetim yoktur. Ters kaydı alınan belgenin numarası yeniden kullanılabilir.
4. **KDV'siz satır** gerekçe ister. Oran belge tarihine göre seçilir. **Tevkifat ve stopaj bu fazda yoktur** (kullanıcı kararı); tablolar o kolonlar olmadan kuruldu.
5. **Dövizli belge** belge günündeki kurla yazılır. Satırların tek tek çevrilmesinden kalan kuruş farkı 646/656'ya yazılır.

### Tahsilat, ödeme ve eşleştirme

6. **Eşleştirme ayrı tablodadır** (`payment_allocations`) ve bir belgeyi bir fişe bağlar. Bu yüzden çek, avans ve elle girilmiş fiş de fatura kapatabilir. Sınırları veritabanı tetikleyicisi, belgeyi kilitleyerek denetler.
7. **Taslak tahsilat da tutarı ayırır;** aynı fatura onay beklerken ikinci kez kapatılamaz.
8. **Ters kayıt eşleştirmeyi kendiliğinden geçersiz kılar.** Karşılıksız veya iade çıkan çek de faturayı yeniden açar. Bu işlem geri alınırsa eşleştirme geri gelir; fatura o arada başka yolla kapandıysa reddedilir.
9. **Eşleştirilmiş belgenin ters kaydı alınamaz;** önce eşleştirme kaldırılır.
10. **Kur farkı:** Tahsilat sırasında eşleşen kısım cari hesabı faturanın kuruyla kapatır, fark 646/656'ya yazılır. Sonradan yapılan eşleştirme fiş üretmez, kur farkı da yazmaz.

### Toplu aktarma

11. **Sunucu dosyayı saklamaz.** Dosya okunur, satırları tarayıcıya döner; kullanıcı onaylayınca satırlar yeniden denetlenip yazılır.
12. **Ya hepsi ya hiçbiri:** Kayıt tek transaction'dır. Bu yüzden BullMQ kullanılmadı ve dosya **500 kayıt ve 2 MB** ile sınırlandı. Şirketin sayaç kilidi yalnızca sondaki onay adımında tutulur.
13. Tarih ve tutar tahmin edilmez; ilk sayı her zaman gündür, belirsiz tutar satır numarasıyla reddedilir.

### Özet ekranı

14. **Önbellek sürümlüdür.** Redis anahtarı şirketin onaylı fiş sayısını taşır. Yeni onay ve ters kayıt sayıyı değiştirdiği için eski özet bir daha okunmaz; silme adımı unutulamaz. Redis kapalıysa özet doğrudan hesaplanır.
15. **Nakit giriş ve çıkışı** fiş başına nettir; hesaplar arası virman sayılmaz.
16. Önceki ay sıfır veya eksiyse yüzde gösterilmez.

### Ekstre çıktısı

17. PDF ve Excel istek anında üretilir, saklanmaz ve denetim izine yazılır. Dosya adında cari adı bulunmaz. Çıktıda "resmî defter yerine geçmez" notu vardır.

### Arayüz

18. **Marka:** yükselen çubuklar logosu, çivit mavisi `#3538CD`, Inter yazı tipi (kullanıcı seçimi). Renkler `globals.css` içindeki değişkenlerdedir; WCAG AA kontrastını `contrast.test.ts` denetler.
19. **Grafikte yeşil-kırmızı kullanılmaz;** renk körlüğünde ayırt edilemez. Gelir mavi, gider turuncudur. Aynı veri tablo olarak da açılır. Çizim için ek kütüphane yoktur.
20. **Tek menü tanımı** (`company-nav.ts`) masaüstünde yan menüyü, mobilde açılır menüyü çizer.
21. **Açılış sayfası** derlemede üretilir ve API'ye bağlı değildir. Oturum denetimi tarayıcıda yapılır.

## Alternatifler ve Neden Elendikleri

- **Belgede durum ve kalan tutar kolonu:** Çek, ters kayıt ve onay yollarının hepsinin güncellemesi gerekirdi.
- **Eşleştirmeyi cari hareket satırına yazmak:** Onaylı satır değiştirilemez.
- **Hatasız satırları yazıp hatalıları atlamak:** Kabul kriterine aykırıdır ve yarım kalan dosya bırakır.
- **Grafik kütüphanesi:** İki serilik tek grafik için gereksiz yük.

## Sonuçlar ve Riskler

- **Olumlu:** Cari, kasa, vade ve özet aynı fişlerden okunur; ekranlar birbirinden farklı sonuç gösteremez.
- **Eşleştirilmemiş avans:** Vadesi geçmiş alacak toplamı cari bakiyeden büyük olabilir. Özet ekranı bunu açıklar.
- **Ertelendi:** Tevkifat ve stopaj, iade faturası, belge başına birden çok peşin ödeme, 500 kayıttan büyük aktarma.
- **`[UZMAN ONAYI]`:** Peşin belgenin de cari hesaptan geçmesi, sonradan eşleştirmede kur farkı yazılmaması, belgedeki kuruş farkının 646/656'ya yazılması ve gelir-gider toplamının yıl sonu kapanış fişini ayırmaması.
