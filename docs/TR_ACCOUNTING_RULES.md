# Türkiye Ön Muhasebe Kuralları

- **Sürüm:** 0.1
- **Kontrol tarihi:** 2026-12-23

> **`[UZMAN ONAYI]` — belgenin tamamı için geçerlidir.** Buradaki oran, had ve kurallar yazılım tasarımına girdi olarak derlenmiştir; hukuki veya mali görüş değildir. Kaynakların çoğu ikincildir (Bölüm 9). Resmî Gazete ve GİB metinleriyle doğrulanmadan üretimde kullanılmaz.

## 1. Terimler Sözlüğü

| Terim | Anlamı | Sistemdeki karşılığı |
|---|---|---|
| Cari hesap | Müşteri/tedarikçi ile borç-alacak ilişkisi | `counterparties` |
| Cari ekstre | Carinin tarih sıralı hareketi ve yürüyen bakiyesi | `journal_lines` sorgusu |
| Yevmiye fişi | Dengeli borç/alacak satırlarından oluşan kayıt | `journal_entries` |
| Ters kayıt | Onaylı fişi borç/alacak yer değiştirerek iptal eden yeni fiş | `reversal_of_id` |
| Tek Düzen Hesap Planı | Standart hesap kodu yapısı (100 Kasa, 120 Alıcılar…) | `accounts` |
| Matrah | Verginin hesaplandığı tutar | Belge satırı |
| Hesaplanan KDV | Satışta doğan KDV (391) | `journal_lines` |
| İndirilecek KDV | Alışta ödenen, indirime konu KDV (191) | `journal_lines` |
| Devreden KDV | Sonraki döneme aktarılan KDV (190) | KDV ön kontrol raporu |
| Tevkifat | KDV'nin bir kısmının veya tamamının alıcı tarafından beyan edilmesi | Belge satırı |
| Stopaj | Ödemeyi yapanın gelir vergisi kesintisi | Belge satırı |
| Vade | Borcun ödeneceği tarih | `due_date` |
| Yaşlandırma | Açık bakiyenin gecikme gününe göre dağılımı | Rapor |
| Ciro | Çek/senedin üçüncü kişiye devri | `ENDORSED` |
| Karşılıksız | Tahsil edilemeyen çek | `BOUNCED` |
| Mükellef | Vergi ödevlisi; müşavir ofisinde bir müşteri şirket | `companies` |
| VKN / TCKN | 10 haneli vergi no / 11 haneli kimlik no | `tax_number`, loglanmaz |

## 2. KDV Oranları `[UZMAN ONAYI]`

| Oran | Genel kapsam | Not |
|---|---|---|
| %1 | (I) sayılı listedeki teslim ve hizmetler | Örn. bazı temel gıda ürünleri |
| %10 | (II) sayılı listedeki teslim ve hizmetler | Örn. bazı yeme-içme, sağlık, eğitim, tekstil kalemleri |
| %20 | Listelerde yer almayanlar (genel oran) | |

**Tasarım kuralları**
- Oran koda gömülmez; `tax_rates` tablosunda `valid_from`/`valid_to` ile tutulur. `NUMERIC(7,4)` alanına yüzde değeri yazılır (`20.0000`).
- Geçerli oran, vergiyi doğuran olay tarihine göre seçilir. Bu tarih belge tarihinden farklı olabilir. `[UZMAN ONAYI]`
- Oran değişince eski satır güncellenmez: `valid_to` kapatılır, yeni satır eklenir.
- Sistem ürün adına bakarak kesin oran atamaz, yalnızca öneri sunar.
- İstisna ve kapsam dışı işlemler "%0 oran" gibi ele alınmaz; istisna nedeni ayrıca saklanır.

## 3. KDV Tevkifatı Ön Kontrolü `[UZMAN ONAYI]`

### 3.1 Hesap

```text
hesaplanan_kdv = yuvarla(matrah × kdv_oranı / 100)
tevkif_edilen  = yuvarla(hesaplanan_kdv × pay / payda)
satıcı_kdv     = hesaplanan_kdv − tevkif_edilen
ödenecek       = matrah + satıcı_kdv
```

`satıcı_kdv` ayrıca yuvarlanmaz, farktan bulunur. Böylece iki parça her zaman toplamı verir.

