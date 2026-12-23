# FAZ 2 — Monorepo, Docker ve CI/CD Altyapısı

**Hedef:** Tip güvenli Turborepo monorepo yapısını, yerel Docker servislerini (PostgreSQL 17, Redis 7, SeaweedFS) ve otomatik kalite kapılarını (CI) kurmak.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `feat/faz-02-monorepo-ci`

## Görev Listesi (TODO)
- [x] Turborepo + `pnpm` workspace başlat (`apps/web`, `apps/api`, `services/ocr-worker`, `packages/shared`).
- [x] `packages/shared` altında ortak Zod şemaları, parasal `Decimal` yardımcı fonksiyonları ve sabit enum'ları oluştur.
- [x] `docker-compose.yml` hazırla: `postgres:17-alpine`, `redis:7-alpine`, `chrislusf/seaweedfs` (MinIO yerine, bkz. ADR-004; private bucket otomatik oluşturma scripti ile).
- [x] `apps/api` (NestJS 11) iskeletini kur: ConfigModule (Zod env doğrulaması), Pino structured logger (hassas alan maskelemeli), `/api/v1/health` (DB + Redis kontrolü) ve Swagger/OpenAPI çıktısı.
- [x] `apps/web` (Next.js 15 + Tailwind + shadcn/ui) iskeletini kur: Temel layout, tema değişkenleri, Türkçe/İngilizce sözlük altyapısı (`next-intl` veya hafif JSON i18n).
- [x] Drizzle ORM konfigürasyonunu (`drizzle.config.ts`) ve ilk boş migration yapısını kur.
- [x] `.github/workflows/ci.yml` ekle: `pnpm lint`, `pnpm type-check`, `pnpm test`, `pnpm build` adımları.
- [x] `.env.example` oluştur ve `.gitignore` ile gerçek `.env` dosyalarını koruma altına al.

## Çıkış ve Kabul Kriterleri
- [x] `docker compose up -d` sonrası API `/api/v1/health` `200 OK` dönüyor.
- [x] `pnpm lint && pnpm type-check && pnpm build` hatasız tamamlanıyor.
- [x] Repoda hiçbir gizli anahtar veya `.env` dosyası bulunmuyor.
