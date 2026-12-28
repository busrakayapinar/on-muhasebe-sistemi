# API Kuralları

- **Sürüm:** 0.1
- **Tarih:** 2026-12-23
- **Kapsam:** NestJS API'nin tüm dış uçları

## 1. URL Standardı

Kök yol: `/api/v1`

```text
/api/v1/auth/login                                          tenant öncesi
/api/v1/companies                                           tenant kapsamlı
/api/v1/companies/{companyId}/journal-entries               şirket kapsamlı
/api/v1/companies/{companyId}/journal-entries/{id}/post     iş eylemi
/api/v1/platform/tenants                                    yalnızca PlatformAdmin
```

- Kaynak adları İngilizce, çoğul ve `kebab-case`; JSON alanları `camelCase`.
- `tenantId` URL'de, gövdede veya başlıkta kabul edilmez; aktif tenant sunucudaki oturumdan gelir. Tek istisna `/platform` uçlarıdır.
- `companyId` yalnızca seçimdir, yetki kanıtı değildir. Her istekte üyelik ve izin veritabanından doğrulanır.
- URL ve sorgu dizesine VKN, TCKN, e-posta, IBAN veya token yazılmaz. Bunlarla arama yapan liste `POST .../search` ucudur; yalnızca okur ve `Idempotency-Key` istemez.
- Kırıcı değişiklik `/api/v2` gerektirir. İsteğe bağlı alan eklemek kırıcı değildir.

| Metot | Kullanım | Başarı kodu |
|---|---|---|
| `GET` | Okuma, yan etkisiz | 200 |
| `POST` | Oluşturma / iş eylemi | 201 / 200 |
| `POST` (asenkron) | OCR, import, export | 202 + `jobId` |
| `PATCH` | Taslak veya ana veri güncelleme | 200 |
| `DELETE` | Yalnızca `DRAFT` ve kullanılmamış ana veri | 204 |

`POSTED` fiş için `PATCH` ve `DELETE` her zaman `409 JOURNAL_ENTRY_IMMUTABLE` döner. Düzeltme yolu `POST .../{id}/reverse` ucudur.

## 2. Veri Biçimleri

| Tür | Biçim | Örnek |
|---|---|---|
| Para | JSON **string**, en fazla 4 ondalık | `"1250.5000"` |
| Kur | JSON string, en fazla 8 ondalık | `"34.12345678"` |
| Para birimi | ISO 4217 | `"TRY"` |
| Tarih | `YYYY-MM-DD` | `"2026-12-23"` |
| Zaman damgası | ISO 8601, UTC | `"2026-12-23T09:30:00Z"` |
| Kimlik | UUID | |
| Enum | `UPPER_SNAKE_CASE` | `"SOFT_CLOSED"` |

Para alanı JSON `number` gelirse `400 VALIDATION_FAILED` döner. Şemada olmayan alanlar reddedilir (Zod `.strict()`).

Tekil yanıt kaynağın kendisidir. Liste yanıtı `{ "data": [], "page": {} }` biçimindedir.

## 3. Standart Hata Yanıtı

Tüm hatalar aynı dört alanı taşır:

```json
{
  "code": "JOURNAL_UNBALANCED",
  "message": "Fişin borç ve alacak toplamları eşit değil.",
  "details": [
    { "field": "lines", "issue": "UNBALANCED", "meta": { "difference": "0.0100" } }
  ],
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
}
```

- `code`: Sabit ve makine tarafından okunur; istemci mantığı yalnızca buna dayanır.
- `message`: Kullanıcıya gösterilebilir Türkçe metin.
- `details`: Her zaman dizi; ayrıntı yoksa `[]`.
- `traceId`: OpenTelemetry izi; loglarla eşleşir.
- Yanıta stack trace, SQL, tablo adı, sır veya kişisel veri konmaz.