**Örnek:** Matrah 20.000,00, KDV %20, tevkifat 9/10 → hesaplanan KDV 4.000,00; tevkif edilen 3.600,00; satıcının tahsil edeceği KDV 400,00; ödenecek 20.400,00.

### 3.2 Alt sınır

- 2026 için kaynaklarda geçen sınır, KDV dahil **12.000 TL**'dir ve VUK 232 fatura düzenleme haddine bağlıdır.
- Sınır aşılırsa tevkifat yalnızca aşan kısma değil, işlemin tamamına uygulanır.
- Aynı işlem sınırın altında kalmak için bölünemez. Sistem, aynı cari ve aynı gün için toplamı sınırı aşan belgelerde uyarı verir.
- Yeniden değerleme nedeniyle 2027'de sınırın değişmesi beklenir. Kontrol tarihinde kesin 2027 tutarı bulunamadı; tahminî değer sisteme girilmez.

### 3.3 Oran kataloğu (başlangıç adayı)

"Tüm mükellefler", KDV mükelleflerini ve belirlenmiş alıcıları birlikte ifade eder. Aşağıdaki satırlarda incelenen iki kaynak birbiriyle uyumludur.

| İşlem | Oran | Tevkifatı yapan alıcı |
|---|---|---|
| Yapım işleri ve birlikte yapılan mühendislik/mimarlık (KDV dahil 5 milyon TL üzeri) | 4/10 | Tüm mükellefler |
| Etüt, plan-proje, danışmanlık, denetim | 9/10 | Belirlenmiş alıcılar |
| Makine, demirbaş ve taşıt bakım-onarım | 7/10 | Belirlenmiş alıcılar |
| Yemek servis ve organizasyon | 5/10 | Belirlenmiş alıcılar |
| İşgücü temini (özel güvenlik dahil) | 9/10 | Tüm mükellefler |
| Yapı denetim | 9/10 | Tüm mükellefler |
| Fason tekstil/konfeksiyon | 7/10 | Tüm mükellefler |
| Temizlik, çevre ve bahçe bakım | 9/10 | Tüm mükellefler |
| Karayoluyla yük taşımacılığı | 2/10 | Tüm mükellefler |
| Baskı ve basım | 7/10 | Belirlenmiş alıcılar |
| Servis taşımacılığı | 5/10 | Tüm mükellefler |
| Ticari reklam | 3/10 | Tüm mükellefler |
| Pamuk, tiftik, yün, ham post ve deri | 9/10 | Tüm mükellefler |

**Kataloğa henüz alınmayanlar:** Kaynakların kapsam, alıcı veya istisna bilgisinde ayrıştığı kalemler: turistik mağaza komisyonları, spor kulübü gelirleri, diğer hizmetler, külçe metal, metal ürünleri, hurda/atık ve bunlardan elde edilen hammadde, ağaç/orman ürünleri, demir-çelik, DMO'ya teslimler. İşlem kodları da resmî listeden alınacaktır.

### 3.4 Ön kontrolün davranışı

Sistem "tevkifat uygulanmalıdır" demez; "tevkifat kapsamında olabilir, kontrol edin" uyarısı verir. Uyarı koşulları:

1. İşlem türü katalogda ve KDV dahil tutar sınırı aşıyor, fakat tevkifat girilmemiş.
2. Tevkifat girilmiş, fakat tutar sınırın altında.
3. Girilen oran, belge tarihinde geçerli katalog oranından farklı.
4. Alıcı türü (belirlenmiş alıcı olup olmadığı) bilinmiyor.
5. `hesaplanan_kdv ≠ tevkif_edilen + satıcı_kdv`.

Uyarı kaydı engellemez; kullanıcının kararı denetim izine yazılır. Beşinci koşul ise aritmetik hatadır ve onayı engeller.

## 4. Belge Türleri `[UZMAN ONAYI]`

| Belge | Kullanım | KDV | Stopaj | Sistem davranışı |
|---|---|---|---|---|
| **Fatura** | Mal teslimi/hizmet; alış, satış, iade | Var (istisna hariç) | Genelde yok | Cari zorunlu, tevkifat kontrolü çalışır |
| **Fiş (ÖKC/perakende)** | Haddin altındaki perakende işlem | Tutara dahil | Yok | Cari isteğe bağlı, KDV iç yüzdeyle ayrılır |
| **Serbest Meslek Makbuzu** | Avukat, müşavir, danışman vb. tahsilatı | Var | Ödeyen kesinti yapmakla yükümlüyse var | Brüt üzerinden iki ayrı hesap |
| **Müstahsil Makbuzu** | Defter tutmayan çiftçiden alım | Belgede gösterilmez | Var | Alıcı düzenler, yalnızca gider/alış |

