# Ön Muhasebe & Finansal Yönetim SaaS — Antigravity Geliştirme Paketi (V2)

Bu paket, **Finans_SaaS_Antigravity_Yol_Haritasi** projesinin **Antigravity IDE** üzerinde **minimum token tüketimi, maksimum kod kalitesi ve sıfır bağlam şişmesi** ile geliştirilmesi için yeniden yapılandırılmış profesyonel mimari ve faz paketidir.

**Programı kullanacaksanız buradan başlayın:** [Kullanım Kılavuzu](docs/KULLANIM_KILAVUZU.md)

## Önceki Pakete Göre Neler İyileştirildi?

1. **Token Dostu Faz Parçalama (12 Bağımsız Faz Dosyası):** Tek parça 17 KB'lık `ROADMAP.md` yerine, her biri kendi bağlamında çalıştırılabilen `phases/faz-01` .. `phases/faz-12` dosyaları oluşturuldu. Böylece Antigravity her oturumda yalnızca 2-3 KB'lık ilgili faz dosyasını okur.
2. **Netleştirilmiş Teknoloji Yığını ve Sürümler:** Belirsiz "veya" seçenekleri kaldırıldı; üretim kalitesinde, tip güvenli ve modern bir yığın sabitlendi (`Next.js 15`, `NestJS 11`, `PostgreSQL 17 + RLS`, `Drizzle ORM`, `Redis + BullMQ`, `Python FastAPI OCR Worker`).
3. **Kopyala-Yapıştır Oturum Başlatıcıları (`ANTIGRAVITY_WORKFLOW.md`):** Her faz için token tasarruflu hazır başlangıç promptları eklendi.
4. **Derinleştirilmiş Muhasebe & SaaS Özellikleri:** Cari hesap ekstresi, çek/senet takibi, çoklu banka/kasa mutabakatı, muhasebe ofisi (mali müşavir) çoklu mükellef geçişi, KDV mahsup ön izleme, beyaz etiket (white-label) PDF raporlar ve otomatik yedekleme/DR fazları eklendi.
5. **ADR (Architecture Decision Record) Altyapısı:** Alınan mimari kararların unutulmaması için `docs/adr/` şablonu eklendi.

## Klasör Yapısı

```text
Finans_SaaS_Antigravity_V2/
├── AGENTS.md                        # Antigravity ana sistem kuralları (kısa & öz)
├── ANTIGRAVITY_WORKFLOW.md          # Token dostu çalışma rehberi ve hazır faz promptları
├── ARCHITECTURE.md                  # Sabitlenmiş teknoloji yığını, DB şeması ve veri akışları
├── ROADMAP_INDEX.md                 # 12 fazlık genel ilerleme haritası
├── SECURITY_COMPLIANCE.md           # Güvenlik, RLS, KVKK ve e-Defter kontrol listesi
├── .agents/
│   └── rules/                       # Antigravity otomatik kural dosyaları
│       ├── 01-token-and-workflow.md
│       ├── 02-finance-invariants.md
│       ├── 03-security-tenant.md
│       ├── 04-ai-ocr-safety.md
│       └── 05-testing-quality.md
├── phases/                          # Her oturumda TEK BİRİ açılacak faz görev dosyaları
│   ├── faz-01-kesif-ve-mimari-kararlar.md
│   ├── faz-02-monorepo-ve-ci-altyapisi.md
│   ├── faz-03-kimlik-mfa-ve-multi-tenant-rls.md
│   ├── faz-04-hesap-plani-cari-ve-vergi-motoru.md
│   ├── faz-05-yevmiye-defteri-ve-kasa-banka.md
│   ├── faz-06-gunluk-operasyon-ve-dashboard-ux.md
│   ├── faz-07-belge-yonetimi-ve-ai-ocr-pipeline.md
│   ├── faz-08-finansal-raporlama-ve-disa-aktarma.md
│   ├── faz-09-sesli-ve-yazili-ai-finans-asistani.md
│   ├── faz-10-saas-admin-abonelik-ve-kotalar.md
│   ├── faz-11-banka-mutabakati-ve-dis-entegrasyonlar.md
│   └── faz-12-guvenlik-yuk-testi-ve-canliya-gecis.md
└── docs/
    └── adr/
        └── 000-adr-sablonu.md
```

