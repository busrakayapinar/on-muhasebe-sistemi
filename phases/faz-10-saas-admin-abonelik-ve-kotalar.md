# FAZ 10 — SaaS Platform Admin Paneli, Abonelik ve Kota Yönetimi

**Hedef:** Ürünü ticari bir SaaS olarak yönetmek için Süper Admin panelini, abonelik katmanlarını, kullanım kotalarını ve KVKK uyumlu break-glass destek erişimini kurmak.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `feat/faz-10-saas-admin-billing`

## Görev Listesi (TODO)
- [ ] **Abonelik Planları ve Kota Motoru:**
  - Plan tanımları (`Starter`, `Pro`, `AccountantOffice` — şirket sayısı, kullanıcı sayısı, aylık OCR belge limiti, depolama limiti).
  - `UsageQuotaGuard`: Limit aşımında nazik yükseltme yönlendirmesi (mevcut veriye erişimi kesmeden yeni OCR/şirket eklemeyi sınırlama).
- [ ] **Ödeme Sağlayıcısı & Webhook Altyapısı:** İyzico/Stripe uyumlu abonelik ödeme adaptörü, HMAC imza doğrulaması ve idempotent webhook işleyici.
- [ ] **Platform Admin Paneli (`/admin`):**
  - Zorunlu TOTP MFA ve ayrı oturum süresi (15 dk idle timeout).
  - Tenant listesi, abonelik durumu, sistem kuyruk (BullMQ) sağlığı ve hata oranları panosu.
  - **Gizlilik Varsayılanı:** Admin listelerinde müşteri finansal tutarları ve belge içerikleri varsayılan olarak gizli/maskeli.
  - **Break-Glass Destek Erişimi:** Müşteri destek talebi açtığında, tenant sahibinin onayıyla süreli (örn. 2 saat), gerekçeli ve tüm adımları `audit_logs` tablosuna yazılan geçici destek erişimi.
- [ ] **Abonelik İptali ve Veri Dışa Aktarma:** İptal eden tenant'ın tüm verilerini (JSON + Excel + Belgeler ZIP) tek tıkla indirebilmesi.

## Çıkış ve Kabul Kriterleri
- [ ] Kota sınırına ulaşan tenant uyarı alıyor ve ödeme webhook'u tekrar gönderilse bile mükerrer fatura/süre uzatımı oluşmuyor.
- [ ] Platform admini müşteri onaylı break-glass kaydı olmadan tenant defter detaylarını açamıyor.
