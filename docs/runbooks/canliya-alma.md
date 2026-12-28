# Canlıya Alma ve İşletim Rehberi

Kurulum tek sunuculudur: `docker-compose.prod.yml`. Karar ve sınırları: ADR-014.

## 1. Yayından önce verilecek kararlar

Bunlar kodla çözülemez; tamamlanmadan gerçek müşteri verisi alınmaz.

- [ ] Barındırma sağlayıcısı ve veri konumu (Türkiye / AB): karşılaştırma ve öneri `docs/runbooks/barindirma-secimi.md` `[UZMAN ONAYI]`
- [ ] Alan adı ve DNS
- [ ] Hizmet ve veri işleme sözleşmesi (DPA) `[UZMAN ONAYI]`
- [ ] `/legal` sayfasındaki taslağın hukukçu tarafından tamamlanması; ardından `packages/shared/src/legal.ts` sürümü artırılır ve sayfadaki taslak uyarısı kaldırılır `[UZMAN ONAYI]`
- [ ] SMTP sağlayıcısı (SPF, DKIM, DMARC kayıtlarıyla)
- [ ] Sentry projesi ve uptime izleme hesabı
- [ ] iyzico canlı anahtarı alınacaksa önce sandbox'ta uçtan uca ödeme denemesi (3D Secure ekranı dahil; CSP yalnızca `*.iyzipay.com` adreslerine izin verir)

## 2. Sunucu

- En az 4 çekirdek, 8 GB bellek, 80 GB SSD. Docker 28+.
- Güvenlik duvarında yalnızca 80 ve 443 herkese açık; SSH yalnızca anahtar ile ve sınırlı adresten.
- İşletim sistemi güvenlik güncellemeleri otomatik.
- Disk şifrelemesi açık.

## 3. Dosya deposu (S3)

- [ ] Belge bucket'ı: herkese kapalı, **sürümleme açık**, sunucu tarafı şifreleme açık
- [ ] CORS: yalnızca `WEB_ORIGIN`, yalnızca `GET` ve `PUT`, izinli başlık `content-type`
- [ ] Eski sürümler için yaşam döngüsü kuralı (saklama süresi `[UZMAN ONAYI]`)
- [ ] Yedek bucket'ı: **ayrı** bucket, **ayrı** anahtar, tercihen ayrı sağlayıcı; silmeye karşı kilit (object lock)
- [ ] API anahtarının yetkisi yalnızca belge bucket'ında `GetObject`, `PutObject`, `DeleteObject`, `ListBucket`; sürüm silme yetkisi yok

## 4. Sırlar

1. `docker/production.env.example` dosyasını **depo dışına** kopyalayıp doldurun; dosya izni yalnızca sahibine okuma.
2. `APP_SECRET_KEY` ve `BACKUP_CIPHER_PASS` değerlerini sunucudan ve yedekten ayrı bir parola kasasına, iki kişinin erişebileceği şekilde koyun.
   - `BACKUP_CIPHER_PASS` kaybolursa yedekler açılamaz.
   - `APP_SECRET_KEY` kaybolursa kayıtlı MFA kurulumları açılamaz; bütün kullanıcılar MFA'yı yeniden kurar.
3. Pilot süresince `REGISTRATION_ALLOWLIST` **dolu** olmalıdır. Boşsa kayıt herkese açılır.

`APP_SECRET_KEY` sızarsa: yeni anahtar yazılır, bütün oturumlar kapatılır ve etkilenen kullanıcıların MFA'sı `docs/runbooks/mfa-kurtarma.md` ile sıfırlanır. Çoklu anahtarla kesintisiz değişim desteklenmez.

## 5. İlk kurulum

```powershell
docker compose -f docker-compose.prod.yml --env-file C:/guvenli/production.env up -d --build --wait
```

Sıra kendiliğindendir: veritabanı → migration → API → web → Caddy (TLS sertifikası). İlk tam yedek hemen alınır.

