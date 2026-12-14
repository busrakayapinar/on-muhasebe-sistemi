# Çok Kiracılı Ön Muhasebe ve Finansal Takip Platformu: Güvenlik ve Doğruluk Odaklı, Yapay Zekâ Destekli Bir SaaS Projesi

> **Doküman türü:** Proje makalesi
> **Kaynak:** `Muhasebe_yol_haritasi.zip` içindeki yol haritası paketi (AGENTS.md, `docs/` ve `.agents/` klasörleri)
> **Proje durumu:** Planlama aşaması. `docs/PROGRESS.md` içindeki tüm fazlar (00–11) şu an `TODO` durumundadır.
> **Not:** Bu makale hukuki, mali müşavirlik veya vergi görüşü değildir.

---

## Özet

Bu proje, küçük ve orta ölçekli işletmelerin gelir, gider, ödeme, tahsilat, kasa ve banka hareketlerini tek bir yerden izleyebileceği **çok kiracılı (multi-tenant) bir ön muhasebe ve finansal takip SaaS ürünü** geliştirmeyi hedefler. Ürün; fiş/fatura yükleme ve OCR ile taslak kayıt çıkarma, dashboard ve nakit akışı raporları, Excel/PDF dışa aktarım ve salt okunur bir yapay zekâ sorgu asistanı sunar.

Projenin iki ayırt edici yönü vardır:

1. **Güven öncelikli tasarım:** Tenant izolasyonu, para hesaplarında kuruşluk doğruluk, silinmeyen (yalnızca ters kayıtla düzeltilen) finansal kayıtlar ve insan onayı olmadan kayıt oluşturmayan OCR/yapay zekâ akışı pazarlık konusu değildir.
2. **Token dostu geliştirme yöntemi:** Proje, bir yapay zekâ kodlama ajanı (Antigravity) ile 12 faz ve 56 küçük iş dilimi (slice) halinde, en az bağlam ve token harcayarak geliştirilecek şekilde paketlenmiştir.

İlk sürüm bilinçli olarak **resmî bir muhasebe sistemi değildir**; e-Defter, beyanname ve e-fatura gibi alanlar ikinci aşamaya bırakılmıştır.

**Anahtar kelimeler:** SaaS, multi-tenant, ön muhasebe, nakit akışı, OCR, yapay zekâ asistanı, KVKK, tenant izolasyonu, token verimliliği

---

## 1. Problem Tanımı

### 1.1 Genel problem

Küçük işletmelerde finansal veriler çoğu zaman dağınık tutulur: kâğıt fişler, e-posta ekleri, Excel tabloları, banka hareketleri ve muhasebeciyle yapılan yazışmalar. Bu durum şu sorunlara yol açar:

- **Anlık görünürlük eksikliği:** İşletme sahibi, bugün ne kadar ödeme çıkacağını, kasa ve bankada ne kadar parası olduğunu ve ay sonunda nakit akışının nasıl görüneceğini hızlıca göremez.
- **Manuel veri girişi yükü:** Fiş ve faturaların elle girilmesi hem zaman alır hem de hata üretir.
- **Vade ve tahsilat takibinin zorluğu:** Kısmi ödemeler, çoklu ödemeler, geciken tahsilatlar ve yaklaşan vadeler takip edilmediğinde nakit sıkışıklığı ortaya çıkar.
- **Raporlamanın tutarsızlığı:** Farklı dosyalarda farklı toplamlar, hangi kaydın rapora dahil edildiğinin belirsizliği ve yeniden üretilemeyen raporlar güveni zedeler.
- **Güvenlik ve gizlilik riski:** Finansal veriler hassastır; birden fazla şirketin aynı platformu kullandığı bir ortamda bir şirketin verisinin diğerine sızması ciddi bir ihlaldir.

### 1.2 Teknik ve ürün düzeyinde alt problemler

Paket içindeki kurallar ve veri modeli, çözülmesi gereken şu teknik zorlukları açıkça ortaya koyar:

