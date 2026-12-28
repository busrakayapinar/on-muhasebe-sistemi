# Ön Muhasebe Kullanım Kılavuzu

Bu kılavuz, programı ilk kez kullanacak işletme sahipleri, çalışanlar ve mali müşavirler içindir. Muhasebe bilmeniz gerekmez. Düğme ve bölüm adları ekranda göründüğü gibi **kalın** yazılmıştır.

Ekran görüntülerindeki kişi, şirket ve tutarların tamamı uydurmadır.

> **Bilmeniz gereken:** Bu program bir ön muhasebe ve takip aracıdır. Resmî defterin veya beyannamenin yerine geçmez. Vergiyle ilgili sonuçları mali müşavirinizle kontrol edin.

## İçindekiler

**Başlangıç**

1. [On dakikada ilk kullanım](#1-on-dakikada-ilk-kullanım)
2. [Temel kavramlar](#2-temel-kavramlar)
3. [Hesap açma ve giriş](#3-hesap-açma-ve-giriş)
4. [Şirket, kullanıcılar ve yetkiler](#4-şirket-kullanıcılar-ve-yetkiler)
5. [Ekranı tanıyın](#5-ekranı-tanıyın)

**Günlük işler**

6. [Cari kartlar ve ekstre](#6-cari-kartlar-ve-ekstre)
7. [Kasa ve banka](#7-kasa-ve-banka)
8. [Gelir ve gider girme](#8-gelir-ve-gider-girme)
9. [Tahsilat ve ödeme](#9-tahsilat-ve-ödeme)
10. [Fiş ve faturayı fotoğraftan okutma](#10-fiş-ve-faturayı-fotoğraftan-okutma)
11. [Çek ve senet](#11-çek-ve-senet)
12. [Vade takibi](#12-vade-takibi)
13. [Excel ile toplu aktarma](#13-excel-ile-toplu-aktarma)
14. [Banka mutabakatı ve kuralları](#14-banka-mutabakatı-ve-kuralları)

**Sonuçları görme**

15. [Raporlar](#15-raporlar)
16. [Asistana soru sorma](#16-asistana-soru-sorma)

**Muhasebe**

17. [Yevmiye ve onay](#17-yevmiye-ve-onay)
18. [Hesap planı](#18-hesap-planı)
19. [Vergi oranları ve döviz kurları](#19-vergi-oranları-ve-döviz-kurları)
20. [Dönem kapatma](#20-dönem-kapatma)

**Hesap yönetimi ve yardım**

21. [Abonelik, veri indirme ve destek](#21-abonelik-veri-indirme-ve-destek)
22. [Düzenli iş listesi](#22-düzenli-iş-listesi)
23. [Hata düzeltme ve sık sorulan sorular](#23-hata-düzeltme-ve-sık-sorulan-sorular)
24. [Programın yapmadıkları](#24-programın-yapmadıkları)
25. [Kurulum ve platform yönetimi](#25-kurulum-ve-platform-yönetimi)

---

## 1. On dakikada ilk kullanım

1. **Kayıt olun**, e-postanıza gelen bağlantıyı açın ve telefonunuzda doğrulamayı kurun ([Bölüm 3](#3-hesap-açma-ve-giriş)).
2. **Şirketler → Şirket ekle** ile şirketinizi oluşturun.
3. **Kasa ve banka → Hesap ekle** ile kasanızı ve banka hesabınızı tanımlayın.
4. **Cari kartlar → Cari kart ekle** ile ilk müşterinizi ve tedarikçinizi ekleyin.
5. **Gelir ve gider → Gelir ekle** ile ilk satış faturanızı girin.
6. Para geldiğinde **Tahsilat ve ödeme → Tahsilat al** deyin.
7. **Özet** ekranına dönün: kasa, alacak ve gelir güncellenmiştir.

Başka bir programdan geçiyorsanız eski bakiyelerinizi de taşımalısınız. Adımlar [açılış bakiyesi rehberindedir](runbooks/acilis-bakiyesi.md); açılış fişini mali müşavirinizle hazırlayın.

## 2. Temel kavramlar

| Kavram | Anlamı |
|---|---|
| **Cari kart** | Alışveriş yaptığınız müşteri veya tedarikçinin kaydı |
| **Bakiye** | Carinin size (artı) veya sizin cariye (eksi) olan borcunuz |
| **Vade** | Paranın ödenmesi gereken son gün |
| **Tahsilat / ödeme** | Size gelen / sizden çıkan para |
| **Fiş (yevmiye)** | Her işlemin muhasebe kaydı. Çoğunu program kendisi hazırlar |
| **Taslak** | Henüz onaylanmamış kayıt. Bakiyeleri ve raporları **değiştirmez** |
| **Onaylı** | Deftere işlenmiş kayıt. Değiştirilemez ve silinemez |
| **Ters kayıt** | Onaylı bir fişi iptal eden, borcu ve alacağı yer değiştirmiş yeni fiş |
| **Avans** | Henüz bir faturayla eşleşmemiş tahsilat veya ödeme |

**En sık karıştırılan nokta:** Fatura girmek para hareketi değildir. Satış faturası *alacak* oluşturur. Para gelince ayrıca tahsilat girilir. İkisi aynı anda olduysa faturada parayı alan hesabı seçmeniz yeterlidir ([Bölüm 8](#8-gelir-ve-gider-girme)).

## 3. Hesap açma ve giriş

<img src="kilavuz/giris.webp" alt="Giriş ekranı" width="640">

### Yeni hesap

1. Giriş ekranında **Kayıt olun** bağlantısına basın.
2. Adınızı, işletmenizin adını, e-postanızı ve parolanızı yazıp **Hesap oluştur** deyin. Parola en az 12 karakter olmalıdır; birkaç kelimelik bir cümle hem güçlü hem akılda kalıcıdır.
3. E-postanıza gelen bağlantıyı **24 saat içinde** açın, parolanızı yazın ve **Doğrula ve devam et** deyin.

### İki adımlı doğrulama

Hesap sahipleri için zorunludur, diğer kullanıcılara da önerilir. Parolanız çalınsa bile hesabınızı korur.

1. Telefonunuza Google Authenticator veya Microsoft Authenticator gibi bir doğrulama uygulaması kurun.
2. **Kuruluma başla** deyin ve ekrandaki QR kodu uygulamayla okutun.
3. Uygulamadaki 6 haneli kodu yazıp **Kurulumu tamamla** deyin.
4. Ekrana gelen **kurtarma kodlarını** güvenli bir yere kaydedin.

> Kurtarma kodları yalnızca bir kez gösterilir ve her biri bir kez çalışır. Telefonunuzla aynı yerde saklamayın.

### Giriş sorunları

| Durum | Ne yapmalı? |
|---|---|
| Parolamı unuttum | **Parolamı unuttum** deyin. Gelen bağlantı 30 dakika geçerlidir |
| Telefonum yanımda değil | Kod ekranında **Telefonum yanımda değil** deyip bir kurtarma kodu yazın |
| Telefonumu değiştireceğim | Eski telefon elinizdeyken **Güvenlik → Doğrulamayı kapat** deyin, yeni telefonda yeniden kurun |
| Telefonum da kodlarım da yok | Sistemi işleten kişiye başvurun. Bunun ekranda bir düğmesi yoktur |
| Çok fazla hatalı deneme | 15 dakika bekleyip yeniden deneyin |

**Güvenlik** sayfasında açık oturumlarınızı görür, tanımadığınız cihazı **Oturumu kapat** ile çıkarırsınız.

## 4. Şirket, kullanıcılar ve yetkiler

Bir hesabın altında birden çok şirket olabilir. Şirketlerin kayıtları birbirine karışmaz. Mali müşavirler her mükellefi ayrı şirket olarak ekleyebilir. Soldaki şirket kutusundan diğerine geçilir.

### Şirket ekleme

**Şirketler → Şirket ekle** deyin, unvanı ve isterseniz vergi bilgilerini yazıp **Şirketi kaydet** deyin. Hesap planı ve KDV oranları hazır gelir. Şirketi yalnızca hesap sahibi ekleyebilir.

### Çalışan davet etme

<img src="kilavuz/ayarlar.webp" alt="Şirket ayarları ve kişi davet etme" width="760">

1. Menüden **Şirket ayarları** bölümünü açın.
2. **Kişi davet et** altında e-postayı yazın, rolü seçin ve **Davet gönder** deyin.
3. Kişi e-postadaki bağlantıyla **7 gün içinde** daveti kabul eder.

Rolü sonradan aynı sayfadan değiştirebilir, **Çıkar** ile kişinin o şirkete erişimini kaldırabilirsiniz. Bir kişinin bütün şirketlere erişimini kesmek için **Kullanıcılar → Erişimi kapat** kullanılır. Yeni hesap sahibi de **Kullanıcılar** sayfasından davet edilir.

### Hangi rol ne yapabilir?

| İş | Hesap sahibi | Şirket yöneticisi | Muhasebeci | Finans personeli | Salt okunur denetçi |
|---|:-:|:-:|:-:|:-:|:-:|
| Kayıtları, bakiyeleri, vadeleri görme | ✓ | ✓ | ✓ | ✓ | ✓ |
| Gelir, gider, tahsilat, ödeme girme | ✓ | ✓ | ✓ | Taslak | – |
| Kayıt onaylama, ters kayıt | ✓ | ✓ | ✓ | – | – |
| Cari kart ekleme ve düzenleme | ✓ | ✓ | ✓ | ✓ | – |
| Belge yükleme, toplu aktarma, banka eşleştirme | ✓ | ✓ | ✓ | Taslak | – |
| Kasa ve banka hesabı açma, banka kuralı yazma | ✓ | ✓ | ✓ | – | – |
| Gelir-gider ve KDV raporları, dosya indirme | ✓ | ✓ | ✓ | – | ✓ |
| Vergi oranı, kur, alt hesap | ✓ | ✓ | ✓ | – | – |
| Dönem kapatma | ✓ | ✓ | ✓ | – | – |
| Kapalı döneme gerekçeyle kayıt, dönem kilitleme | ✓ | – | ✓ | – | – |
| Çalışan davet etme | ✓ | ✓ | – | – | – |
| Şirket ekleme, abonelik, veri paketi, destek onayı | ✓ | – | – | – | – |

"Taslak", kaydın girildiği ama yetkili biri onaylayana kadar bakiyeleri değiştirmediği anlamına gelir. Şirket yöneticisi başka bir şirket yöneticisi atayamaz; bunu hesap sahibi yapar.

## 5. Ekranı tanıyın

<img src="kilavuz/ozet.webp" alt="Özet ekranı" width="820">

Solda menü vardır; telefonda **Menüyü aç** düğmesiyle açılır. Menünün altında **Şirketler, Kullanıcılar, Abonelik, Destek, Güvenlik** ve **Çıkış yap** bulunur. Dili **Türkçe / English** düğmelerinden değiştirirsiniz.

**Özet** ekranında şunları görürsünüz:

- **Kasa ve banka toplamı:** şu andaki paranız.
- **Net nakit akışı:** seçili ayda giren paradan çıkan para düşülünce kalan.
- **Müşterilerden alacak** ve **Tedarikçilere borç:** altındaki kırmızı yazı vadesi geçmiş kısımdır.
- **Aylık gelir ve gider** grafiği. **Tablo olarak göster** aynı sayıları tabloya çevirir.
- **Harcama dağılımı** ile **Yaklaşan ve geçen vadeler**.

Üstteki turuncu kutu, onay bekleyen fiş olduğunu söyler. O fişler sayılara dahil değildir; **Fişleri aç** ile kontrol edin.

> Nakit akışı ile gelir-gider farkı aynı olmayabilir. Kestiğiniz fatura gelirdir ama parası henüz gelmemiş olabilir.

## 6. Cari kartlar ve ekstre

<img src="kilavuz/cari-kartlar.webp" alt="Cari kart listesi" width="820">

### Kart ekleme

**Cari kartlar → Cari kart ekle** deyin. Tür ve ad zorunludur. Şu alanlar da işinizi kolaylaştırır:

- **Ödeme vadesi (gün):** faturada vade yazmazsanız bu süre uygulanır. Peşin çalışıyorsanız 0 yazın.
- **Risk limiti:** o cariye tanıdığınız en yüksek açık tutar. Finans personeli bu alanı değiştiremez.
- **Etiketler:** "Toptan, İzmir" gibi sözcüklerle kartları sonradan kolayca bulursunuz.
- **VKN/TCKN ve IBAN:** belge okuma ve banka mutabakatında doğru carinin bulunmasına yardım eder.

Aynı kişi hem alıcı hem satıcıysa iki kart açmayın, türü **Müşteri ve tedarikçi** seçin. Artık çalışmadığınız kartı **Pasifleştir** ile gizleyin. **Kartı sil** yanlış açılmış, kullanılmamış kartlar içindir.

### Cari ekstre

<img src="kilavuz/ekstre.webp" alt="Cari hesap ekstresi" width="820">

Listede **Ekstre** bağlantısına basın ve tarih aralığını seçin. Üstteki cümle sonucu açıkça söyler: *"Dönem sonunda cari size borçlu"* gibi. **PDF indir** veya **Excel indir** ile dosyayı alıp mutabakat için karşı tarafa gönderebilirsiniz.

## 7. Kasa ve banka

<img src="kilavuz/kasa-banka.webp" alt="Kasa ve banka hesapları" width="820">

- **Hesap ekle:** tür olarak **Kasa**, **Banka** veya **POS** seçin. Her döviz için ayrı hesap açın.
- **Virman yap:** kendi hesaplarınız arasında para taşır. Bankadan para çekip kasaya koymak virmandır; gider olarak girmeyin. İki hesabın para birimi farklıysa karşı hesaba geçen tutarı da yazın.

Yeni hesabın bakiyesi sıfırdır. Elinizdeki parayı açılış fişiyle girersiniz ([açılış bakiyesi rehberi](runbooks/acilis-bakiyesi.md)). Bakiyeye elle yazılamaz; bakiye her zaman onaylı kayıtlardan hesaplanır.

## 8. Gelir ve gider girme

<img src="kilavuz/gelir-ekle.webp" alt="Gelir ekleme formu" width="820">

1. **Gelir ve gider** bölümünde **Gelir ekle** veya **Gider ekle** deyin.
2. Müşteriyi veya tedarikçiyi seçin. Listede yoksa yanındaki **+** ile hemen ekleyin.
3. **Fatura** veya **Fiş** seçin, belge numarasını ve tarihini yazın. Vadeyi boş bırakırsanız carinin vadesi uygulanır.
4. Para o anda ödendiyse **Tahsil edilen hesap** (giderde **Ödenen hesap**) alanından kasayı veya bankayı seçin. Ödenmediyse **Henüz ödenmedi** kalsın.
5. Kalemleri yazın: açıklama, kategori, miktar, birim fiyat ve KDV. Fiyatlarınız KDV'yi içeriyorsa **Fiyatlara KDV dahil** kutusunu işaretleyin.
6. Alttaki toplamı elinizdeki belgeyle karşılaştırıp **Kaydet** deyin.

**Örnek:** 1.000 TL + %20 KDV'lik satış için miktara 1, birim fiyata 1.000 yazın. Genel toplam 1.200 TL olur. Müşteri size 1.200 TL borçlanır; geliriniz 1.000 TL'dir, 200 TL KDV'dir.

Bilmeniz gerekenler:

- Cari kart yalnızca **hemen ödenen fişte** boş bırakılabilir (market fişi gibi).
- KDV yoksa **KDV yok** seçip nedenini yazın; örneğin istisna.
- Finans personelinin kaydı taslak kalır. Yetkili kişi kaydı açıp **İncele ve onayla** der.

<img src="kilavuz/belgeler.webp" alt="Gelir ve gider listesi" width="820">

Listede **Toplam** belgenin tutarını, **Kalan** henüz ödenmemiş kısmını gösterir. Yalnızca açık olanları görmek için durumdan **Ödenmemiş** seçin.

## 9. Tahsilat ve ödeme

1. **Tahsilat ve ödeme** bölümünde **Tahsilat al** veya **Ödeme yap** deyin.
2. Cariyi, paranın girdiği veya çıktığı hesabı, tutarı ve tarihi yazın.
3. Carinin ödenmemiş belgeleri aşağıda listelenir. **Vadesi en eskiden dağıt** tutarı sırayla paylaştırır; isterseniz her belgeye tutarı kendiniz yazın.
4. **Kaydet** deyin.

Belgelere dağıtmadığınız tutar cari hesapta **avans** olarak kalır. Fatura sonradan gelirse faturayı açın, carinin eşleşmemiş hareketleri altında **Eşleştir** deyin. Yanlış eşleştirme için **Eşleştirmeyi kaldır** kullanılır; para kaydı silinmez, yalnızca bağ kalkar.

## 10. Fiş ve faturayı fotoğraftan okutma

<img src="kilavuz/belge-okuma.webp" alt="Belge okuma listesi" width="820">

Bu bölüm **gider** belgeleri içindir. Satış faturalarınızı **Gelir ve gider** bölümünden girin.

1. **Belge okuma** bölümünde **Dosya seç** deyin veya dosyaları sürükleyin.
   PDF, JPG, PNG veya WEBP; dosya başına en fazla 15 MB ve 10 sayfa, tek seferde 20 dosya.
2. Belge genellikle bir dakikadan kısa sürede okunur. Listeden açın.
3. Belgenin görüntüsüyle okunan alanları **karşılaştırın**. Turuncu alanlar net okunamamıştır; mutlaka kontrol edin.
4. Tedarikçiyi ve kategoriyi seçip kaydedin.

| Durum | Anlamı |
|---|---|
| Okunuyor | Bekleyin, sayfa kendiliğinden yenilenir |
| Onaya hazır | Alanlar okundu, göz atıp kaydedin |
| Kontrol gerekli | Eksik, belirsiz veya tutmayan bir bilgi var |
| Elle girilecek | Belge okunamadı. Alanları doldurun veya **Yeniden oku** deyin |
| Kaydedildi | Gider kaydı oluştu |
| Ayrıldı | Kayda dönüştürülmedi, dosya saklanıyor |

Program aynı belge ikinci kez yüklenmiş görünüyorsa veya toplam tutmuyorsa uyarır; emin değilseniz kaydetmeyin. **Tevkifatlı belgeler** bu ekrandan kaydedilemez, mali müşavirinize iletin.

**İyi sonuç için:** belgeyi düz bir yüzeye koyun, dört köşesi görünsün, gölge ve parlama olmasın.

**Gelen e-posta** bölümü, faturaları şirketinize özel bir adrese ileterek toplamanızı sağlar. Bu özellik kurulumda açılmamışsa ekranda yazar.

## 11. Çek ve senet

<img src="kilavuz/cek-senet.webp" alt="Çek ve senet listesi" width="820">

1. **Çek ve senet → Çek veya senet ekle** deyin.
2. Çek veya senet, alınan veya verilen seçin. Numarayı, cariyi, tarihleri ve tutarı yazıp **Kaydet** deyin.
3. Çekle ilgili bir gelişme olunca satırdaki **İşlem yap** düğmesiyle yeni durumu seçin ve **Uygula** deyin.

| Yeni durum | Ne zaman seçilir? |
|---|---|
| Tahsil edildi | Alınan çekin parası hesaba geçti |
| Ciro edildi | Alınan çeki başka bir cariye verdiniz |
| Ödendi | Verdiğiniz çek hesabınızdan ödendi |
| Karşılıksız | Çek ödenmedi, borç yeniden cariye döndü |
| İade veya iptal | Çek geri verildi |

Çek alındığında carinin borcu kapanır ama para henüz kasada değildir; tahsil edilene kadar **Portföyde** görünür. Yanlış işlem, yevmiyedeki fişinin ters kaydıyla geri alınır.

## 12. Vade takibi

<img src="kilavuz/vade.webp" alt="Vade takibi" width="820">

**Vade takibi** tek ekranda şunları gösterir: vadesi geçmiş alacak ve borçlar, 7 gün içinde tahsil edilecek ve ödenecekler, 30 gün içindeki çek ve senetler. Satırdaki **Tahsil et** veya **Öde** bağlantısı sizi doğrudan kayıt formuna götürür.

Bu ekrana her sabah bakmanız önerilir.

## 13. Excel ile toplu aktarma

<img src="kilavuz/aktarma.webp" alt="Toplu aktarma" width="820">

Cari kartlarınızı veya gelir ve gider kayıtlarınızı tek seferde ekler. Dosya .xlsx veya .csv olmalı, en fazla 500 satır ve 2 MB. İlk satır başlık olmalıdır.

1. **Dosya:** ne aktardığınızı ve dosyayı seçin.
2. **Sütunlar:** her bilginin dosyanızda hangi sütunda olduğunu gösterin. Bilinen başlıklar kendiliğinden eşleşir.
3. **Kontrol ve kayıt:** **Satırları kontrol et** deyin. Hata yoksa kayıtları ekleyin.

**Tek satır hatalıysa hiçbir kayıt yazılmaz.** Dosyayı düzeltip yeniden seçin; yarım aktarım kalmaz.

Cari kart dosyası örneği:

| Ad veya unvan | Tür | VKN veya TCKN | Vade (gün) |
|---|---|---|---|
| Çınar Mimarlık Ltd. | Müşteri | | 15 |
| Kağıtçı Toptan A.Ş. | Tedarikçi | | 30 |

Gelir ve gider dosyası örneği:

| Gelir veya gider | Belge tarihi | Cari kart adı | Belge no | Açıklama | Hesap kodu | KDV hariç tutar | KDV oranı |
|---|---|---|---|---|---|---|---|
| Gelir | 04.12.2026 | Çınar Mimarlık Ltd. | A-101 | Çizim malzemesi | 600 | 1.250,50 | 20 |
| Gider | 06.12.2026 | Kağıtçı Toptan A.Ş. | B-77 | Kağıt alımı | 153 | 900,00 | 20 |

- Belge numarası olan satır fatura, olmayan satır fiş sayılır.
- Tutarlar **KDV hariç** ve şirketin ana para birimindedir.
- Cari kart adı, programdaki kartla aynı yazılmalıdır. Önce cari kartları, sonra belgeleri aktarın.
- Alt hesap açtığınız kategoride alt hesabın kodunu yazın (770 yerine 770.01 gibi).

## 14. Banka mutabakatı ve kuralları

Mutabakat, bankadaki hareketlerle programdaki kayıtların aynı olup olmadığını kontrol etmektir.

<img src="kilavuz/mutabakat.webp" alt="Banka mutabakatı" width="820">

### Ekstre yükleme

1. Bankanızın internet şubesinden ekstreyi **Excel (.xlsx), CSV veya MT940** olarak indirin. En fazla 2.000 hareket ve 2 MB. Eski .xls dosyasını .xlsx olarak kaydedin.
2. **Banka mutabakatı → Ekstre yükle** deyin, dosyayı ve banka hesabını seçin.
3. Gerekirse sütunları gösterin, **Hareketleri kontrol et** deyin ve kaydedin.

Aynı hareketler ikinci kez yüklenirse atlanır. Yükleme deftere kayıt yazmaz.

### Eşleştirme

Her hareketin altında program bir öneri ve **uyum puanı** gösterir. Puanın nedeni de yazar: *Tutar aynı, Unvan geçiyor* gibi. Puan bir tahmindir; onaylamadan önce kontrol edin.

| Düğme | Ne zaman? |
|---|---|
| **Eşleştir ve kaydet** | Öneri doğruysa |
| **Yeni gelir fişi / Yeni masraf fişi** | Kaydı yoksa: banka masrafı, faiz gibi |
| **Cariye işle** | Para bir cariye ait ama faturası belli değilse |
| **Yok say** | Kayıt gerekmiyorsa. Sonradan **Yeniden aç** ile geri alınır |

### Banka kuralları

<img src="kilavuz/kurallar.webp" alt="Banka kuralları" width="820">

Her ay tekrarlanan hareketler içindir: "Açıklamasında TURKCELL geçen ödemeyi iletişim giderine yaz" gibi.

1. **Kural ekle** ile kuralı yazın. Aranan metin en az 3 karakter olmalıdır.
2. **Önizle ve uygula** deyin, etkilenecek hareketleri görün, sonra taslakları oluşturun.
3. Taslakları **Yevmiye** bölümünde kontrol edip onaylayın.

Kural kendiliğinden çalışmaz ve yalnızca taslak oluşturur. Yanlış uyguladıysanız **Uygulama geçmişi → Geri al** onaylanmamış taslakları siler.

## 15. Raporlar

<img src="kilavuz/raporlar.webp" alt="Gelir-gider raporu" width="820">

| Rapor | Hangi soruyu yanıtlar? |
|---|---|
| Gelir-gider tablosu | Kâr mı ettim, zarar mı? |
| Nakit akış raporu | Para nereden geldi, nereye gitti? |
| Alacak ve borç yaşlandırma | Kim ne kadar zamandır ödemedi? |
| Harcama analizi | En çok neye harcıyorum? |
| KDV ön kontrol | Bu ay KDV'm yaklaşık ne olur? |
| Yevmiye hazırlık taslağı | Mali müşavire verilecek fiş listesi |

1. Raporu ve tarih aralığını seçin. **Sütunlar** alanından aylık, çeyreklik veya yıllık görünümü belirleyin. Aralık 12 sütunu geçemez.
2. Dosya için aşağıdaki **Dosyalar** bölümünden PDF, Excel veya sunulan başka bir biçimi oluşturun. Hazır olunca **İndir** deyin.

Raporlar **yalnızca onaylı** fişlerden hazırlanır. Onay bekleyen varsa sayısı raporun üstünde yazar. **KDV ön kontrol** beyanname değildir.

## 16. Asistana soru sorma

<img src="kilavuz/asistan.webp" alt="Asistan" width="820">

Sorunuzu yazıp **Sor** deyin veya mikrofon düğmesiyle konuşun. Örnekler:

- *Kasada ve bankada ne kadar var?*
- *Geçen ay gelir ve giderim ne kadar?*
- *Yaklaşan ödemelerim neler?*
- *Bu ayki KDV durumum nedir?*
- *Çınar Mimarlık bakiyesi*

**Nasıl hesaplandı?** sonucun açıklamasını, **Kaynak İşlemleri Gör** ise onu oluşturan kayıtları gösterir.

Asistan yalnızca okur; kayıt ekleyemez, değiştiremez ve ödeme yapamaz. Gelecek için tahminde bulunmaz ve yalnızca açık olan şirkete bakar. Ses kaydınız sistem içinde yazıya çevrilir ve saklanmaz.

## 17. Yevmiye ve onay

<img src="kilavuz/yevmiye.webp" alt="Yevmiye fişleri" width="820">

Fatura, tahsilat, virman ve çek kayıtlarının fişini program hazırlar. Bu bölüm iki iş içindir.

**Taslakları onaylamak:** Durumdan **Taslak** seçin, fişi açın, kontrol edip **Onayla** deyin. Onaylanan fiş değiştirilemez ve silinemez.

**Elle fiş girmek:** Açılış fişi veya mali müşavirinizin istediği düzeltmeler için **Yeni fiş** deyin. Her satıra bir hesap ve ya borç ya alacak tutarı yazın. Ekran farkı gösterir; borç ve alacak eşit olmadan fiş kaydedilmez.

**Onaylı fişi düzeltmek:** Fişi açıp **Ters kayıt oluştur** deyin, sonra doğrusunu yeniden girin. İki kayıt da geçmişte görünür.

## 18. Hesap planı

Tek Düzen Hesap Planı şirketle birlikte hazır gelir. Çoğu kullanıcının buraya girmesi gerekmez.

### Kategoriyi ayrıntılandırma

<img src="kilavuz/alt-hesap.webp" alt="Alt hesap ekleme penceresi" width="820">

Giderlerinizi daha ayrıntılı izlemek için ana hesabı bölebilirsiniz. Örneğin 770 altında *Kira*, *Elektrik*, *Kırtasiye*:

1. **Hesap planı → Alt hesap ekle** deyin.
2. Ana hesabı seçin, alt hesabın adını yazın, **Hesabı kaydet** deyin. Kodu program verir: 770.01, 770.02…

> Bunu **ilk kayıttan önce** yapın. Kaydı veya banka kuralı olan bir ana hesap bölünemez. Bölünen hesapta kayıtlar artık alt hesaplara yapılır.

Kasa ve banka alt hesapları buradan değil, **Kasa ve banka** bölümünden açılır. Açılan alt hesap silinemez, adını dikkatle yazın.

## 19. Vergi oranları ve döviz kurları

**Vergi ve kurlar** bölümünde:

- **Oran değişikliği gir:** yeni oran, yazdığınız tarihten sonra geçerli olur. Eski belgeler eski oranla kalır.
- **TCMB kurlarını getir:** seçtiğiniz günün Merkez Bankası döviz alış kurunu alır. Tatil gününde önceki iş gününün kuru gelir.
- **Kuru elle gir:** aynı gün yeniden girerseniz kur güncellenir.

Dövizli belge girmeden önce o günün kurunun kayıtlı olduğundan emin olun.

## 20. Dönem kapatma

<img src="kilavuz/donemler.webp" alt="Mali dönemler" width="820">

Ay bitip kontrol edildikten sonra ayı kapatmak, geçmişe yanlışlıkla kayıt girilmesini önler.

| Durum | Kayıt girilebilir mi? | Geri dönülür mü? |
|---|---|---|
| **Açık** | Evet | – |
| **Kapalı** | Yalnızca hesap sahibi ve muhasebeci, gerekçe yazarak | **Geri aç** ile |
| **Kilitli** | Hayır, hiç kimse | **Hayır, kalıcıdır** |

**Kilitle** düğmesini yalnızca beyannamesi verilmiş ve mali müşavirinizin onayladığı aylar için kullanın.

## 21. Abonelik, veri indirme ve destek

Bu sayfaları yalnızca hesap sahibi görür.

<img src="kilavuz/abonelik.webp" alt="Abonelik sayfası" width="820">

**Abonelik** sayfasında planınızı ve ne kadarını kullandığınızı görürsünüz. Yeni hesap 30 gün Pro planını dener. Süre bitince verileriniz silinmez; yeni eklemelerde Başlangıç sınırları uygulanır.

| Plan | Şirket | Kullanıcı | Aylık belge okuma | Depolama |
|---|--:|--:|--:|--:|
| Başlangıç | 1 | 2 | 50 | 1 GB |
| Pro | 5 | 10 | 500 | 10 GB |
| Müşavir Ofisi | 50 | 30 | 3.000 | 100 GB |

Bunlar başlangıç değerleridir; sistemi işleten kişi değiştirebilir. Fiyat girilmediği sürece ekranda *"Ödeme alımı henüz açılmadı"* yazar.

**Verilerinizi indirin:** **Paket hazırla** dediğinizde bütün şirketlerinizin kayıtları (JSON ve Excel) ve belgeleri tek ZIP dosyasında toplanır. Dosya 7 gün sonra silinir. İçinde ticari bilgileriniz vardır, güvenli yerde saklayın.

**Destek:** Talep açmak verilerinize erişim vermez. Destek ekibi verilerinizi görmek isterse gerekçesini yazar, siz 30, 60 veya 120 dakika için onaylarsınız. Ekip hiçbir şeyi değiştiremez, baktığı her kayıt işlem geçmişinde görünür ve erişimi istediğiniz an kesebilirsiniz.

## 22. Düzenli iş listesi

**Her gün**

- [ ] **Vade takibi**: bugün tahsil edilecek ve ödenecekler
- [ ] Günün fatura ve fişlerini girin veya **Belge okuma** ile yükleyin
- [ ] Gelen ve giden parayı kaydedin

**Her hafta**

- [ ] Banka ekstresini yükleyin, **Eşleşmeyenler** listesini boşaltın
- [ ] Onay bekleyen taslakları kontrol edin
- [ ] Kasadaki parayı sayın, programla karşılaştırın

**Her ay**

- [ ] Büyük carilerle ekstre üzerinden mutabık kalın
- [ ] **KDV ön kontrol** ve **Gelir-gider tablosu** raporlarına bakın
- [ ] **Yevmiye hazırlık taslağı** dosyasını mali müşavirinize gönderin
- [ ] Müşavirinizin onayından sonra ayı **Kapat** ile kapatın

## 23. Hata düzeltme ve sık sorulan sorular

**Onaylanmış faturayı yanlış girdim. Nasıl düzeltirim?**
1. Belgeyi açın. Tahsilat veya ödeme bağlıysa önce **Eşleştirmeyi kaldır** deyin.
2. **Yevmiye fişini aç** deyin ve **Ters kayıt oluştur** ile faturayı iptal edin.
3. Doğrusunu yeniden girin ve tahsilatla eşleştirin.

**Taslak kaydı yanlış girdim.**
Fişini açıp **Taslağı sil** deyin ve yeniden girin. Yalnızca **Yeni fiş** ile elle yazılmış taslaklar **Düzenle** ile değiştirilebilir.

**Kayıt girdim ama bakiye değişmedi.**
Kayıt büyük olasılıkla taslaktır. Yevmiyede durumu **Taslak** seçip kontrol edin. Rolünüz Finans personeliyse yetkili birinin onaylaması gerekir.

**Bir düğmeyi veya bölümü göremiyorum.**
Rolünüz izin vermiyor olabilir ([Bölüm 4](#4-şirket-kullanıcılar-ve-yetkiler)). Rolünüz **Şirket ayarları** sayfasının en üstünde yazar. Bazı bölümler de hesabınız için kapatılmış olabilir.

**"Kapalı dönem gerekçesi" neden isteniyor?**
Yazdığınız tarih kapatılmış bir aydadır. Önce tarihi kontrol edin. Doğruysa hesap sahibi veya muhasebeci gerekçe yazarak kaydedebilir.

**Kasadan bankaya para yatırdım, gider mi girmeliyim?**
Hayır, **Kasa ve banka → Virman yap**.

**Müşteri faturadan fazla ödedi.**
Tahsilatı gelen tutarla girin. Artan kısım avans kalır, sonraki faturayla eşleştirirsiniz.

**Toplu aktarmada "kayıtlarınızda bulunamadı" yazıyor.**
Dosyadaki cari adı veya hesap kodu programdakiyle aynı değildir. Cari kartı önce ekleyin, adı birebir yazın.

**Alt hesap eklerken "Bu hesapta kayıt veya banka kuralı var" yazıyor.**
O ana hesap kullanılmış, artık bölünemez. Kullanılmamış başka bir ana hesabı bölebilirsiniz.

**Belge yanlış okundu.**
Alanları ekranda düzeltin. Çok bozuksa daha net bir fotoğraf yükleyin, eskisini **Belgeyi ayır** ile kaldırın.

**Belge okuma hakkım bitti.**
Belgeleri **Gelir ve gider** bölümünden elle girmeye devam edebilirsiniz. Hak her ay yenilenir.

**Telefonda kullanabilir miyim?**
Evet, telefonun tarayıcısından. Ayrı bir uygulama yoktur.

## 24. Programın yapmadıkları

- Resmî defter tutmaz, beyanname hazırlamaz ve göndermez.
- **e-Fatura ve e-Arşiv göndermez.** Girdiğiniz satış faturası bir takip kaydıdır; resmî faturayı kendi kanalınızdan kesmelisiniz.
- Bankaya bağlanmaz ve para göndermez. **Ödeme yap** yalnızca yaptığınız ödemeyi kaydeder.
- Tevkifatlı belge, bordro, stok miktarı ve amortisman takibi yapmaz.
- Gerçek kartla abonelik ödemesi henüz denenmemiştir.
- Kullanım koşulları ve aydınlatma metni taslaktır; canlı kullanımdan önce hukukçu onayı gerekir.

## 25. Kurulum ve platform yönetimi

Bu bölüm sistemi kuran ve işleten kişi içindir. Son kullanıcıların okumasına gerek yoktur.

### Bilgisayarınızda çalıştırma

Gerekenler: Node.js 22.12 veya üstü, pnpm 9.15.9, Docker Desktop. Projeyi OneDrive gibi eşitlenen bir klasöre koymayın. Proje klasöründe sırayla:

```powershell
Copy-Item .env.example .env
```

```powershell
pnpm install --frozen-lockfile
```

```powershell
docker compose up -d --wait
```

```powershell
pnpm db:migrate
```

```powershell
pnpm dev
```

Program http://localhost:3000 adresinde açılır. Bu kurulumda e-postalar gerçekten gönderilmez; doğrulama bağlantılarını http://localhost:8025 adresindeki sahte posta kutusunda bulursunuz.

### Yönetim paneli

Doğrulanmış bir hesabı platform yöneticisi yapmak için:

```powershell
pnpm admin:grant <e-posta>
```

Panel `/admin` adresindedir ve 15 dakika sonra yeniden kilitlenir. **Durum** sistemin sağlığını, **Hesaplar** müşterileri ve onlara açık bölümleri, **Destek talepleri** gelen istekleri, **Planlar** sınırları ve fiyatları gösterir.

### Diğer rehberler

- [Canlıya alma](runbooks/canliya-alma.md)
- [Barındırma seçimi](runbooks/barindirma-secimi.md)
- [Yedek ve geri yükleme](runbooks/yedek-ve-geri-yukleme.md)
- [Doğrulama telefonunu kaybeden kullanıcı](runbooks/mfa-kurtarma.md)
- [Açılış bakiyesi aktarımı](runbooks/acilis-bakiyesi.md)