- [ ] `https://ALAN/api/v1/health` yanıtında `database`, `redis` ve `storage` değerleri `up`
- [ ] `docker compose … ps` çıktısında `backup` dahil bütün servisler `healthy`
- [ ] Tarayıcı konsolunda CSP hatası yok; belge yükleme çalışıyor
- [ ] Kayıt, e-posta doğrulama ve MFA kurulumu gerçek posta kutusuyla denendi
- [ ] Yönetici atandı: `docker compose … run --rm migrate node scripts/grant-platform-admin.mjs <e-posta>`

## 6. İzleme

| İzlenen | Nasıl | Alarm |
|---|---|---|
| Uygulama | Uptime aracı, dakikada bir `/api/v1/health` | 2 ardışık hata |
| Dosya deposu | Aynı yanıtta `"storage":"up"` metni | Metin yoksa |
| Hatalar | Sentry (`SENTRY_DSN`); yalnızca hata türü, kod konumu ve istek kimliği gider | Yeni hata türü |
| Kuyruklar, 5xx sayısı | `/admin` paneli | Başarısız iş veya biriken kuyruk |
| Yedek | `backup` servisinin sağlık durumu | `unhealthy` (26 saattir yedek yok) |
| Disk | Sunucu izleme | %80 |

Kullanıcı hata bildirirse ekrandaki istek kimliği (`traceId`) loglarda ve Sentry'de aranır.

## 7. İstek sınırları ve WAF

- Uygulama: giriş, MFA, e-posta ve kayıt uçlarının kendi sınırları vardır. Bütün uçlarda kullanıcı başına dakikada 600, IP başına 3.000 istek (`API_RATE_LIMIT_*`).
- Caddy en fazla 40 MB gövde kabul eder ve istek hızını sınırlamaz.
- Öne CDN/WAF konursa Caddy'ye `trusted_proxies` eklenmelidir. Eklenmezse bütün istekler aynı adresten görünür ve IP sınırı herkesi birlikte keser.
- WAF önerisi: ülke kısıtı gerekmiyorsa yalnızca yönetilen OWASP kuralları; `/api/v1/*/webhooks` ve `/api/v1/inbox/webhook` için sağlayıcı IP listesi.

## 8. Yeni sürüm

1. CI yeşil olmalı.
2. Migration geriye uyumlu olmalı: eski API, yeni şemayla çalışabilmelidir.
3. Yedek al: `docker compose … exec backup pgbackrest backup --type=diff`
4. `IMAGE_TAG` yeni sürüme çevrilir, `up -d --build --wait` çalıştırılır. API yeniden başlarken birkaç saniyelik kesinti olur.
5. Sorun varsa `IMAGE_TAG` eski değere çevrilir. Migration geri alınmaz; düzeltme yeni migration ile yapılır.

## 9. Kademeli erişim (pilot)

- `/admin` → Hesaplar ekranında her hesap için şu bölümler açılıp kapatılır: asistan, belge okuma, e-posta ile belge, banka mutabakatı, e-Fatura.
- Kapalı bölüm menüde görünmez ve API'de `403 FEATURE_DISABLED` döner. Temel muhasebe kapatılamaz.
- `NEW_TENANT_DISABLED_FEATURES` yeni hesapların hangi bölümlerle kapalı başlayacağını belirler.

Önerilen sıra: 1. hafta yalnızca temel muhasebe → 2. hafta belge okuma → 3. hafta banka mutabakatı → sonra asistan ve e-posta. Bir sonrakine geçiş ölçütü: açık kritik hata yok, defter mutabık.

## 10. Olay müdahalesi

1. Etkiyi durdur: ilgili hesabı askıya al veya bölümü kapat. Genel durumda `docker compose … stop caddy`.
2. Kanıtı koru: logları ve `audit_logs` tablosunu dışa al; hiçbir şeyi silme.
3. Veri ihlali şüphesinde hukuk sorumlusuna hemen haber ver; KVKK bildirim süresi 72 saattir. `[UZMAN ONAYI]`
4. Veri bozulduysa `docs/runbooks/yedek-ve-geri-yukleme.md`.
