---
description: Test kapsamı, doğrulama ve UI/UX kalite standartları.
---
# Test ve Kalite Kuralları

- Her finansal hesaplama (KDV, kur çevrimi, bakiye, yaşlandırma) için sınır değer ve birim testleri yazılır.
- Her yeni modülde "Tenant A kullanıcısı Tenant B verisine erişemez" negatif güvenlik testi zorunludur.
- Idempotency, çift tıklama/tekrar webhook ve transaction rollback senaryoları entegrasyon testleriyle doğrulanır.
- UI tarafında her veri ekranı için `Loading` (skeleton), `Empty` (aksiyon önerili boş durum), `Error` (güvenli yönlendirmeli hata) ve `Success` durumları eksiksiz tasarlanır.
- Parasal değerler tabular-nums (`font-variant-numeric: tabular-nums`), para birimi simgesi ve net tarih aralığıyla gösterilir.
