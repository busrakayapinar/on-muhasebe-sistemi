# FAZ 2 — Monorepo, Docker ve CI/CD Altyapısı

**Hedef:** Tip güvenli Turborepo monorepo yapısını, yerel Docker servislerini (PostgreSQL 17, Redis 7, MinIO) ve otomatik kalite kapılarını (CI) kurmak.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `feat/faz-02-monorepo-ci`

## Görev Listesi (TODO)
- [ ] Turborepo + `pnpm` workspace başlat (`apps/web`, `apps/api`, `services/ocr-worker`, `packages/shared`).
- [ ] `packages/shared` altında ortak Zod şemaları, parasal `Decimal` yardımcı fonksiyonları ve sabit enum'ları oluştur.
- [ ] `docker-compose.yml` hazırla: `postgres:17-alpine`, `redis:7-alpine`, `minio/minio` (private bucket otomatik oluşturma scripti ile).
- [ ] `apps/api` (NestJS 11) iskeletini kur: ConfigModule (Zod env doğrulaması), Pino structured logger (hassas alan maskelemeli), `/api/v1/health` (DB + Redis kontrolü) ve Swagger/OpenAPI çıktısı.
- [ ] `apps/web` (Next.js 15 + Tailwind + shadcn/ui) iskeletini kur: Temel layout, tema değişkenleri, Türkçe/İngilizce sözlük altyapısı (`next-intl` veya hafif JSON i18n).
- [ ] Drizzle ORM konfigürasyonunu (`drizzle.config.ts`) ve ilk boş migration yapısını kur.
- [ ] `.github/workflows/ci.yml` ekle: `pnpm lint`, `pnpm type-check`, `pnpm test`, `pnpm build` adımları.
- [ ] `.env.example` oluştur ve `.gitignore` ile gerçek `.env` dosyalarını koruma altına al.

## Çıkış ve Kabul Kriterleri
- [ ] `docker compose up -d` sonrası API `/api/v1/health` `200 OK` dönüyor.
- [ ] `pnpm lint && pnpm type-check && pnpm build` hatasız tamamlanıyor.
- [ ] Repoda hiçbir gizli anahtar veya `.env` dosyası bulunmuyor.
