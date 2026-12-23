# FAZ 7 — Belge Yönetimi, Güvenlik Taraması ve AI OCR Pipeline

**Hedef:** Fiş ve faturaların güvenli şekilde private object storage'a yüklenmesi, Python OCR worker ile alan çıkarımı, mükerrer belge tespiti ve insan onaylı (side-by-side) muhasebeleştirme akışını kurmak.  
**Tahmini Süre:** 2 Antigravity Oturumu  
**Branch:** `feat/faz-07-document-ocr`

## Görev Listesi (TODO)
- [ ] **Güvenli Yükleme Altyapısı:** Pre-signed upload URL üretimi, MIME + `magic bytes` doğrulaması (PDF, JPG, PNG, WEBP), maksimum 15 MB boyut ve sayfa limiti.
- [ ] **Mükerrer Belge Kontrolü:** SHA-256 dosya hash'i + `(tenant_id, supplier_tax_id, document_no, total_amount)` kontrolü ile olası çift yükleme uyarısı.
- [ ] **Python FastAPI OCR Worker (`services/ocr-worker`):**
  - BullMQ üzerinden gelen OCR işlerini dinleme.
  - Görsel iyileştirme (deskew/kontrast) + OCR çıkarımı (satıcı unvanı, VKN, tarih, belge no, ara toplam, KDV kırılımları, genel toplam, satır kalemleri).
  - Alan bazlı güven skoru (`confidence: 0.0 - 1.0`) ve matematiksel tutarlılık doğrulaması (`Ara Toplam + KDV === Genel Toplam`).
  - Prompt injection koruması: Fatura metnini izole veri bloğunda işleme.
- [ ] **Yan Yana (Side-by-Side) İnceleme ve Onay Ekranı:**
  - Sol tarafta zoom/döndürme destekli orijinal belge önizlemesi (5 dk süreli signed URL).
  - Sağ tarafta düzenlenebilir form alanları; düşük güvenli (`< 0.85`) alanların turuncu uyarı ile vurgulanması.
  - Kullanıcının yaptığı düzeltmelerin `ocr_extractions` tablosunda audit trail olarak saklanması.
  - **"Onayla ve Kaydet"** butonuyla idempotent finansal kayıt oluşturma.

## Çıkış ve Kabul Kriterleri
- [ ] Kullanıcı "Onayla ve Kaydet" demeden hiçbir OCR sonucu muhasebe defterine yazılmıyor.
- [ ] Aynı fatura ikinci kez yüklendiğinde sistem mükerrer uyarısı veriyor.
- [ ] OCR worker çöktüğünde veya düşük güven verdiğinde belge kaybolmuyor; "Manuel İnceleme Kuyruğu"na düşüyor.
