# FAZ 11 — Otomatik Banka Mutabakatı, Kural Motoru ve Entegrasyonlar

**Hedef:** Muhasebecilerin en çok zamanını alan banka ekstresi eşleştirme işini otomatikleştirmek, tekrarlayan işlem kuralları ve dış entegrasyon adaptörlerini eklemek.  
**Tahmini Süre:** 1-2 Antigravity Oturumu  
**Branch:** `feat/faz-11-reconciliation-integrations`

## Görev Listesi (TODO)
- [x] **Banka Ekstresi İçe Aktarma ve Akıllı Mutabakat:**
  - Türkiye bankaları Excel/CSV ve MT940 ekstre formatları için ayrıştırıcı.
  - Tutar, tarih (±3 gün tolerans) ve açıklama/VKN eşleşmesine göre otomatik **Mutabakat Önerisi** motoru.
  - Tek tıkla "Eşleştir ve Kaydet" veya "Yeni Masraf/Gelir Fişi Oluştur" akışı.
- [x] **Kural Tabanlı Otomasyon Motoru:**
  - Örn: *"Açıklamasında 'TURKCELL' geçen ödemeleri otomatik '770.03 İletişim Giderleri' hesabına öner"* (önizleme ve geri alma destekli).
- [x] **E-Posta ile Belge Toplama (Inbox):** Her şirket için özel, imzalı e-posta adresi (`fatura+{company_token}@belge.alanadiniz.com`) üzerinden gelen PDF/görsel eklerini otomatik OCR kuyruğuna alma.
- [x] **e-Fatura / e-Arşiv Özel Entegratör Adaptör Arayüzü:** Seçilecek yetkili özel entegratör (Uyumsoft, QNB eFinans, Logo, Parasut vb.) ile konuşacak soyut `EInvoiceProviderInterface` katmanı ve webhook alıcısı. Gerçek entegratör bağlı değildir; ADR-013.

## Çıkış ve Kabul Kriterleri
- [x] Örnek banka ekstresi yüklendiğinde sistem açık fatura/tahsilatlarla doğru eşleşme önerileri sunuyor.
- [x] Kural motoru simülasyon modunda hangi kayıtları etkileyeceğini önceden gösteriyor.
