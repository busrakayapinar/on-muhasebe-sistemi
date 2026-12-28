# ADR-006: Hesap Planı, Cari Kart, Vergi ve Kur Kararları

- **Tarih:** 2026-12-27
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 4

## Bağlam

`ARCHITECTURE.md` vergi oranını tenant, kuru sistem geneli olarak tanımlıyordu. RBAC matrisi ise `tax.manage` iznini şirket rolüne veriyor. Bir şirketin muhasebecisi, sistem geneli bir satırı yazabilseydi başka müşterilerin kurunu da değiştirirdi.

## Karar

1. **Kurlar şirket kapsamlıdır.** Elle girilen ve TCMB'den alınan kur yalnızca o şirkete yazılır. Çift ve gün başına tek satır vardır; yeniden giriş satırı düzeltir, eski değer denetim izinde kalır. TCMB aktarımı elle girilen kuru ezmez.
2. **Vergi oranları iki katmanlıdır.** Sistem oranlarını (KDV) herkes okur, uygulama rolü değiştiremez. Şirket aynı kodla kendi oranını girerse o tarihten sonra şirket oranı geçerlidir. Yeni şirkete oran kopyalanmaz; sistem oranları kendiliğinden görünür.
3. **Geçmiş oran korunur.** Yeni oran eskisinin `valid_to` alanını bir kez kapatır. Tarih çakışmasını `EXCLUDE` kısıtı, geçmişin değişmesini tetikleyici ve kolon düzeyinde yetki engeller. `valid_to` günü aralığa dahildir.
4. **Varsayılan hesap planı şirketle aynı transaction'da yazılır.** Önceden açılmış şirketler `POST .../accounts/load-defaults` ile yükler.
5. **TCMB kuru döviz alıştır;** bülten yoksa en fazla 10 gün geriye gidilir ve bültenin gerçek tarihi saklanır. İstek transaction dışında, IPv4 üzerinden yapılır.
6. **Cari arama `POST .../counterparties/search` ucudur.** Aranan metin VKN olabilir ve URL'ye kişisel veri yazılmaz.
7. **VKN, TCKN ve IBAN** kontrol hanesiyle doğrulanır; aynı kural şirket vergi numarasında da geçerlidir.
8. **Şirket ana para birimi** TRY, USD, EUR veya GBP olabilir.
9. **Kullanıcı yalnızca belge kategorilerini böler** (770 → 770.01). Sistemin kendisine kayıt yaptığı hesaplar (120, 191, 646 gibi) bölünemez. Kaydı veya banka kuralı olan hesap da ilk kez bölünemez: alt hesabı olan hesaba kayıt yapılamadığından eski taslaklar onaylanamaz, ters kayıt alınamazdı. (28.12.2026)

## Alternatifler ve Neden Elendikleri

- **Sistem geneli kur tablosu:** Bir şirketin elle girişi diğer müşterileri etkiler.
- **Oranları her şirkete kopyalamak:** Mevzuat değişince her şirketin ayrı güncellenmesi gerekir.

## Sonuçlar ve Riskler

- **Cari bakiye:** Yevmiye defteri Faz 5'te geldiğinden API bakiyeyi `0.0000` döner. Faz 5, `CounterpartyService` içindeki sabiti `journal_lines` toplamıyla değiştirmelidir.
- **Ertelendi:** `withholding_rates` ve `statutory_limits` Faz 4 görev listesinde yoktu ve henüz kullanan özellik yok. Tevkifat hesabı `packages/shared` içindedir; tablolar belge girişiyle birlikte eklenmelidir.
- **`[UZMAN ONAYI]`:** Hesap planının kapsamı, KDV oranları, Half-Even yuvarlama ve döviz alış kurunun kullanımı mali müşavirce doğrulanmalı.
- **Eski veri:** Kontrol hanesi hatalı vergi numarası taşıyan şirket, numara düzeltilmeden güncellenemez.