Her belgede asgari alanlar: tür, yön, belge no, belge tarihi, cari ve VKN/TCKN (varsa), para birimi, matrah, vergi kırılımı, ödenecek tutar.

### 4.1 Fatura ve e-Belge hadleri

- 2026 fatura düzenleme haddi kaynaklarda **12.000 TL** olarak geçer (588 sıra no.lu VUK Genel Tebliği); 2025 için 9.900 TL.
- Haddin altında da müşteri isterse fatura düzenlenmesi gerektiği belirtilir.
- 1 Ocak 2026'dan itibaren, basit usul ve işletme hesabı esasına tabi olanlar dışında, faturaların tutardan bağımsız e-Arşiv olarak düzenlenmesi gerektiği; istisna gruplar için 3.000 TL eşiğinin 2026 sonuna kadar sürdüğü belirtilir.
- Sistem bu belgeleri **düzenlemez**, yalnızca kaydeder. Hadler tarih aralıklı parametre olarak tutulur, koda yazılmaz.

### 4.2 Fişte KDV ayrıştırma

```text
matrah = yuvarla(toplam / (1 + oran / 100))
kdv    = toplam − matrah
```

**Örnek:** 120,00 TL, %20 → matrah 100,00; KDV 20,00.

### 4.3 Serbest meslek makbuzu

Genel stopaj oranı kaynaklarda %20'dir; bazı ödemelerde (örn. GVK 18 kapsamı) farklı oran geçer. Ödeyen kesinti yükümlüsü değilse stopaj hesaplanmaz. Stopaj ve KDV ayrı ayrı **brüt** tutardan hesaplanır.

**Örnek:** Brüt 10.000,00 → stopaj 2.000,00; KDV (%20) 2.000,00; tahsil edilecek 10.000,00.

### 4.4 Müstahsil makbuzu

| Ürün | Borsada tescilli | Tescilsiz |
|---|---|---|
| Hayvansal | %1 | %2 |
| Bitkisel (diğer zirai) | %2 | %4 |

Kaynakların çoğu bu tabloyu verir; ayrışan kaynaklar da vardır. Sosyal güvenlik kesintisi ve borsa tescil ücreti ayrı kalemlerdir ve MVP'de otomatik hesaplanmaz, elle girilir.

**Örnek:** Bitkisel, tescilsiz, brüt 10.000,00 → stopaj 400,00; diğer kesintiler hariç ödenecek 9.600,00.

## 5. Yuvarlama Politikası

**Karar:** Half-Even (bankacı yuvarlaması), `Decimal.ROUND_HALF_EVEN`. Tam yarımda çift rakama yuvarlanır.

| Ham değer | Half-Even | Half-Up (karşılaştırma) |
|---|---|---|
| 0,125 | 0,12 | 0,13 |
| 0,135 | 0,14 | 0,14 |
| 2,345 | 2,34 | 2,35 |
| 2,355 | 2,36 | 2,36 |

**Kurallar**
1. Belge ve fiş tutarları para biriminin kuruş hanesine (TRY için 2) yuvarlanır, `NUMERIC(19,4)` alanında saklanır.
2. Birim fiyat en fazla 4, kur en fazla 8 ondalıkla saklanır.
3. Yuvarlama **satır bazında ve her vergi türü için bir kez** yapılır. Belge toplamı, yuvarlanmış satırların toplamıdır; toplamdan yeniden vergi hesaplanmaz.
4. Ara hesaplar yuvarlanmaz.
5. Dışarıdan gelen belgenin toplamı esas alınır. Sistem hesabıyla fark varsa belge değiştirilmez, fark gösterilir ve kullanıcı onayı istenir.
6. Fiş dengesini bozan kuruş farkı sessizce düzeltilmez; açık bir yuvarlama farkı satırı eklenir. Kullanılacak hesap `[UZMAN ONAYI]`.
7. Tüm yuvarlama `packages/shared` içindeki tek fonksiyondan geçer.

