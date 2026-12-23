# ADR-004: Sabit Sürümler, Yerel S3 Deposu ve Veritabanı Rolleri

- **Tarih:** 2026-12-23
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 2

## Bağlam

Faz 2 planı yerel dosya deposu olarak `minio/minio` imajını öngörüyordu. MinIO'nun GitHub deposu arşivlendi, resmi Docker Hub imajı da artık indirilemiyor. ADR-001 ayrıca Drizzle sürümünün bu fazda sabitlenmesini istiyordu.

## Karar

1. **Yerel S3 deposu SeaweedFS** (`chrislusf/seaweedfs:4.59`) oldu. Kullanıcı onayladı. Production seçimi (AWS S3 / Cloudflare R2) değişmedi.
2. **Drizzle ORM 0.45.4 ve Drizzle Kit 0.31.11** sabitlendi. 1.0 sürümü henüz aday (rc) aşamasında.
3. Tüm paketler tam sürümle yazılır (`save-exact`), CI `--frozen-lockfile` kullanır. GitHub Action'ları commit kimliğine sabitlenir.
4. Paketlerin kurulum betikleri yalnızca izin listesindekiler için çalışır (`pnpm.onlyBuiltDependencies`).
5. **İki veritabanı rolü** vardır: `app_migrator` tablo sahibidir, `app_user` uygulamanın kullandığı sınırlı roldür. Tablo yetkisi varsayılan verilmez; her migration açıkça `GRANT` eder.
6. API süreci bu fazda Docker'da değil, doğrudan bilgisayarda çalışır.

## Alternatifler ve Neden Elendikleri

- **RustFS:** MinIO'ya daha yakın, ancak kararlı 1.x sürümleri yeni.
- **Chainguard MinIO imajı:** Kaynak proje arşivli olduğundan güvenlik düzeltmesi beklenemez.
- **Drizzle 1.0 rc:** Finansal çekirdek için aday sürüme bağlanmak gereksiz risk.

## Sonuçlar ve Riskler

- **Olumlu:** Kurulum tekrarlanabilir; uygulama rolü Faz 3'teki RLS'i aşamaz.
- **Risk — S3 farkları:** SeaweedFS ile S3/R2 davranışı ayrışabilir. Faz 7'de imzalı URL, production sağlayıcısında da denenmeli.
- **Risk — ESLint 9 destek dışı:** Next.js 15 eklentileriyle uyum için korundu; yalnızca geliştirme aracıdır. Next.js yükseltmesiyle birlikte ele alınmalı.
- **Risk — rol betiği:** `docker/postgres/01-roles.sh` yalnızca boş veri klasöründe çalışır; sonradan değişirse yerel veritabanı yeniden kurulmalı.
- **Not:** `traceId` şimdilik sunucunun ürettiği istek kimliğidir; OpenTelemetry eklendiğinde iz kimliğine bağlanacak.
