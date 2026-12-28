# Rol ve İzin Matrisi (RBAC)

- **Sürüm:** 0.1
- **Tarih:** 2026-12-23
- **İlke:** Varsayılan reddet. Bu tabloda açıkça verilmeyen her izin yoktur.

## 1. Roller ve Kapsam

| Rol | Kapsam | Nerede tutulur | MFA |
|---|---|---|---|
| `PlatformAdmin` | Platform (tenant dışı) | `users.is_platform_admin` | Zorunlu |
| `TenantOwner` | Tenant'ın tüm şirketleri | `tenant_memberships.role_id` | Zorunlu |
| `CompanyAdmin` | Atandığı şirketler | `company_permissions.permission_set` | Önerilir |
| `Accountant` | Atandığı şirketler | `company_permissions.permission_set` | Önerilir |
| `FinanceStaff` | Atandığı şirketler | `company_permissions.permission_set` | Önerilir |
| `ReadOnlyAuditor` | Atandığı şirketler | `company_permissions.permission_set` | Önerilir |

- Her tenant kullanıcısının aktif bir `tenant_memberships` satırı olmalıdır. Şirket rolü tek başına yetmez.
- Bir kullanıcı farklı şirketlerde farklı rol taşıyabilir; aynı şirkette tek rolü olur.
- `PlatformAdmin` olmak hiçbir tenant'a üyelik sağlamaz.
- MVP'de roller sabittir, kullanıcı tanımlı rol yoktur.

## 2. İzin Matrisi

**Gösterim:** ✅ izinli · 👁 yalnızca okuma · 📝 yalnızca taslak · 🔓 yalnızca break-glass oturumunda okuma · ❌ yok

### AuthModule ve TenantModule

| İzin | PlatformAdmin | TenantOwner | CompanyAdmin | Accountant | FinanceStaff | ReadOnlyAuditor |
|---|---|---|---|---|---|---|
| Kendi profili, MFA ve oturumları | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Tenant ayarları (`tenant.manage`) | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Tenant durumunu değiştirme (`platform.tenant.status`) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Şirket oluşturma (`company.create`) | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Şirket ayarları (`company.manage`) | ❌ | ✅ | ✅ | 👁 | 👁 | 👁 |
| Kullanıcı daveti ve rol atama (`member.manage`) | ❌ | ✅ | ✅ (Not 1) | ❌ | ❌ | ❌ |
| Denetim izi (`audit.read`) | 🔓 | 👁 | 👁 | 👁 | ❌ | 👁 |

### AccountingModule

| İzin | PlatformAdmin | TenantOwner | CompanyAdmin | Accountant | FinanceStaff | ReadOnlyAuditor |
|---|---|---|---|---|---|---|
| Hesap planı (`account.manage`) | 🔓 | ✅ | ✅ | ✅ | 👁 | 👁 |
| Vergi oranı ve kur (`tax.manage`) | 🔓 | ✅ | ✅ | ✅ | 👁 | 👁 |
| Fiş oluşturma/düzenleme (`journal.draft`) | 🔓 | ✅ | ✅ | ✅ | 📝 | 👁 |
| Fiş onaylama (`journal.post`) | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Ters kayıt (`journal.reverse`) | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `SOFT_CLOSED` döneme kayıt (`period.override`) | ❌ | ✅ | ❌ | ✅ | ❌ | ❌ |
| Dönemi `SOFT_CLOSED` yapma/geri açma (`period.soft_close`) | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Dönemi `LOCKED` yapma (`period.lock`) | ❌ | ✅ | ❌ | ✅ | ❌ | ❌ |

### TreasuryModule ve CounterpartyModule

| İzin | PlatformAdmin | TenantOwner | CompanyAdmin | Accountant | FinanceStaff | ReadOnlyAuditor |
|---|---|---|---|---|---|---|
| Kasa/banka tanımı (`treasury.manage`) | 🔓 | ✅ | ✅ | ✅ | 👁 | 👁 |
| Tahsilat ve ödeme (`treasury.transact`) | 🔓 | ✅ | ✅ | ✅ | 📝 | 👁 |
| Çek/senet durum değişikliği (`cheque.manage`) | 🔓 | ✅ | ✅ | ✅ | 📝 | 👁 |
| Banka mutabakatı (`reconciliation.manage`) | 🔓 | ✅ | ✅ | ✅ | 📝 | 👁 |
| Banka kuralları (`bank_rule.manage`) | 🔓 | ✅ | ✅ | ✅ | 👁 | 👁 |
| Cari kartlar (`counterparty.manage`) | 🔓 | ✅ | ✅ | ✅ | ✅ | 👁 |
| Risk limiti (`counterparty.risk_limit`) | 🔓 | ✅ | ✅ | ✅ | 👁 | 👁 |

### DocumentModule, ReportingModule ve AssistantModule

