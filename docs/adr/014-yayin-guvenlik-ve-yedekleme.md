# ADR-014: Yayın Kurulumu, Sertleştirme ve Yedekleme

- **Tarih:** 2026-12-28
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 12

## Bağlam

Ürün 3-5 pilot işletmeyle yayına çıkacak. Kurulumu tek kişi işletebilmeli, bir yedekten geri dönüş denenmiş olmalı ve yeni bir uç eklendiğinde tenant izolasyonu elle hatırlanmaya bağlı kalmamalıdır.

## Karar

### Güvenlik

1. **IDOR testi uç listesini uygulamadan okur.** Kimlik alan her uç, başka hesabın kaydıyla denenir. Listeye eklenmeyen yeni uç testi kırar.
2. **CSP her yanıtta yeni nonce taşır** (`strict-dynamic`). Bu yüzden sayfalar önceden üretilmez, istekte çizilir. `style-src` satır içi stile izin verir; bileşen kitaplığı bunu gerektirir. Ödeme formu için yalnızca `*.iyzipay.com` açıktır.
3. **Genel istek sınırı iki kademelidir:** oturumdan önce IP, sonra kullanıcı. Redis kapalıysa genel sınır uygulanmaz ve istek geçer; giriş ve MFA sınırları ise isteği reddeder. IP sınırı yalnızca `TRUST_PROXY=true` iken çalışır; yoksa herkes aynı adresten görünür.
4. **Hata bildirimi Sentry SDK'sı olmadan yapılır.** Dışarı yalnızca hata türü, kod konumu ve istek kimliği gider; ileti gitmez, çünkü veritabanı hatası sorgu parametrelerini taşır. SDK ayrıca derleme araçlarını (webpack dahil) üretim görüntüsüne getiriyordu.

### Kademeli erişim

5. Kapalı bölümler `tenants.disabled_features` sütunundadır ve yalnızca platform yöneticisi değiştirir; veritabanı tetikleyicisi de bunu zorlar. Kontrol üyelik okunurken yapılır, ek sorgu yoktur. Temel muhasebe kapatılamaz.
6. Pilotta kayıt, izin listesiyle sınırlıdır (`REGISTRATION_ALLOWLIST`). Listede olmayan adrese aynı yanıt döner; durumu yalnızca posta kutusunun sahibi öğrenir.
7. Yasal metin kabulü sürümüyle, kullanıcı başına ve değiştirilemez biçimde saklanır. Metin taslaktır. `[UZMAN ONAYI]`

### Kurulum

8. Tek sunucu, Docker Compose. Dışarıya yalnızca Caddy açıktır; TLS sertifikasını kendisi yeniler. Veritabanı, Redis ve ses tanıma internete çıkışı olmayan ağdadır.
9. Migration ayrı ve kısa ömürlü bir kapsayıcıda, API ile aynı görüntüden çalışır; çalışan API, tablo sahibinin parolasını hiç görmez. Üretim görüntüsü kilit dosyasından kurulur (`pnpm deploy` kilidi okumadığı için kullanılmaz).
10. Kapsayıcılar salt okunur dosya sistemiyle, ayrıcalıksız çalışır.
11. API iki kopya çalışır (`API_REPLICAS`); Node tek çekirdek kullanır. Kopyalar arasında bellekte paylaşılan durum yoktur.
12. Yük testinin gösterdiği sorgu kararları: JIT kapalıdır; toplu ekranlar `document_states` görünümünü satır satır okumak yerine şirketi bir kez toplar; hesap-şirket bağımlılığı genişletilmiş istatistikle tanıtılır. Ölçümler: [tatbikat kayıtları](../runbooks/tatbikat-kayitlari.md).

### Yedekleme

13. pgBackRest: haftalık tam, günlük fark, sürekli WAL. Yedek sunucuda AES-256 ile şifrelenir. `archive_timeout=300` ile RPO en kötü durumda yaklaşık 5 dakikadır.
14. Belgeler bucket sürümlemesiyle korunur. Yedekler ayrı bucket ve ayrı anahtarladır.
15. Tatbikat betiklidir (`tools/rehearsal.mjs`): yedekten sonra yazılan kaydın geri geldiğini, hedef andan sonrakinin gelmediğini, satır sayılarını ve borç = alacak eşitliğini denetler.

## Alternatifler ve Neden Elendikleri

- **Kubernetes:** Pilot ölçeğinde işletim yükü kazancından büyüktür.
- **`pg_dump` ile gecelik yedek:** RPO 24 saat olurdu.
- **Yönetilen PostgreSQL:** Geçerli bir seçenektir; barındırma kararı verilince yeniden değerlendirilir. Uygulama değişmez, yalnızca `postgres` ve `backup` servisleri kalkar.
- **Hash tabanlı CSP:** Next.js'in akış script'leri her sayfada değişir.

## Sonuçlar ve Riskler

- **Olumlu:** Yayın kurulumu ve geri yükleme aynı bilgisayarda, gerçek müşteri verisi olmadan denenebilir.
- **Risk — tek sunucu:** Sunucu arızasında yedekten dönülene kadar hizmet durur.
- **Risk — kesinti:** Sürüm geçişinde API birkaç saniye yanıt vermeyebilir; Compose kopyaları sırayla değiştirmez.
- **Risk — ölçüm:** Yük testi ve tatbikat geliştirme bilgisayarında yapıldı; gerçek sunucuda yinelenmelidir.
- **Risk — anahtar:** `APP_SECRET_KEY` kesintisiz değiştirilemez; değişirse MFA kurulumları yenilenir.
- **Açık — ödeme formu:** CSP, iyzico'nun gerçek formuyla denenmedi; sandbox anahtarı gerekir.
- **Açık — pilot:** Barındırma, alan adı, sözleşmeler ve pilot işletmeler ürün sahibinin kararını bekler.
