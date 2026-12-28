# Açılış Bakiyesi Aktarım Rehberi (Pilot)

Pilot işletme, eski sistemindeki son durumu tek bir tarihle devralır. Örnekte geçiş tarihi **1 Ocak**'tır.

> Açılış fişini mali müşavir hazırlar veya onaylar. `[UZMAN ONAYI]`

## 1. Hazırlık

- Geçiş tarihinden önceki günün **kesin mizanı** (alt hesap ayrıntısıyla)
- Cari listesi ve her carinin açık faturaları
- Kasa sayımı ve o günün banka ekstreleri
- Portföydeki çek ve senetler

Kontrol: mizanda borç toplamı alacak toplamına eşit olmalı. Eşit değilse aktarıma başlanmaz.

## 2. Sıra

1. **Şirket** oluşturulur, varsayılan hesap planı kendiliğinden gelir. Gelir, gider, stok ve sabit kıymet hesaplarının altına *Hesap planı → Alt hesap ekle* ile hesap açılır; bu, o hesaba ilk kayıt girilmeden **önce** yapılmalıdır.
2. **Kasa ve banka hesapları** *Kasa ve banka* ekranından açılır; her biri kendi alt hesabını oluşturur.
3. **Cari kartlar** *Toplu aktarma* ekranından Excel ile yüklenir. Önizlemede hatalı satır varsa hiçbir kayıt yazılmaz.
4. **Açılış fişi** *Yevmiye* ekranından tek fiş olarak girilir (açıklama: "Açılış fişi").
   - Alıcı ve satıcı satırlarında **cari seçilir**; yoksa cari ekstresi boş görünür.
   - Portföydeki çek ve senetlerin tutarı (101, 121, 103, 321) bu fişe **yazılmaz**; 5. adımda girilir.
   - Fişin dengesi, çeklerin karşılığı kadar 120/320 satırlarında kalır.
5. **Çek ve senetler** *Çek ve senet* ekranından, geçiş tarihi "alınış tarihi" yazılarak girilir. Kayıt 120/320'yi kapatıp çek hesabını açar.
6. Açık faturalar vadesine göre izlenecekse carinin toplamı yerine **fatura fatura** *Gelir ve gider* ekranından girilir ve bu tutar açılış fişinden düşülür.
   - Dikkat: belge girişi gelir ve KDV de yazar. Önceki yılın faturası bu yolla girilirse bu yılın gelirini şişirir. Varsayılan yol 4. adımdaki cari bakiyesidir.

## 3. Doğrulama

- [ ] *Raporlar → Yevmiye hazırlık taslağı* borç ve alacak toplamları eşit
- [ ] Kasa ve banka bakiyeleri sayım ve ekstreyle aynı
- [ ] En büyük 10 carinin ekstre bakiyesi eski sistemle aynı
- [ ] Çek ve senet portföy toplamı listeyle aynı
- [ ] Mali müşavir sonucu yazılı olarak onayladı

Hata bulunursa fiş silinmez; ters kaydı alınır ve doğrusu yeniden girilir.

## 4. Dönemi kapatma

Doğrulamadan sonra geçişten önceki dönem *Dönemler* ekranından kapatılır. Eski sisteme salt okunur erişim, yasal saklama süresi boyunca korunur. `[UZMAN ONAYI]`
