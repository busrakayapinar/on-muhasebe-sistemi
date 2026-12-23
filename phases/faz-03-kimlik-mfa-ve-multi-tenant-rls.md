# FAZ 3 — Kimlik, TOTP MFA, Çoklu Şirket ve PostgreSQL RLS

**Hedef:** Güvenli kimlik doğrulama, mali müşavir ofisleri için çoklu şirket geçişi (company switcher), RBAC ve veritabanı seviyesinde PostgreSQL RLS izolasyonunu kurmak.  
**Tahmini Süre:** 2 Antigravity Oturumu  
**Branch:** `feat/faz-03-auth-tenant-rls`

## Görev Listesi (TODO)
- [ ] Veritabanı şeması ve migration'ları yaz: `users`, `tenants`, `tenant_memberships`, `companies`, `company_permissions`, `sessions`, `audit_logs`.
- [ ] PostgreSQL RLS politikalarını migration ile tanımla (`app.current_tenant_id` session değişkenine bağlı politikalar) ve `withTenantContext` Drizzle sarmalayıcısını yaz.
- [ ] Auth akışlarını kodla: E-posta ile kayıt, e-posta doğrulama token'ı, `Argon2id` parola hashleme, `HttpOnly` cookie tabanlı oturum yönetimi ve aktif oturumları listeleme/iptal etme.
- [ ] TOTP MFA (QR kod üretimi + 6 haneli doğrulama + tek kullanımlık kurtarma kodları) ekle; `TenantOwner` ve `PlatformAdmin` rolleri için zorunlu kıl.
- [ ] Redis tabanlı login rate-limiter (5 başarısız denemede geçici kilitleme) ve brute-force koruması ekle.
- [ ] Çoklu şirket yönetimi: Bir tenant altında birden fazla şirket (`companies`) oluşturma, kullanıcı davet etme ve üst menüde hızlı **Şirket Değiştirici (Company Switcher)** arayüzü.
- [ ] `AuditLogInterceptor` yaz: Giriş, rol değişikliği, şirket oluşturma ve kritik mutasyonları maskeli şekilde `audit_logs` tablosuna kaydet.
- [ ] Frontend Auth sayfalarını oluştur: Giriş, Kayıt, E-posta Doğrulama, MFA Kurulum/Doğrulama ve Şirket Seçim ekranı.

## Çıkış ve Kabul Kriterleri
- [ ] **Negatif İzolasyon Testi:** Tenant A kullanıcısı Tenant B'nin şirket ID'siyle istek attığında `403/404` alıyor; doğrudan SQL sorgusunda bile RLS nedeniyle Tenant B satırları görünmüyor.
- [ ] MFA zorunlu roller MFA kurmadan finansal ekranlara erişemiyor.
- [ ] Tüm auth ve yetki testleri CI üzerinde otomatik geçiyor.