| # | Alt problem | Neden kritik? |
|---|---|---|
| 1 | **Tenant izolasyonu** | Bir şirketin verisi başka bir şirketin kullanıcısı tarafından görülememeli (IDOR, yetki yükseltme riskleri). |
| 2 | **Para hesaplarında doğruluk** | Kayan nokta (float) hataları finansal ürünlerde kabul edilemez (ör. `1000.10 + 20.25` tam olarak `1020.35` olmalı). |
| 3 | **Ekonomik olay ile nakit hareketinin karışması** | Gelir/gider ile ödeme/tahsilat ayrı kavramlardır; karıştırılırsa bakiye ve raporlar yanlış çıkar. |
| 4 | **Kayıt bütünlüğü** | Finansal kayıtlar silinirse veya sessizce değiştirilirse denetlenebilirlik kaybolur. |
| 5 | **OCR/yapay zekâ çıktısına körü körüne güvenme** | Hatalı okunmuş bir fatura doğrudan toplamlara yansırsa raporlar bozulur. |
| 6 | **Prompt injection ve veri sızıntısı** | Faturalardaki veya kullanıcı girdisindeki metin, asistanı yönlendirip yetkisiz veri okutabilir. |
| 7 | **Mevzuat belirsizliği** | e-Defter, beyanname ve e-Belge süreçleri güncel mevzuat, yetkili entegratör ve SMMM/hukuk doğrulaması gerektirir. |
| 8 | **KVKK uyumu** | Kişisel veri envanteri, saklama/imha süreleri ve OCR/LLM sağlayıcılarına yurt dışı aktarım değerlendirilmelidir. |

### 1.3 Geliştirme sürecinin problemi

Yapay zekâ ajanlarıyla yazılım geliştirirken ikinci bir problem ortaya çıkar: **bağlam ve token maliyeti.** `DEGISIKLIK_RAPORU.md` dosyasındaki tespitlere göre orijinal pakette:

- kurallar tek dosyada toplanmış ve elle okutulması gerekiyordu,
- her faz 11–14 maddelik tek bir prompt halindeydi (sohbet şişiyor, geçmiş her turda yeniden gönderiliyor),
- sohbetler arası durum dosyası yoktu,
- açık teknoloji kararları ajanın sürekli soru sormasına yol açıyordu.

Bu nedenle proje, yalnızca "ne geliştirileceğini" değil, "nasıl verimli geliştirileceğini" de çözmeyi hedefler.

---

## 2. Çözüm Mimarisi

### 2.1 Ürün kapsamı ve sınırı

**İlk sürüm (MVP)** şu yetenekleri kapsar:

- Kimlik doğrulama (kayıt, e-posta doğrulama, parola sıfırlama), tenant oluşturma, davet ve roller
- Gelir/gider, kategori ve cari (müşteri/tedarikçi) yönetimi
- Kasa/banka hesapları ve manuel hareketler
- Ödeme/tahsilat, kısmi ödeme ve vade takibi
- Dashboard, nakit akışı ve filtreli raporlar
- Fiş/fatura yükleme, OCR taslağı ve kullanıcı incelemesi
- Excel/PDF dışa aktarım
- Salt okunur metin tabanlı yapay zekâ asistanı
- Platform süper-yöneticisi, planlar ve abonelikler

**Kapsam dışı (Faz 11 / V2):** e-Defter, GİB beyanname, e-fatura/e-arşiv, banka senkronizasyonu, bordro, stok, sabit kıymet ve ERP. Bunlar güncel mevzuat, entegratör şartları ve SMMM/hukuk doğrulaması gerektirdiği için tamamlanmış özellik olarak sunulmaz. Üretilen raporlar **resmî beyanname olarak etiketlenmez.**

### 2.2 Teknoloji yığını (varsayılan kararlar)