| HTTP | `code` | Durum |
|---|---|---|
| 400 | `VALIDATION_FAILED` | Biçim veya şema hatası |
| 400 | `IDEMPOTENCY_KEY_REQUIRED` | Zorunlu başlık eksik |
| 401 | `UNAUTHENTICATED` | Oturum yok veya geçersiz |
| 400 | `LINK_INVALID` | E-posta veya davet bağlantısı geçersiz, kullanılmış ya da süresi dolmuş |
| 401 | `INVALID_CREDENTIALS` | E-posta veya parola hatalı |
| 401 | `MFA_CODE_INVALID` | MFA veya kurtarma kodu geçersiz |
| 401 | `MFA_REQUIRED` | MFA adımı tamamlanmamış |
| 401 | `PLATFORM_LOCKED` | Yönetim paneli açılmamış veya 15 dakikadır boşta |
| 401 | `WEBHOOK_SIGNATURE_INVALID` | Ödeme, gelen e-posta veya e-Fatura bildiriminin imzası geçersiz |
| 403 | `FORBIDDEN` | Kaynak görünür, izin yetersiz |
| 403 | `EMAIL_NOT_VERIFIED` | E-posta doğrulanmamış |
| 403 | `TENANT_REQUIRED` | Aktif tenant seçilmemiş veya üyelik kapalı |
| 403 | `FEATURE_DISABLED` | Bölüm bu hesap için kapalı (ADR-014) |
| 403 | `SUPPORT_NOT_APPROVED` | Destek erişimi onaysız, süresi dolmuş veya sonlandırılmış |
| 404 | `NOT_FOUND` | Kaynak yok **veya başka tenant/şirkete ait** |
| 409 | `JOURNAL_ENTRY_IMMUTABLE` | Onaylı fişi değiştirme denemesi |
| 409 | `ALREADY_REVERSED` | Fişin ters kaydı zaten var |
| 409 | `ENTRY_NOT_POSTED`, `REVERSAL_NOT_REVERSIBLE` | Taslağın veya ters kaydın ters kaydı istenmiş |
| 409 | `ENTRY_SOURCE_MANAGED` | Başka işlemin (belge, tahsilat, virman, çek) oluşturduğu taslak elle düzenlenemez |
| 409 | `DOCUMENT_ALREADY_EXISTS` | Aynı numaralı belge kayıtlı |
| 409 | `DOCUMENT_HAS_PAYMENTS` | Eşleştirmesi olan belgenin ters kaydı alınamaz |
| 409 | `PERIOD_LOCKED` | Kilitli dönem geri açılamaz |
| 409 | `TREASURY_HAS_BALANCE` | Bakiyesi olan kasa/banka kapatılamaz |
| 409 | `CHEQUE_PENDING_APPROVAL`, `CHEQUE_TRANSITION_INVALID`, `CHEQUE_HAS_LATER_MOVEMENT` | Onay bekleyen fiş, geçersiz durum geçişi veya sonraki işlem var |
| 409 | `VERSION_CONFLICT` | Taslak başkası tarafından değiştirilmiş |
| 409 | `COMPANY_ALREADY_EXISTS` | Vergi numarası tenant içinde kayıtlı |
| 409 | `ALREADY_MEMBER`, `MEMBER_DISABLED` | Davet edilen kişi zaten üye veya üyeliği kapalı |
| 409 | `COUNTERPARTY_ALREADY_EXISTS` | Vergi numarası şirketin cari kartlarında kayıtlı |
| 409 | `COUNTERPARTY_IN_USE` | Hareketi olan cari kart silinemez |
| 409 | `TAX_RATE_OVERLAP` | Aynı vergide bu tarihte veya sonrasında başlayan oran var |
| 409 | `LAST_OWNER` | Son `TenantOwner` kaldırılamaz |
| 409 | `MFA_ALREADY_ENABLED` | MFA zaten açık |
| 409 | `IDEMPOTENCY_IN_PROGRESS` | Aynı anahtarlı istek sürüyor |
| 409 | `OCR_STATE_INVALID` | Belge okunuyor veya incelemesi tamamlanmış |
| 409 | `DUPLICATE_SUSPECTED` | Benzer belge var; `acceptDuplicate` ile onaylanmalı |
| 409 | `QUOTA_EXCEEDED` | Plan sınırı dolu; `details[0]` ölçütü, kullanımı ve sınırı taşır. Yalnızca yeni ekleme durur |
| 409 | `SUBSCRIPTION_ACTIVE`, `SUBSCRIPTION_CANCELED` | Yenilenen abonelik var veya zaten iptal edilmiş |
| 409 | `PLAN_NOT_FOR_SALE`, `CHECKOUT_INCOMPLETE` | Planın fiyatı yok veya ödeme adımı bitmemiş |
| 409 | `EXPORT_IN_PROGRESS` | Veri paketi zaten hazırlanıyor |
| 409 | `SUPPORT_STATE_INVALID` | Destek talebinin durumu bu işleme uygun değil |
| 409 | `STATEMENT_ALREADY_IMPORTED`, `STATEMENT_IN_USE` | Ekstrede yeni hareket yok veya eşleşmiş hareketi olduğu için silinemez |
| 409 | `BANK_LINE_NOT_OPEN`, `BANK_LINE_NOT_MATCHED`, `BANK_MATCH_INVALID` | Hareket başkası tarafından işlenmiş veya fiş hareketle uyuşmuyor |
| 409 | `BANK_RULE_INACTIVE`, `RULE_PREVIEW_STALE`, `RULE_RUN_UNDONE` | Kural kapalı, önizleme eskimiş veya uygulama geri alınmış |
| 409 | `EINVOICE_ALREADY_SENT` | Fatura entegratöre verilmiş |
| 413 | `FILE_TOO_LARGE` | Belgede 15 MB, toplu aktarmada 2 MB sınırı aşıldı |
| 422 | `JOURNAL_UNBALANCED` | Borç ≠ Alacak |
| 422 | `ALLOCATION_EXCEEDS_DOCUMENT`, `ALLOCATION_EXCEEDS_ENTRY` | Eşleştirme, belgenin veya tahsilatın kalanını aşıyor |
| 422 | `FILE_INVALID` | Yüklenen içerik yok, türüyle uyuşmuyor veya reddedilmiş |
| 422 | `OCR_TOTAL_MISMATCH` | Hesaplanan toplam belgedekinden farklı; `acceptDifference` ile onaylanmalı |
| 422 | `WITHHOLDING_NOT_SUPPORTED` | Tevkifatlı belge kaydedilemez |
| 422 | `EXPORT_TOO_LARGE` | Ekstre veya yevmiye taslağı aralığı tek dosya için fazla büyük |
| 422 | `IMPORT_FILE_INVALID`, `IMPORT_HAS_ERRORS`, `IMPORT_ROW_FAILED` | Dosya veya satır hatalı; hiçbir kayıt yazılmaz. `details[].field` satırı `rows.N` olarak verir |
| 422 | `STATEMENT_ACCOUNT_MISMATCH` | Dosyadaki IBAN veya para birimi seçilen hesaba ait değil |
| 422 | `EINVOICE_NOT_READY` | Onaylı satış faturası değil veya vergi numarası eksik |
| 422 | `PERIOD_CLOSED` | Dönem kayda kapalı |
| 422 | `PERIOD_OVERRIDE_REQUIRED` | Dönem `SOFT_CLOSED`; yetkili kullanıcı gerekçe yazmalı |
| 422 | `PERIOD_NOT_ENDED` | Bitmemiş dönem kilitlenemez |
| 422 | `ACCOUNT_MISSING`, `ACCOUNT_NOT_POSTABLE` | Hesap planda yok veya doğrudan kayda kapalı |
| 422 | `TREASURY_CURRENCY_MISMATCH` | Tutar kasa/banka hesabının para biriminde değil |
| 422 | `EXCHANGE_RATE_MISSING` | Tarih için en fazla 10 günlük kur kaydı yok |
| 422 | `TCMB_RATE_NOT_FOUND`, `TCMB_REQUIRES_TRY` | Bülten yok veya şirketin ana para birimi TRY değil |
| 422 | `IDEMPOTENCY_KEY_REUSED` | Aynı anahtar, farklı istek |
| 429 | `RATE_LIMITED` | `Retry-After` başlığıyla |
| 500 | `INTERNAL_ERROR` | Beklenmeyen hata |
| 503 | `TCMB_UNAVAILABLE` | TCMB kur hizmetine ulaşılamıyor |
| 503 | `BILLING_UNAVAILABLE` | Ödeme sağlayıcısı kapalı veya yanıt vermiyor |
| 503 | `INBOX_DISABLED`, `EINVOICE_UNAVAILABLE` | Özellik kapalı veya sağlayıcı yanıt vermiyor |
| 503 | `SERVICE_UNAVAILABLE` | Veritabanı veya Redis erişilemez |

