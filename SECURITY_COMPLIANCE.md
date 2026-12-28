# Güvenlik, KVKK ve Mevzuat Kontrol Listesi

> Bu belge teknik güvenlik ve uyumluluk kontrol listesidir. Hukuki ve mali müşavirlik onayı gerektiren maddeler `[UZMAN ONAYI]` etiketiyle işaretlenmiştir.

## 1. Çok Kiracılı (Multi-Tenant) İzolasyon
- [x] JWT/Session içindeki `user_id` üzerinden sunucu tarafında `tenant_id` ve `company_id` üyelik doğrulaması yapılıyor.
- [x] PostgreSQL tablolarında `ENABLE ROW LEVEL SECURITY` ve `FORCE ROW LEVEL SECURITY` aktif.
- [x] Drizzle ORM sorguları `withTenantContext(tenantId, async (tx) => ...)` sarmalayıcısı dışında çalıştırılamıyor.
- [x] Redis anahtarları `t:{tenantId}:c:{companyId}:...` formatında izole ediliyor.
- [x] S3 nesne yolları `tenants/{tenantId}/companies/{companyId}/...` yapısında ve public erişime tamamen kapalı.
- [x] Otomatik negatif test: Tenant A token'ı ile Tenant B'nin UUID'si gönderildiğinde `403 Forbidden` veya `404 Not Found` dönüyor.

## 2. Kimlik, Erişim ve Platform Admin Güvenliği
- [x] Parolalar `Argon2id` ile hash'leniyor.
- [x] Oturum tokenları `HttpOnly`, `Secure`, `SameSite=Lax` cookie içinde taşınıyor.
- [x] Platform Admin ve Tenant Sahibi rolleri için `TOTP MFA` zorunlu.
- [x] Login ve parola sıfırlama endpoint'lerinde IP + hesap bazlı Redis rate-limiter aktif.
- [x] Destek personeli müşteri verisini varsayılan olarak göremiyor; yalnızca müşterinin onayladığı, en fazla 2 saatlik `break-glass` kaydıyla erişebiliyor.

## 3. Finansal Veri Bütünlüğü ve Denetim İzi (Audit Trail)
- [x] Tüm parasal alanlar `NUMERIC(19,4)`, döviz kurları `NUMERIC(19,8)`.
- [x] `POSTED` durumundaki yevmiye kayıtları DB trigger ve uygulama katmanı ile `UPDATE`/`DELETE` işlemlerine kapatıldı.
- [x] `audit_logs` tablosu append-only; güncelleme ve silme yetkisi uygulama DB kullanıcısından alındı.
- [x] Kapalı mali dönemlere (`LOCKED`) kayıt atılması DB ve servis katmanında engellendi.

## 4. Dosya, OCR ve AI Asistan Güvenliği
- [x] Yüklenen dosyalar magic-bytes (dosya başlığı) kontrolünden geçiyor; maksimum 15 MB sınırı var.
- [ ] Fatura metinleri LLM'e giderken sistem talimatlarından kesin sınırlarla (`<untrusted_document_data>`) ayrılıyor. *(Bugün uygulanmaz: üründe LLM yok. LLM eklenirse zorunludur.)*
- [x] AI Finans Asistanı yalnızca tip güvenli `ReportIntent` enum değerlerini çağırabiliyor; dinamik SQL üretimi mimari olarak imkânsız.
- [x] Sesli sorgularda ses verisi bellekte işlenip STT sonrası anında siliniyor.

## 5. KVKK ve Türkiye e-Belge Sınırları `[UZMAN ONAYI]`
- [ ] Veri Sorumlusu (müşteri şirket) ve Veri İşleyen (SaaS platformu) rolleri Hizmet ve Veri İşleme Sözleşmesi (DPA) ile tanımlandı.
- [x] Aydınlatma metni ve gizlilik politikası sürüm numaralarıyla kullanıcı onay tablosunda saklanıyor (`legal_acceptances`). Metnin kendisi taslaktır; hukuk onayı bekler.
- [ ] Bulut sunucu ve veritabanı lokasyonu (Türkiye / AB) KVKK yurt dışı aktarım kurallarına göre belgelendi.
- [x] GİB e-Fatura, e-Arşiv ve e-Defter süreçleri için özel entegratör API adaptör sınırları belirlendi (ADR-013); resmî onay alınmadan ürün arayüzünde "Resmî e-Defter / Beyanname Gönderimi" ibaresi kullanılmıyor.
