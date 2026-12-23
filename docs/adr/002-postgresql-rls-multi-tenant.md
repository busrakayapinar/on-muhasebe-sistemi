# ADR-002: PostgreSQL RLS ile Çok Kiracılı İzolasyon

- **Tarih:** 2026-12-23
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 1 (uygulama: Faz 3)

## Bağlam

Tek platformda birbirine rakip olabilecek işletmelerin finansal verisi bulunacak. Unutulan tek bir `WHERE tenant_id = ...` koşulu veri sızıntısı demektir. Mali müşavir ofisinde aynı tenant altında çok sayıda mükellef olduğundan, şirketler arası izolasyon da tenant izolasyonu kadar önemlidir.

## Karar

**Paylaşılan veritabanı ve şema**, her satırda `tenant_id` (şirkete ait satırlarda ayrıca `company_id`) ve iki savunma katmanı:

1. **Uygulama katmanı:** Guard'lar üyelik ve izni doğrular, sorgular kapsam filtresi taşır.
2. **Veritabanı katmanı:** Tüm tenant tablolarında `ENABLE` ve `FORCE ROW LEVEL SECURITY`.

### Bağlamın taşınması

`withTenantContext(...)` transaction açar ve doğrulanmış değerleri yalnızca o transaction için ayarlar:

```sql
SELECT set_config('app.current_tenant_id',  $1, true),
       set_config('app.current_company_id', $2, true);
```

`set_config(..., true)`, `SET LOCAL` ile aynı etkiye sahiptir ve parametre kabul eder. Değer transaction bitince sıfırlandığından havuzdaki bağlantı başka isteğe tenant bilgisi taşımaz.

### Örnek politika

```sql
CREATE POLICY company_isolation ON journal_entries
  USING (
    tenant_id  = NULLIF(current_setting('app.current_tenant_id',  true), '')::uuid
    AND company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid
  )
  WITH CHECK (
    tenant_id  = NULLIF(current_setting('app.current_tenant_id',  true), '')::uuid
    AND company_id = NULLIF(current_setting('app.current_company_id', true), '')::uuid
  );
```

Bağlam ayarlanmamışsa ifade `NULL` olur ve hiçbir satır dönmez (varsayılan reddet).

### Diğer kurallar

- **DB rolleri:** Migration rolü tablo sahibidir. Uygulama rolü tablo sahibi değildir, `SUPERUSER` ve `BYPASSRLS` taşımaz.
- **Yalnızca tenant kapsamlı tablolar** (`companies`, `tenant_memberships` gibi) sadece `tenant_id` politikası kullanır.
- **Konsolide görünümler** (müşavirin tüm mükellefleri) yetkili şirketler üzerinde tek tek çalışır; politika gevşetilmez.
- **Giriş ve tenant seçimi:** Kullanıcının üyelikleri, `app.current_user_id` ile sınırlı ayrı bir politika üzerinden okunur.
- **Yabancı anahtarlar** bileşiktir: `(tenant_id, company_id, id)`. PostgreSQL yabancı anahtar kontrolleri RLS'i uygulamadığından başka tenant'ın satırına referans ancak böyle engellenir.
- **Aynı kapsam veritabanı dışında da geçerlidir:**
  - Redis: `t:{tenantId}:c:{companyId}:...`
  - S3: `tenants/{tenantId}/companies/{companyId}/...`
  - BullMQ: iş yükü `tenantId` ve `companyId` taşır; worker üyelik/durum kontrolünü yapıp aynı bağlamı kurar.

## Alternatifler ve Neden Elendikleri

- **Tenant başına veritabanı:** En güçlü ayrım; ancak migration, bağlantı havuzu ve maliyet tenant sayısıyla büyür.
- **Tenant başına şema:** Migration süresi ve katalog büyümesi benzer sorunları taşır, mükellefler arası izolasyonu da çözmez.
- **Yalnızca uygulama filtresi:** Tek kod hatası sızıntıya yol açar.
- **Yalnızca RLS:** Rol/izin mantığı ve anlaşılır hata yanıtları için uygulama katmanı yine gerekir.

## Sonuçlar ve Riskler

- **Olumlu:** Uygulama hatası tek başına veri sızdıramaz; tek şema ve tek migration yeterlidir.
- **Risk — bağlamsız sorgu:** Boş sonuç hataları gizleyebilir. Ham bağlantı dışa açılmamalı, `withTenantContext` zorunlu olmalı.
- **Risk — performans:** İndeksler `tenant_id, company_id` ile başlamalı; Faz 12'de sorgu planları incelenmeli.
- **Risk — view ve fonksiyonlar:** View'lar `security_invoker = true` ile oluşturulmalı; `SECURITY DEFINER` fonksiyonlar istisna olmalı ve incelenmeli.
- **Doğrulama (Faz 3):** Gerçek uygulama rolüyle tenant A→B ve şirket A→B okuma, yazma ve güncelleme testleri; bağlamsız sorgu testi; RLS'i kapalı tenant tablosu bulan CI kontrolü.
