# ADR-005: Kimlik, Oturum ve RLS Uygulama Kararları

- **Tarih:** 2026-12-23
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 3

## Bağlam

ADR-002 izolasyon ilkesini belirledi. Faz 3'te girişin tenant bilinmeden nasıl yapılacağı, yetkinin nasıl zorunlu kılınacağı ve sınırlı veritabanı rolüyle nasıl çalışılacağı netleşti.

## Karar

1. **RLS bağlamı:** `withTenantContext` kullanıcı, tenant ve (varsa) şirketi kurar. Şirket kuruluysa aynı tenant'ın diğer şirketleri de görünmez.
2. **Girişte istisna yok:** Kimlik bilinmeden önce yalnızca aranan e-postanın veya token özetinin tek satırı açılır (`app.lookup_email`, `app.lookup_token_hash`). `SECURITY DEFINER` veya `BYPASSRLS` kullanılmaz.
3. **Varsayılan kapalı uçlar:** Her uç `@Public`, `@PartialSession`, `@SignedIn`, `@TenantMember` veya `@RequirePermission` taşır; taşımayan uç `403` döner.
4. **Oturum:** Rastgele token cookie'de, SHA-256 özeti veritabanındadır. Süre 12 saat, MFA adımı eksikken 15 dakikadır. MFA sonrasında token yenilenir.
5. **E-posta doğrulama parolayı da ister.** Aksi hâlde başkasının adresiyle açılmış hesabı, adresin sahibi farkında olmadan onaylayabilirdi.
6. **Parola sıfırlama** (kullanıcı isteğiyle eklendi) tüm oturumları kapatır, MFA'yı kapatmaz.
7. **E-posta bağlantılarında token `#` sonrasındadır;** tarayıcı bunu sunucuya göndermez, loglara düşmez.
8. **TOTP** için paket yerine Node `crypto` ile küçük bir uygulama yazıldı; RFC 6238 test değerleriyle doğrulanır.
9. **Denetim kaydı**, anlattığı değişiklikle aynı transaction'da yazılır. `AuditLogInterceptor` IP özetini taşır ve kayıt bırakmayan mutasyonu geliştirme ortamında hataya çevirir.
10. **`PlatformAdmin`** yalnızca `pnpm admin:grant` komutuyla atanır; uygulama rolünün bu kolona yazma yetkisi yoktur.
11. **Ek tablolar:** `user_tokens`, `mfa_recovery_codes`, `invitations`.
12. **Tenant seçimi** `POST /auth/active-tenant` gövdesindeki `tenantId` ile yapılır. Bu bir yetki kanıtı değildir; üyelik doğrulanıp oturuma yazılır.

## Alternatifler ve Neden Elendikleri

- **JWT:** Oturum anında kapatılamaz.
- **`SECURITY DEFINER` giriş fonksiyonu:** Tek hatası bütün kullanıcı tablosunu açar.
- **E-posta doğrulamadan sonra parolasız giriş:** 5. maddedeki hesap ele geçirme yolunu açar.

## Sonuçlar ve Riskler

- **Risk — `APP_SECRET_KEY`:** Kaybolursa MFA kurulumları açılamaz. Yedekleme ve anahtar yenileme Faz 12'de ele alınmalı.
- **Risk — istemci IP'si:** Next.js, istemcinin yazdığı `X-Forwarded-For` başlığını olduğu gibi iletir. Bu yüzden `TRUST_PROXY` kapalı gelir ve bütün istekler tek IP görünür. Canlıda, bu başlığı ezen bir ön sunucu arkasında açılmalıdır; açılmazsa 5 hatalı deneme hesabı herkes için 15 dakika kilitler ve IP sınırları tüm kullanıcılar için ortak işler.
- **Risk — kayıp telefon ve kodlar:** Kendi kendine kurtarma yolu yoktur; destek süreci Faz 10'da tanımlanmalı.
- **Risk — e-posta:** Gönderim kuyruksuzdur; sunucu o anda kapanırsa e-posta kaybolur, kullanıcı yeniden ister. Metinler yalnızca Türkçedir. Gerçek sağlayıcı canlıya geçişten önce seçilmeli.
- **Not:** Aynı tenant'ın üyeleri `users` satırlarını veritabanı düzeyinde görür; parola özeti gibi alanların API yanıtına konmaması uygulama katmanının görevidir.
