# 12 Fazlı Geliştirme Yol Haritası İndeksi

> **Altın Kural:** Antigravity'ye asla bu dosyanın tamamını kodlatmayın. Her oturumda yalnızca ilgili `phases/faz-XX-*.md` dosyasını açtırın.

| Faz | Dosya | Odak Alanı | Tahmini Oturum | Durum |
|---|---|---|---|---|
| **Faz 1** | `phases/faz-01-kesif-ve-mimari-kararlar.md` | PRD netleştirme, rol matrisi, KVKK/GİB sınırları, ADR kayıtları | 1 Oturum | `[x]` |
| **Faz 2** | `phases/faz-02-monorepo-ve-ci-altyapisi.md` | Turborepo, Next.js 15, NestJS 11, PostgreSQL 17, Docker, CI/CD | 1-2 Oturum | `[x]` |
| **Faz 3** | `phases/faz-03-kimlik-mfa-ve-multi-tenant-rls.md` | Auth, TOTP MFA, Çoklu Şirket/Mali Müşavir geçişi, RBAC, PostgreSQL RLS | 2 Oturum | `[x]` |
| **Faz 4** | `phases/faz-04-hesap-plani-cari-ve-vergi-motoru.md` | Tek Düzen Hesap Planı şablonu, Cari kartlar, KDV/Kur motoru | 1-2 Oturum | `[x]` |
| **Faz 5** | `phases/faz-05-yevmiye-defteri-ve-kasa-banka.md` | Çift taraflı yevmiye, ters kayıt, dönem kilidi, kasa/banka/çek-senet | 2 Oturum | `[x]` |
| **Faz 6** | `phases/faz-06-gunluk-operasyon-ve-dashboard-ux.md` | Görsel tasarım yenileme, gelir/gider ekranları, cari ekstre, CSV/Excel import, ana KPI dashboard, açılış sayfası | 2-3 Oturum | `[x]` |
| **Faz 7** | `phases/faz-07-belge-yonetimi-ve-ai-ocr-pipeline.md` | Private S3, Magic-byte kontrol, Python OCR worker, yan yana onay ekranı | 2 Oturum | `[x]` |
| **Faz 8** | `phases/faz-08-finansal-raporlama-ve-disa-aktarma.md` | Gelir-gider, nakit akış, yaşlandırma, KDV ön kontrol, Excel/PDF export | 1-2 Oturum | `[x]` |
| **Faz 9** | `phases/faz-09-sesli-ve-yazili-ai-finans-asistani.md` | İzinli ReportIntent kataloğu, güvenli doğal dil sorgusu, STT/TTS | 1-2 Oturum | `[x]` |
| **Faz 10** | `phases/faz-10-saas-admin-abonelik-ve-kotalar.md` | Süper admin paneli, break-glass erişim, abonelik planları ve kullanım kotaları | 1-2 Oturum | `[x]` |
| **Faz 11** | `phases/faz-11-banka-mutabakati-ve-dis-entegrasyonlar.md` | MT940/Excel banka ekstresi otomatik eşleştirme, e-Belge entegratör adaptörü | 1-2 Oturum | `[x]` |
| **Faz 12** | `phases/faz-12-guvenlik-yuk-testi-ve-canliya-gecis.md` | Negatif tenant testleri, k6 yük testi, yedekleme/DR tatbikatı, pilot yayın | 1-2 Oturum | `[~]` Teknik işler tamam; pilot yayın bekliyor |
