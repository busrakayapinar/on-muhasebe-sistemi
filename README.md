# Ön Muhasebe & Finansal Yönetim SaaS — Antigravity Geliştirme Paketi (V2)

Bu paket, **Finans_SaaS_Antigravity_Yol_Haritasi** projesinin **Antigravity IDE** üzerinde **minimum token tüketimi, maksimum kod kalitesi ve sıfır bağlam şişmesi** ile geliştirilmesi için yeniden yapılandırılmış profesyonel mimari ve faz paketidir.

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

## Hızlı Başlangıç (3 Adım)

1. ZIP'i çıkarın ve `Finans_SaaS_Antigravity_V2` klasörünü **Antigravity IDE** ile açın.
2. `git init` ile repoyu başlatın ve ilk commit'i alın.
3. `ANTIGRAVITY_WORKFLOW.md` içindeki **Faz 1 Başlangıç Promptunu** kopyalayıp Antigravity'ye verin.