Başka tenant'a ait kaynak için `404` dönülür; kaynağın varlığı sızdırılmaz.

## 4. Sayfalama

| Yöntem | Nerede |
|---|---|
| **Cursor** (varsayılan) | Yevmiye, cari ekstre, kasa/banka hareketi, banka ekstresi hareketi, belge, denetim izi |
| **Offset** | Küçük ve yavaş değişen listeler: cari kart, kur, kullanıcı, çek/senet |
| **Yok** | Tamamı birlikte gereken listeler: hesap planı ağacı, vergi oranları, kasa/banka hesapları, mali dönemler |

Bir uç yalnızca bir yöntemi destekler.

### Cursor

`GET /api/v1/companies/{companyId}/journal-entries?limit=50&cursor=eyJ...`

```json
{ "data": [], "page": { "limit": 50, "nextCursor": "eyJ...", "hasMore": true } }
```

- `limit` varsayılan 50, en fazla 200.
- Sıralama her zaman benzersiz bir alanla biter: `transaction_date DESC, id DESC`.
- Cursor opak ve imzalıdır; son satırın sıralama değerini ve filtre özetini taşır. Filtre değişirse eski cursor `400` alır.
- Cursor yetki taşımaz; tenant ve şirket kontrolü her sayfada yeniden yapılır.
- Toplam sayı dönülmez.