| İzin | PlatformAdmin | TenantOwner | CompanyAdmin | Accountant | FinanceStaff | ReadOnlyAuditor |
|---|---|---|---|---|---|---|
| Belge yükleme (`document.upload`) | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ |
| Gelen e-posta adresini oluşturma/yenileme (`inbox.manage`) | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ |
| e-Fatura/e-Arşiv gönderimi (`einvoice.send`) | 🔓 | ✅ | ✅ | ✅ | 👁 | 👁 |
| Belge görüntüleme (`document.read`) | 🔓 | ✅ | ✅ | ✅ | ✅ | 👁 |
| OCR alanlarını düzeltme (`ocr.review`) | ❌ | ✅ | ✅ | ✅ | 📝 | ❌ |
| OCR taslağını kesin kayda çevirme (`ocr.approve`) | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ |
| Raporları görüntüleme (`report.read`) | 🔓 | ✅ | ✅ | ✅ | ✅ (Not 2) | 👁 |
| Gelir-gider toplamları (`report.performance`) | 🔓 | ✅ | ✅ | ✅ | ❌ (Not 2) | 👁 |
| Excel/PDF export (`report.export`) | ❌ | ✅ | ✅ | ✅ | ❌ | ✅ |
| Toplu import (`import.run`) | ❌ | ✅ | ✅ | ✅ | 📝 | ❌ |
| AI asistan sorgusu (`assistant.query`) | ❌ | ✅ | ✅ | ✅ | ✅ (Not 3) | ✅ (Not 3) |

### BillingAdminModule

| İzin | PlatformAdmin | TenantOwner | CompanyAdmin | Accountant | FinanceStaff | ReadOnlyAuditor |
|---|---|---|---|---|---|---|
| Tenant planı ve kullanım görüntüleme (`billing.read`) | ✅ (Not 4) | 👁 | ❌ | ❌ | ❌ | ❌ |
| Plan satın alma ve iptal (`billing.manage`) | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Hesabın bütün verisini indirme (`tenant.export`) | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Plan kataloğu ve kotalar (`platform.plan.manage`) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Hesap bölümlerini açıp kapatma (panel oturumu) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Break-glass erişimi isteme (`platform.break_glass`) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Break-glass talebini onaylama/sonlandırma (`break_glass.approve`) | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |

**Notlar**
1. `CompanyAdmin` yalnızca kendi şirketinde `Accountant`, `FinanceStaff` ve `ReadOnlyAuditor` atayabilir. `CompanyAdmin` atamak `TenantOwner` yetkisidir.
2. `FinanceStaff` kasa/banka, cari ekstre ve yaşlandırma raporlarını görür; gelir-gider ve KDV ön kontrol raporlarını göremez. Özet ekranında grafik ve harcama dağılımı bu role dönülmez.
3. Asistan, kullanıcının `report.read` kapsamından fazlasını döndüremez.
4. `PlatformAdmin` planı ve kullanım sayılarını yalnızca panel listesinde görür; ödeme tutarlarını göremez.

## 3. Ek Kurallar

### Görev ayrılığı
- `FinanceStaff` tek başına kesin kayıt oluşturamaz.
- Onay yetkisi olan kullanıcı kendi taslağını onaylayabilir (tek kişilik işletme ihtiyacı). Bu durum `audit_logs` içinde ayrıca işaretlenir.
- Kimse kendi rolünü yükseltemez.
- Tenant'ın son `TenantOwner` üyeliği kaldırılamaz veya pasifleştirilemez.

### Dönem kilidi
- `LOCKED` döneme hiçbir rol kayıt atamaz ve MVP'de kilit geri açılmaz. Düzeltme, açık bir döneme ters kayıtla yapılır. `[UZMAN ONAYI]`
- `period.override` gerekçe ister ve denetim izine yazılır.

### Break-glass
- Yalnızca okuma sağlar. Kayıt oluşturma, onay, export, belge yükleme ve asistan kapalıdır.
- Yalnızca `TenantOwner` talep açıp erişimi onaylarsa başlar, tek şirketi kapsar, en fazla 2 saat sürer. Onaysız yol yoktur (ADR-012).
- Yönetici rolü `ReadOnlyAuditor` ile `supportCan` listesinin kesişimidir; tablodaki 🔓 işareti bu listeyi aşamaz.
- Başlangıç, erişilen her kayıt ve bitiş loglanır. `TenantOwner` bilgilendirilir ve oturumu sonlandırabilir.
- Hukuki dayanağı ve sözleşme metni `[UZMAN ONAYI]` gerektirir.

## 4. Uygulama Sözleşmesi

Guard sırası: IP sınırı → köken (CSRF) → `AuthGuard` → kullanıcı sınırı → `TenantMembershipGuard` → `PermissionGuard`. Hesap için kapatılmış bölüm (`@RequireFeature`) üyelik adımında `403` alır.

1. Oturumdan `user_id` alınır.
2. Aktif tenant üyeliği veritabanından doğrulanır.
3. URL'deki `companyId` için rol çözülür: `TenantOwner` ise tenant'a ait her şirket, değilse `company_permissions` satırı.
4. İzin yoksa istek reddedilir. Başka tenant'a ait kaynak `404`, görünür kaynağa yetersiz izin `403` döner.
5. `SET LOCAL app.current_tenant_id` ve `app.current_company_id` ayarlanır, RLS ikinci katman olarak çalışır.

Her ❌ hücresi için en az bir negatif test Faz 3'ten itibaren ilgili modülle birlikte yazılır.