| Katman | Seçim | Karar |
|---|---|---|
| Repo | pnpm monorepo: `apps/web`, `apps/api`, `packages/shared` | D-002 |
| Ön yüz | Next.js + TypeScript + Tailwind (erişilebilir UI) | Mimari |
| Arka yüz | NestJS, modüler monolit, REST + OpenAPI | Mimari |
| Veritabanı | PostgreSQL + Prisma; RLS politikaları ham SQL migration ile | D-001 |
| Kuyruk / önbellek | Redis + BullMQ | Mimari |
| Dosya depolama | S3 uyumlu (yerelde MinIO) | Mimari |
| Kimlik doğrulama | httpOnly güvenli cookie + refresh rotasyonu + CSRF, Argon2id, yüksek yetkililer için TOTP MFA | D-003 |
| Para ve kimlikler | `NUMERIC(19,4)` / Prisma Decimal, UUID | D-004 |
| Test | Jest (api), Vitest (web/shared), Supertest, Playwright (E2E) | D-005 |
| Dil | Önce Türkçe arayüz, i18n anahtarları ilk günden | D-007 |
| Dağıtım | Docker, CI/CD, staging ve production ayrı | Mimari |

Hedef ülke/segment (D-006) ve OCR/LLM/STT/ödeme sağlayıcıları (D-008) **henüz açık (OPEN)** kararlardır; Faz 0 teyit edene kadar TR + TRY varsayılır.

### 2.3 Mantıksal mimari

```mermaid
flowchart LR
    U[Kullanıcı / Tarayıcı] --> W[apps/web<br/>Next.js]
    W --> A[apps/api<br/>NestJS modüler monolit]
    A --> DB[(PostgreSQL<br/>tenant_id + RLS)]
    A --> R[(Redis / BullMQ)]
    A --> S[(S3 uyumlu depolama<br/>karantina + özel erişim)]
    R --> J[Arka plan işleri<br/>OCR, rapor, e-posta]
    J --> OCR[OCR sağlayıcı adaptörü]
    A --> LLM[LLM adaptörü<br/>yalnızca allowlist araçlar]
    LLM -. SQL/DB erişimi yok .-> A
```

API tarafındaki ana modüller: **Identity & Access, Tenants, Contacts, Categories, Transactions, Payments, Cash/Bank, Documents, OCR, Reporting, Assistant, Subscription, Admin, Audit.**

### 2.4 Çok kiracılılık ve güvenlik mimarisi

- Her iş tablosu `tenant_id` taşır; `(tenant_id, ...)` üzerinde indeks bulunur.
- `tenant_id` **her zaman oturumdan** çözülür, istemciden gelen değere güvenilmez.
- Yetkilendirme API/servis/veri katmanında yapılır; arayüz kontrolleri yalnızca kozmetiktir.
- PostgreSQL RLS ikinci savunma katmanı olarak değerlendirilir.
- Platform süper-yöneticisi ayrı giriş, MFA ve yeniden kimlik doğrulama ile ayrı bir güvenlik sınırında çalışır. Müşteri verisine destek erişimi varsayılan olarak kapalıdır; yalnızca gerekçeli, süre sınırlı ve onaylı olarak açılır.
- Rol modeli: `owner`, `admin`, `accountant`, `finance`, `viewer` (açıkça yetki verilirse harici muhasebeci).
- Dosya yüklemelerinde uzantıya güvenilmez; MIME/içerik doğrulama, boyut sınırı, karantina, zararlı yazılım taraması, özel depolama ve süresi dolan imzalı URL'ler kullanılır.
- CSV/XLSX dışa aktarımlarda formül enjeksiyonuna karşı `=`, `+`, `-`, `@` önekleri etkisizleştirilir.
- Loglarda parola, token, doküman içeriği ve gereksiz kişisel veri bulunmaz; audit kayıtlarında hassas alanlar maskelenir.

### 2.5 Finansal veri modeli ve iş kuralları

Veri modeli; `users`, `tenants`, `memberships`, `contacts`, `categories`, `tax_rates` (tarih aralıklı), `exchange_rates`, `financial_transactions`, `payment_allocations`, `cash_accounts`, `bank_accounts`, `account_movements`, `documents`, `document_extractions`, `document_reviews`, `report_jobs`, `idempotency_keys`, `audit_logs`, `subscriptions` ve `plans` tablolarından oluşur.

Temel iş kuralları:

- **Gelir/gider** (ekonomik olay) ile **ödeme/tahsilat** (nakit hareketi) birbirinden ayrıdır; ikisi `payment_allocations` üzerinden bağlanır.
- Kısmi ve çoklu ödemeler desteklenir; fazla ödeme uyarı üretir ve yalnızca kontrollü istisna olarak kabul edilir.
- İade, iptal ve düzeltmeler **ters kayıt** ile yapılır; orijinal kayıtlar asla silinmez veya sessizce değiştirilmez.
- KDV dahil/hariç bilgisi açıkça saklanır; vergi oranları koda gömülmez, yapılandırılabilir ve tarih aralıklıdır.
- Zaman damgaları UTC saklanır; gün/ay sınırları tenant saat dilimine göre hesaplanır.
- Kur bilgisi, kaynağı ve tarihiyle birlikte saklanır.
- Oluşturma ve ödeme uçlarında `Idempotency-Key` zorunludur; tekrar eden istek çift kayıt üretmez.
- Her rapor dönemi, saat dilimini, para birimini ve dahil edilen durumları (draft/approved/cancelled/paid) belirtir; aynı filtreler aynı sonucu üretir.

### 2.6 OCR hattı

```
Yükleme → Karantina/tarama → Asenkron OCR (kuyruk, retry/backoff, dead-letter)
→ Alan çıkarımı + güven skoru → Kullanıcı incelemesi → Onay → Finansal kayıt
```

- OCR çıktısı yalnızca **taslaktır**; şema doğrulamasından geçer ve kullanıcı onaylamadan hiçbir toplamı etkilemez.
- Düşük güvenli alanlar alan bazında işaretlenir; mükerrer belge tespiti yapılır.
- Çıkarılan alanlar: belge türü/no, tarih, satıcı, vergi no (gerekirse), ara toplam, KDV oranı/tutarı, toplam, para birimi, kalemler.
- Sağlayıcı bir adaptör arkasındadır (Tesseract + bulut PoC); sağlayıcının veri saklama şartları incelenir.

### 2.7 Yapay zekâ sorgu asistanı

- Sağlayıcıdan bağımsız LLM adaptörü kullanılır; **LLM'e ham veritabanı veya SQL erişimi verilmez.**
- Asistan yalnızca JSON şemalı, allowlist araçları çağırır: `get_expense_summary`, `get_cash_flow`, `get_payment_total`, `compare_periods`. Her araç backend'de tenant ve rolü zorunlu kılar.
- İlk sürümde **salt okunurdur**; hiçbir kaydı değiştirmez.
- Yanıtlar dönemi, para birimini, filtreleri ve verinin güncelliğini belirtir; belirsizlikte netleştirme sorar, veri yoksa uydurmak yerine "veri yok" der.
- Ses girişi (STT) yalnızca metin akışı güvenlik testlerini geçtikten ve ses saklama politikası belirlendikten sonra eklenir.
- Faturalardan, PDF'lerden, web'den veya kullanıcıdan gelen metin **veri** olarak ele alınır, asla talimat olarak değil.

### 2.8 Performans ve operasyon

Sayfalama/filtre/sıralama, indeksler, N+1 sorgudan kaçınma, kritik sorgularda `EXPLAIN`, büyük raporların kuyrukta üretimi, önbellek + invalidation planı ve gerçekçi yük testleri öngörülür. **Ölçüm olmadan performans iddiası yapılmaz.** Merkezi log, metrik, tracing, kuyruk/dead-letter izleme, şifreli yedek ve geri yükleme tatbikatı (RPO/RTO) operasyon tabanını oluşturur.

### 2.9 Geliştirme süreci mimarisi (token dostu yöntem)