## Yerel Kurulum

Gerekenler: Node.js 22.12+ (önerilen 26), pnpm 9.15.9, Docker Desktop, Python 3.12.

> Projeyi OneDrive gibi eşitlenen bir klasöre koymayın; paket dosyaları yavaşlık ve kilitlenme yaratır.

```powershell
Copy-Item .env.example .env
pnpm install --frozen-lockfile
docker compose up -d --wait
pnpm db:migrate
pnpm dev
```

| Adres | Ne |
|---|---|
| http://localhost:3000 | Web (İngilizce: `/en`) |
| http://localhost:3001/api/v1/health | API sağlık kontrolü |
| http://localhost:8025 | Yerel sahte posta kutusu (doğrulama ve davet e-postaları) |
| http://localhost:3001/api/docs | API belgesi (production'da kapalı) |

Kontroller: `pnpm lint`, `pnpm type-check`, `pnpm test`, `pnpm build`.

Web derlenirken `WEB_ORIGIN` gerçek site adresi olmalıdır; açılış sayfasının paylaşım görseli bu adresle yazılır.

Tenant izolasyonu ve kimlik testleri Docker servisleri açıkken `pnpm test:integration` ile çalışır. Bu komut yalnızca ayrı `on_muhasebe_test` veritabanını silip yeniden kurar.

Doğrulanmış bir hesabı platform yöneticisi yapmak için: `pnpm admin:grant <e-posta>`. Panel `/admin` adresindedir.

Yerelde `BILLING_PROVIDER=fake` ile abonelik akışı para hareketi olmadan denenir. Plan fiyatı panelden girilmeden satın alma açılmaz.

E-posta ile belge toplama, `INBOX_DOMAIN` ve `INBOX_WEBHOOK_SECRET` birlikte verilince açılır. Posta sağlayıcısının göndereceği imzalı bildirimin biçimi ADR-013'tedir. `EINVOICE_PROVIDER=fake` hiçbir yere belge göndermez.

Belge, asistan, banka mutabakatı gibi bölümler `/admin` → Hesaplar ekranından hesap bazında açılıp kapatılır.

Projeyi güncelledikten sonra `.env.example` dosyasındaki yeni satırları `.env` dosyanıza ekleyin.

Servisleri durdurmak için `docker compose down` yeterlidir; veriler korunur.

Belge okuma servisi (`ocr-worker`) Docker ile birlikte başlar; ilk kurulumda görüntüsü derlenir.

Belge servisinin testleri (Tesseract dahil, Docker ile):

```powershell
docker build --target test -t ocr-worker-test services/ocr-worker
docker run --rm ocr-worker-test
```

Docker'sız çalıştırılırsa Tesseract isteyen testler atlanır:

```powershell
python -m venv services/ocr-worker/.venv
services/ocr-worker/.venv/Scripts/python -m pip install -r services/ocr-worker/requirements-dev.txt
services/ocr-worker/.venv/Scripts/python -m pytest services/ocr-worker
```

## Yayın

Kurulum, izleme, yedek ve olay müdahalesi: [canlıya alma rehberi](docs/runbooks/canliya-alma.md). Ölçülen süreler: [tatbikat kayıtları](docs/runbooks/tatbikat-kayitlari.md). Diğer rehberler `docs/runbooks/` altındadır.

Yayın kurulumunun geçici bir kopyası bu bilgisayarda denenebilir (geliştirme verisine dokunmaz):

```powershell
node tools/rehearsal.mjs up
node tools/rehearsal.mjs seed
node tools/rehearsal.mjs load
node tools/rehearsal.mjs drill
node tools/rehearsal.mjs down
```

## Kod Yapısı

```text
apps/web               Next.js arayüzü
apps/api               NestJS API; modüller yalnızca index.ts üzerinden birbirine erişir
packages/shared        Ortak Zod şemaları, para yardımcıları, sabitler
services/ocr-worker    Python belge servisi
docker/                Servislerin kurulum betikleri, Caddy ve yedekleme
load/                  Yük testi senaryosu ve verisi
tools/rehearsal.mjs    Yayın provası: kurulum, yük testi, geri yükleme tatbikatı
```
