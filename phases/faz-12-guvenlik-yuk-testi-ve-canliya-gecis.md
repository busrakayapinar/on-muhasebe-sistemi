# FAZ 12 — Güvenlik Sertleştirme, Yük Testi ve Canlıya Geçiş (Go-Live)

**Hedef:** Sistemi üretim ortamı koşullarında stres testine sokmak, güvenlik açıklarını taramak, yedekleme/felaket kurtarma tatbikatı yapmak ve pilot müşterilerle canlıya geçmek.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `chore/faz-12-production-readiness`

## Görev Listesi (TODO)
- [ ] **Kapsamlı Güvenlik Testleri:**
  - Tüm API endpoint'leri için otomatik çapraz-tenant (IDOR) negatif test paketi.
  - OWASP Top 10 kontrolleri (XSS, CSRF, SQLi, SSRF, Path Traversal).
  - `pnpm audit`, Docker imaj güvenlik taraması (Trivy) ve secret taraması (Gitleaks).
- [ ] **Yük ve Performans Testi (`k6`):**
  - 100 eşzamanlı kullanıcı, toplu OCR yükleme ve aynı anda rapor üretimi senaryoları.
  - Yavaş SQL sorgularının `EXPLAIN ANALYZE` ile incelenmesi ve indeks optimizasyonu.
- [ ] **Yedekleme ve Felaket Kurtarma (DR) Tatbikatı:**
  - Otomatik şifreli PostgreSQL yedekleme (PITR) ve S3 bucket versiyonlama.
  - Yedeğin izole bir test veritabanına geri yüklenip veri bütünlüğünün doğrulanması (`RPO < 15 dk`, `RTO < 1 saat`).
- [ ] **Canlıya Geçiş Kontrol Listesi (Runbook):**
  - Production ortam değişkenleri, TLS sertifikaları, WAF/Rate-limit kuralları, Sentry uyarıları ve uptime izleme.
  - 3-5 pilot şirket/mali müşavir ofisi için açılış bakiyesi aktarım rehberi ve kademeli erişim (feature flag).

## Çıkış ve Kabul Kriterleri
- [ ] Kritik veya yüksek seviyeli hiçbir güvenlik zafiyeti kalmadı.
- [ ] Yedekten geri dönüş tatbikatı başarıyla tamamlandı ve belgelendi.
- [ ] Pilot müşteriler gerçek açılış bakiyeleriyle sistemi kullanmaya başladı.
