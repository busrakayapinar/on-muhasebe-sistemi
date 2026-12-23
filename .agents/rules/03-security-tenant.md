---
description: Multi-tenant izolasyonu, RLS, dosya güvenliği ve KVKK kuralları.
---
# Güvenlik ve Tenant İzolasyonu

- Varsayılan reddet (Deny by default). Her endpoint'te `AuthGuard`, `TenantMembershipGuard` ve `PermissionGuard` çalışır.
- İstemciden gelen `tenantId` başlığı/parametresi tek başına yetki kanıtı değildir; kullanıcının üyeliği ve aktif şirket yetkisi DB'den doğrulanır.
- PostgreSQL Row-Level Security (RLS) tüm tenant tablolarında aktiftir (`SET LOCAL app.current_tenant_id`).
- BullMQ kuyruk işleri, Redis cache anahtarları (`t:{tenantId}:c:{companyId}:...`) ve S3 yolları (`tenants/{id}/companies/{cid}/...`) mutlaka tenant kapsamlıdır.
- Yüklenen belgeler private S3 bucket'ta saklanır; erişim yalnızca yetki kontrolü sonrası 5 dakikalık imzalı URL (presigned URL) ile verilir.
- Dosya doğrulamada uzantıya değil `magic bytes` imzasına ve boyut limitine bakılır.
- Platform Admin panelinde MFA zorunludur; destek personeli varsayılan olarak tenant finansal kayıtlarını göremez (gerekçeli ve loglu `break-glass` gerekir).