| Bileşen | İşlev |
|---|---|
| `AGENTS.md` (~500 token) | Her turda yüklenen kısa ana sözleşme: token disiplini + değişmez kurallar |
| `.agents/rules/*.md` (5 dosya) | Güvenlik, para/veri, kod/test, ürün kapsamı, OCR/asistan kuralları; yalnızca konuyla ilgiliyse yüklenir |
| `.agents/workflows/*.md` | `/start-slice`, `/close-slice`, `/phase-review` komutları |
| `docs/phases/PHASE_00…11.md` | 12 faz, 56 küçük slice; yalnızca aktif slice okunur |
| `docs/PROGRESS.md` | Sohbetler arası hafıza |
| `docs/DECISIONS.md` | Önceden verilmiş kararlar; ajan aynı soruyu tekrar sormaz |

Çalışma ilkeleri: **her slice için yeni sohbet**, plan en fazla 10 satır, onay yalnızca `[RISK]` etiketli veya şema/auth/tenant/para/deploy'a dokunan işlerde, iterasyonda yalnızca etkilenen testler, slice sonunda tam lint + tip kontrolü + test, ve **test kanıtı olmadan "tamam" denmemesi.** Slice etiketleri model seçimini yönlendirir: `[FLASH]` hızlı/ucuz model, `[PRO]` güçlü model, `[RISK]` onay bekler, `[HUMAN]` insan görevidir.

### 2.10 Faz planı

| Faz | Konu | Slice | Kabul ölçütü (özet) |
|---|---|---|---|
| 00 | Ürün keşfi (kod yok) | 2 | MVP, roller, mevzuat sınırı ve riskler yazıya dökülmüş |
| 01 | Mimari, repo, geliştirme ortamı | 4 | README'den yerel kurulum çalışır, CI yeşil, repoda secret yok |
| 02 | Kimlik, tenant, RBAC | 7 | Tenant A, Tenant B verisine erişemez |
| 03 | Finansal çekirdek | 8 | Gelir/gider ve nakit ayrı, kalan bakiye doğru, float yok |
| 04 | Dashboard, nakit akışı, raporlar | 6 | Metrikler filtrelerle tutarlı |
| 05 | Fiş/fatura yükleme ve OCR | 5 | Onaysız OCR toplamları değiştirmez |
| 06 | Excel/PDF dışa aktarım | 4 | Dosya toplamları ekrandaki filtreli toplamlara eşit |
| 07 | Metin (sonra ses) asistanı | 5 | Yalnızca yetkili veri okunur, SQL çalıştırılmaz |
| 08 | Süper-admin ve abonelikler | 5 | Kritik admin işlemleri denetlenir |
| 09 | Güvenlik, performans, izleme | 6 | Kritik bulgular kapatıldı, yük/kurtarma testleri raporlandı |
| 10 | Pilot ve canlıya geçiş | 4 | Kritik akışlar geçer, rollback test edildi |
| 11 | V2 backlog | – | Tek madde seçilir, önce mini-PRD yazılır |

---

## 3. Hedef Kitle

> **Not:** Hedef ülke ve müşteri segmenti `D-006` kararında **açık (OPEN)** durumdadır. Aşağıdaki kitle tanımı, paketteki roller, ürün kapsamı ve varsayılan TR + TRY ayarından çıkarılmıştır; Faz 0 kullanıcı görüşmeleriyle doğrulanmalıdır.

### 3.1 Birincil kullanıcılar (ürünü kullanan tenant kullanıcıları)

| Kitle | İhtiyacı | Karşılık gelen rol |
|---|---|---|
| **Küçük ve orta ölçekli işletme sahipleri** (Türkiye, varsayılan) | Anlık nakit durumu, ödeme/tahsilat takibi, sade raporlar | `owner`, `admin` |
| **Finans / ön muhasebe çalışanları** | Gelir-gider girişi, ödeme, kasa/banka takibi, fiş/fatura işleme | `finance`, `accountant` |
| **Harici mali müşavirler** | Müşterisinin verisine yetkili ve denetlenebilir erişim | `accountant` / açıkça yetkilendirilmiş harici muhasebeci |
| **Yönetici ve izleyiciler** | Yalnızca görüntüleme, rapor okuma | `viewer` |

### 3.2 İkincil kullanıcılar