> **Risk `[UZMAN ONAYI]`:** Half-Even'in GİB e-Belge doğrulamasıyla birebir uyumlu olduğunu gösteren resmî bir kaynak bulunamadı. Tam yarım değerlerde Half-Up kullanan bir belgeyle 1 kuruş fark çıkabilir. Yöntem Faz 4'te kesinleşmeden önce mali müşavirden, Faz 11'de entegratörden teyit alınmalıdır.

## 6. Döviz

- Her dövizli kayıtta para birimi, kur, kur tarihi ve kur kaynağı saklanır.
- `base_tutar = yuvarla(tutar × kur)`. Kur, 1 birim dövizin şirket ana para birimindeki karşılığıdır.
- Hangi kurun (örn. TCMB döviz alış) ve hangi günün kullanılacağı `[UZMAN ONAYI]`.
- `POSTED` kaydın kuru sonradan güncellenmez; kur farkı ayrı fişle kaydedilir.

## 7. Tarih ve Dönem

| Alan | Anlamı |
|---|---|
| `document_date` | Belgenin üzerindeki tarih |
| `transaction_date` | Kaydın ait olduğu tarih; dönemi belirler |
| `due_date` | Vade |
| `posted_at` | Onay anı (UTC) |

Dönem, `transaction_date` ve şirketin saat dilimiyle belirlenir. Geç gelen belgenin hangi dönemde indirime konu olacağı `[UZMAN ONAYI]`.

## 8. KDV Ön Kontrol Raporu

```text
dönem_sonucu = hesaplanan_kdv − (indirilecek_kdv + önceki_dönem_devreden_kdv)
```

- Pozitif sonuç "tahmini ödenecek", negatif sonuç "tahmini devreden" olarak gösterilir.
- Satışta hesaplanan KDV'ye yalnızca satıcının beyan edeceği kısım girer. Alıcı sıfatıyla tevkif edilen KDV ayrı satırda gösterilir.
- Raporda yalnızca `POSTED` kayıtlar yer alır; bekleyen taslak sayısı ayrıca belirtilir.
- Sabit ibare: "Ön kontrol amaçlıdır, beyanname yerine geçmez."

## 9. Kaynaklar (erişim: 2026-12-23)

- KDV oranları: [Hangikredi](https://www.hangikredi.com/bilgi-merkezi/katma-deger-vergisi/), [İdeasoft](https://www.ideasoft.com.tr/yeni-kdv-oranlari/)
- Tevkifat: [Uzman Muhasebe](https://www.uzmanmuhasebe.net/pratik-bilgiler/kdv-tevkifat-listesi-2026-tam-kismi-tevkifat-oranlari-belirlenmis-alicilar/), [ISFA YMM](https://www.isfaymm.com/mevzuat/kdv-tevkifat)
- Fatura haddi ve e-Arşiv: [TÜRMOB](https://www.turmob.org.tr/ekutuphane/Read/90823c28-8ec0-4e98-bf82-2aff97f505ff), [MuhasebeTR](https://www.muhasebetr.com/guncelmevzuat/mevzuat_oku.php?mevzuat_id=7127)
- 2027 yeniden değerleme: [Yavuz Selim Kılıç](https://www.yavuzselimkilic.com/yazilar/yeniden-degerleme-orani-2026-ve-2027-hadleri-rehberi)
- Serbest meslek makbuzu: [Faturaport](https://faturaport.com/blog/e-fatura/serbest-meslek-makbuzu-nasil-hesaplanir-2026-detayli-rehber)
- Müstahsil makbuzu: [Turkcell e-Şirket](https://www.turkcellesirket.com/blog/e-mustahsil-makbuzu-sikca-sorulan-sorular), [Efehal](https://www.efehal.com/mustahsil-stopaj-hesaplama)

Uzman Muhasebe ve ISFA sayfaları tam olarak okundu; diğerleri arama özetleri üzerinden kullanıldı.

## 10. Uzman Onay Listesi

- [ ] KDV oranları ve oran seçim tarihi
- [ ] Tevkifat kataloğu, işlem kodları, alıcı listesi ve alt sınır
- [ ] 2027 hadleri (yıl sonu tebliğleri yayımlanınca)
- [ ] Serbest meslek ve müstahsil stopaj oranları
- [ ] Half-Even yuvarlamanın e-Belge uyumu
- [ ] Yuvarlama ve kur farkı hesapları, kullanılacak kur türü
- [ ] Geç gelen belgelerde dönem ve KDV indirimi