### Offset

`?page=1&pageSize=50` (`pageSize` en fazla 100)

```json
{ "data": [], "page": { "page": 1, "pageSize": 50, "totalItems": 134, "totalPages": 3 } }
```

### Filtre ve sıralama

`?status=POSTED&dateFrom=2026-01-01&dateTo=2026-01-31&sort=-transactionDate`

Tarih aralığının iki ucu da dahildir. Sıralama alanları izinli listeyle sınırlıdır; bilinmeyen parametre `400` alır.

## 5. `Idempotency-Key`

**Zorunlu:** Durum değiştiren tüm `POST`, `PATCH` ve `DELETE` istekleri. **Muaf:** `/auth` ve `/platform` uçları (tenant kapsamı yoktur), sağlayıcının çağırdığı `/billing/webhooks`, `/billing/callbacks`, `/inbox/webhook` ve `/einvoice/webhooks`, doğal olarak tekrarlanabilen `/billing/checkouts/{id}/complete`.

Anahtarı istemci üretir (UUID v4). Aynı kullanıcı niyeti için yapılan her yeniden denemede aynı anahtar gönderilir.

| Durum | Yanıt |
|---|---|
| İlk istek | İşlenir, sonucu saklanır |
| Aynı anahtar + aynı istek, tamamlanmış | İlk yanıt + `Idempotency-Replayed: true` |
| Aynı anahtar + aynı istek, sürüyor | `409 IDEMPOTENCY_IN_PROGRESS` |
| Aynı anahtar + farklı istek | `422 IDEMPOTENCY_KEY_REUSED` |

**Uygulama kuralları**
- Benzersizlik kapsamı `(tenant_id, user_id, key)`. İstek özeti metot, yol ve gövdenin SHA-256 değeridir.
- Anahtar kaydı PostgreSQL'de, iş verisiyle **aynı transaction** içinde yazılır. Redis tek başına kullanılmaz.
- Transaction geri alınırsa anahtar da geri alınır; istemci aynı anahtarla yeniden deneyebilir.
- Yanıt kaydı 24 saat tutulur.
- Fişlerde ek ve süresiz koruma: `UNIQUE (tenant_id, company_id, idempotency_key)`.
- Tekrar oynatılan yanıttan önce kullanıcının yetkisi yeniden doğrulanır.
- Dış webhook'larda anahtar yerine sağlayıcının olay kimliği kullanılır; imza doğrulanır.

## 6. Eşzamanlılık

Taslak ve ana veri yanıtları `version` (tamsayı) taşır. `PATCH` isteği okuduğu `version` değerini gönderir; değer eskiyse `409 VERSION_CONFLICT` döner.

## 7. Güvenlik ve Asenkron İşler

- Oturum `HttpOnly`, `Secure`, `SameSite=Lax` cookie ile taşınır. Durum değiştiren isteklerde `Origin` başlığı izinli listeyle karşılaştırılır (CSRF).
- CORS'ta `*` kullanılmaz.
- Bütün uçlarda kullanıcı ve IP başına dakikalık sınır vardır; aşımda `429` ve `Retry-After` döner. Redis kapalıysa genel sınır uygulanmaz, giriş ve MFA sınırları isteği reddeder (ADR-014).
- Finansal yanıtlar `Cache-Control: no-store` döner.
- Belge yükleme: API imzalı URL verir → istemci dosyayı private bucket'a yükler → istemci tamamlandı bildirir → sunucu boyut, magic-byte ve hash kontrolünü kendisi yapar. İmzalı URL 5 dakika geçerlidir. OCR'da ayrı iş kaydı yoktur: `202` yanıtı belge `id` değerini döner, durum `GET /document-files/{id}` ile izlenir (ADR-009).
- Uzun işler `202` ve `{ "jobId": "..." }` döner. Durum `GET /api/v1/companies/{companyId}/jobs/{jobId}` ile izlenir: `QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`.

## 8. Yeni Uç Kontrol Listesi

- [ ] Üç guard da çalışıyor ve gerekli izin [RBAC_MATRIX.md](RBAC_MATRIX.md) içinde tanımlı
- [ ] Kimlik alan uç `idor.test.ts` içindeki `TARGETS` listesine eklendi (eklenmezse test kırılır)
- [ ] Dışarı istek atan yeni dosya `owasp.test.ts` listesine, adresin nereden geldiği incelenerek eklendi
- [ ] Para alanları string
- [ ] Yazma ucunda idempotency tekrar testi var
- [ ] Hata yanıtı dört alanlı
- [ ] Mutasyon `audit_logs` kaydı üretiyor