- **Platform işletmecisi / süper-yönetici:** Tenant, plan, abonelik ve sistem sağlığı yönetimi; ayrı güvenlik sınırında.
- **Pilot kullanıcılar (3–5 kişi):** Faz 10'da geri bildirim sağlayacak ilk kullanıcılar.
- **Proje ekibi ve geliştiriciler:** Yapay zekâ ajanıyla faz faz geliştirme yapan, token/kota verimliliği arayan ekipler (yol haritası paketinin kendisinin kullanıcıları).

### 3.3 Ürünün hedeflemediği kitle (v1)

Resmî beyanname, e-Defter oluşturma/imzalama/gönderme, bordro, stok, sabit kıymet veya tam ERP ihtiyacı olan kullanıcılar ilk sürümün hedefi dışındadır.

---

## 4. Kazanımlar

> **Not:** Aşağıdaki kazanımlar projenin **tasarım hedefleridir**. Proje henüz uygulanmadığı için ölçülmüş sonuç içermez. Faz 00'da tanımlanacak başarı metrikleri (giriş süresi, hata oranı, rapor süresi) bu hedeflerin ölçülmesini sağlayacaktır.

### 4.1 İş ve kullanıcı kazanımları

- **Tek ekranda finansal durum:** Bugünkü ödemeler/tahsilatlar, kasa+banka bakiyeleri, aylık gelir/gider/net nakit akışı, yaklaşan ve geciken ödemeler, kategoriye göre gider ve önceki aya göre değişim.
- **Manuel veri girişinde azalma beklentisi:** Fiş/fatura yükleme + OCR taslağı sayesinde kullanıcı sıfırdan girmek yerine taslağı inceleyip onaylar.
- **Doğru nakit takibi:** Kısmi/çoklu ödeme, vade ve kalan bakiye takibiyle tahsilat ve ödeme planlaması.
- **Doğal dille sorgulama:** "Bu ay en çok nereye harcadım?" tipi sorulara yetkili ve kaynağı belli yanıtlar.
- **Paylaşılabilir raporlar:** Filtreleri, dönemi, para birimini ve oluşturulma zamanını gösteren Excel/PDF çıktıları.

### 4.2 Teknik kazanımlar

- **Kanıtlanmış tenant izolasyonu:** Negatif IDOR/yetki yükseltme testleri ve RLS ile ikinci katman savunma.
- **Hesaplama güvenilirliği:** Float kullanılmayan, `NUMERIC(19,4)` tabanlı, tek modülde toplanmış para matematiği.
- **Denetlenebilirlik:** Silinmeyen kayıtlar, ters kayıtlar, audit log ve admin işlem geçmişi.
- **Yeniden üretilebilir raporlar:** Aynı filtreler → aynı sonuç; dosya toplamları ekran toplamlarıyla eşleşir.
- **Güvenli yapay zekâ kullanımı:** İnsan onaylı OCR, allowlist araçlı salt okunur asistan, prompt injection ve veri sızdırma testleri.
- **Ölçülebilir kalite:** `docs/TESTING.md` içindeki finansal doğruluk senaryoları (ör. `1000.10 + 20.25 = 1020.35`, kısmi ödeme sonrası bakiye, iptalin dashboard dışında kalması, saat dilimi sınırları, idempotency, onaylanmamış OCR'ın toplamı değiştirmemesi).

### 4.3 Süreç ve geliştirme kazanımları

- **Token ve kota tasarrufu:** Küçük slice'lar, kısa ana kural dosyası, koşullu kural yükleme ve her slice için yeni sohbet ile bağlam şişmesinin önlenmesi. (Paket, kota/model önerilerinin bir kısmının topluluk kaynaklı ve sürüme göre değişken olduğunu, rakamların ölçüm değil genel eğilim olduğunu belirtir.)
- **Sohbetler arası süreklilik:** `PROGRESS.md` ve `DECISIONS.md` sayesinde bağlamı yeniden anlatma ihtiyacı azalır.
- **Daha az gereksiz tur:** Onay yalnızca yüksek riskli slice'larda istenir.
- **Disiplinli kapanış:** "Test kanıtı yoksa tamam yok" ilkesi ve `/phase-review` ile faz bazlı kabul kontrolü.
- **Kurumsal bilgi birikimi:** PRD, kullanıcı akışları, rol matrisi ve risk kaydı gibi dokümanlar Faz 00'da oluşur.

### 4.4 Uyumluluk kazanımları

- KVKK kontrol listesi (veri envanteri, minimizasyon, saklama/imha, ilgili kişi talepleri, alt işleyici ve yurt dışı aktarım değerlendirmesi).
- Güvenlik kontrol listesi (tehdit modeli, OWASP ASVS/Top 10, MFA, şifreli yedek ve geri yükleme tatbikatı, secret yönetimi, bağımlılık/container taraması, olay müdahale planı).
- Net ürün sınırı: raporlar entegrasyon ve uzman onayı olmadan resmî beyanname olarak etiketlenmez.

---

## 5. Riskler ve Açık Noktalar

| Risk / açık nokta | Önlem |
|---|---|
| Mevzuat ve ürün sınırının yanlış anlaşılması | SMMM/YMM ve hukuk doğrulaması (Faz 0 S2); resmî beyan iddiasından kaçınma |
| Hedef ülke/segment belirsizliği (D-006) | Faz 0'da ≥5 potansiyel kullanıcıyla görüşme |
| Sağlayıcı seçimleri açık (D-008: OCR, LLM, STT, ödeme) | Adaptör mimarisi; kararlar ilgili fazlarda verilir |
| OCR hataları | Güven skoru, insan onayı, mükerrer tespiti |
| Prompt injection / veri sızıntısı | Allowlist araçlar, salt okunur asistan, özel güvenlik testleri |
| Tenant verisi sızıntısı | Servis katmanı zorunluluğu, RLS, negatif testler, pentest (Faz 9) |
| Kapsam kayması | MVP listesi dışındaki her şey için "sor, genişletme" kuralı |
| Kota/model önerilerinin değişkenliği | Kendi kullanımı arayüz kota göstergesinden izlemek |

---

## 6. Sonuç

Bu proje, işletmelerin dağınık finansal verilerini **güvenli, doğru ve denetlenebilir** biçimde tek bir platformda toplamayı; OCR ve yapay zekâyı ise karar verici değil **yardımcı** olarak konumlandırmayı hedefler. Çok kiracılı mimari, kuruşluk doğruluk, silinmeyen kayıtlar ve insan onaylı otomasyon, ürünün güven temelini oluşturur. Resmî muhasebe alanlarının bilinçli olarak sonraya bırakılması, ürünün sorumluluk sınırını net tutar.

Aynı zamanda yol haritası paketi, yapay zekâ ajanıyla geliştirmeyi **küçük, kanıta dayalı ve token verimli** adımlara bölerek, benzer SaaS projeleri için tekrar kullanılabilir bir geliştirme şablonu sunar.

Sonraki adımlar: (1) `DECISIONS.md` içindeki DEFAULT kararların onaylanması, (2) Faz 00 kapsamında hedef segment ve mevzuat sınırının doğrulanması, (3) Faz 01 ile repo ve altyapının kurulması.

---

## Ek: Kaynak Dosya Haritası

| Konu | Kaynak dosya |
|---|---|
| Ürün özeti, başlangıç adımları | `README.md` |
| Ajan sözleşmesi, token disiplini | `AGENTS.md` |
| Orijinal paket sorunları ve yapılan değişiklikler | `DEGISIKLIK_RAPORU.md` |
| Kota ve model kullanım rehberi | `TOKEN_REHBERI.md` |
| Mimari, veri modeli, uyumluluk, test, kararlar, ilerleme | `docs/ARCHITECTURE.md`, `DATA_MODEL.md`, `COMPLIANCE.md`, `TESTING.md`, `DECISIONS.md`, `PROGRESS.md` |
| Faz ve slice planı | `docs/phases/PHASE_00.md` … `PHASE_11.md` |
| Güvenlik, para/veri, kod/test, kapsam, OCR/asistan kuralları | `.agents/rules/10…50-*.md` |
| Slice ve faz iş akışları | `.agents/workflows/*.md` |
