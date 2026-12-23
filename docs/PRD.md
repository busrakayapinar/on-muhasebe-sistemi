# Ürün Gereksinim Belgesi (PRD)

- **Sürüm:** 0.1
- **Tarih:** 2026-12-23
- **İlgili belgeler:** [RBAC_MATRIX.md](RBAC_MATRIX.md) · [TR_ACCOUNTING_RULES.md](TR_ACCOUNTING_RULES.md) · [API_CONVENTIONS.md](API_CONVENTIONS.md) · [VERI_MODELI_NETLESTIRME.md](VERI_MODELI_NETLESTIRME.md)

> `[UZMAN ONAYI]` etiketi, mali müşavir veya hukukçu doğrulamadan kesin kabul edilmeyecek maddeleri gösterir.

## 1. Ürün Özeti

KOBİ'lerin ve mali müşavir ofislerinin gelir, gider, cari, kasa/banka ve belge takibini tek yerden yaptığı, çok kiracılı (multi-tenant) bir ön muhasebe platformu.

**Çözülen sorunlar**
- KOBİ, nakit durumunu ve kimin ne kadar borçlu olduğunu dağınık Excel dosyalarından çıkarmaya çalışıyor.
- Mali müşavir, her mükellefin belgesini ayrı kanaldan topluyor ve elle giriyor.
- Kayıtlar sonradan değiştirilebildiği için kimin neyi ne zaman düzelttiği izlenemiyor.

**Ürün ne değildir:** Resmî defter, beyanname veya e-Belge gönderim aracı değildir. Ürettiği vergi sonuçları ön kontrol niteliğindedir. `[UZMAN ONAYI]`

## 2. Hedef Kitle

| Segment | Profil | Kiracı yapısı | Temel ihtiyaç |
|---|---|---|---|
| **KOBİ** | Küçük/orta ölçekli işletme, 1–3 şirket | 1 tenant → 1–3 company | Nakit takibi, cari ekstre, gider belgesi arşivi |
| **Mali Müşavir Ofisi** | Çok sayıda mükellefi olan ofis | 1 tenant (ofis) → N company (mükellef) | Mükellefler arası hızlı geçiş, toplu belge onayı, KDV ön kontrol |

### Personalar

| Persona | Rol | Başarı tanımı |
|---|---|---|
| İşletme sahibi | `TenantOwner` | Kasa, banka ve vadesi geçen alacağı tek ekranda görür |
| Şirket yöneticisi | `CompanyAdmin` | Kendi şirketinin kullanıcılarını ve ayarlarını yönetir |
| Mali müşavir / muhasebeci | `Accountant` | Taslakları inceler, onaylar, dönemi kapatır |
| Ön muhasebe personeli | `FinanceStaff` | Belge yükler, tahsilat/ödeme taslağı girer |
| Denetçi / danışman | `ReadOnlyAuditor` | Kaydı ve denetim izini değiştirmeden inceler |
| Platform operasyonu | `PlatformAdmin` | Tenant'ı yönetir, finansal veriyi varsayılan olarak göremez |

## 3. MVP Kapsamı

"Geliştirme fazı" sütunu `ROADMAP_INDEX.md` numaralarıdır.

| # | Yetenek | MVP'de olan | Geliştirme fazı |
|---|---|---|---|
| M1 | Kimlik ve oturum | E-posta + parola (Argon2id), TOTP MFA, oturum iptali | 3 |
| M2 | Çok kiracılı yapı | Tenant, çoklu şirket, mükellef geçişi, 6 sabit rol, RLS | 3 |
| M3 | Ana veriler | Hesap planı şablonu, cari kartlar, KDV oranları, kur | 4 |
| M4 | Yevmiye çekirdeği | Taslak → onay, ters kayıt, dönem kilidi | 5 |
| M5 | Hazine | Kasa, banka, POS, tahsilat, ödeme, çek/senet durum takibi | 5 |
| M6 | Günlük operasyon | Gelir/gider girişi, cari ekstre, CSV/Excel import, dashboard | 6 |
| M7 | Belge ve OCR | Private yükleme, mükerrer uyarısı, OCR taslağı, insan onayı | 7 |
| M8 | Raporlama | Gelir-gider, nakit akış, yaşlandırma, KDV ön kontrol, Excel/PDF | 8 |
| M9 | Denetim izi | Append-only `audit_logs`, izleme ekranı | 3–8 |
| M10 | Yayın kapısı | Negatif tenant testleri, yük testi, yedekten dönüş tatbikatı | 12 |

### Temel kullanıcı akışları

1. **Belgeden kayda:** Belge yüklenir → tarama ve mükerrer kontrolü → OCR alan adayları → yetkili kullanıcı inceler → `DRAFT` fiş → onay → `POSTED`.
2. **Tahsilat:** Cari seçilir → tutar ve kasa/banka girilir → dengeli fiş taslağı oluşur → onaylanır → bakiye ve ekstre güncellenir.
3. **Düzeltme:** Hatalı `POSTED` fiş seçilir → gerekçe girilir → ters kayıt oluşur → doğru fiş ayrıca girilir. Orijinal fiş değişmez.
4. **Mükellef geçişi:** Müşavir şirket seçiciden mükellef değiştirir → sunucu üyeliği yeniden doğrular → tüm veri yeni şirket kapsamında yüklenir.
5. **Dönem kapatma:** Taslak ve dengesizlik kontrolü → `SOFT_CLOSED` → `LOCKED`.

## 4. MVP Kapsam Dışı (Ürün Faz 2+)

Buradaki "Ürün Faz 2+", MVP sonrası sürüm demektir; geliştirme yol haritasındaki "Faz 2" değildir.

| Özellik | Neden ertelendi | Geliştirme fazı |
|---|---|---|
| Yazılı/sesli AI finans asistanı | Güvenilir rapor servisleri önce oturmalı | 9 |
| Abonelik, ödeme webhook'u, kota yönetimi | Pilot müşteriler elle yönetilebilir | 10 |
| MT940/Excel banka mutabakatı (otomatik eşleştirme) | Yevmiye ve hazine çekirdeğine bağımlı | 11 |
| e-Fatura/e-Arşiv entegratör adaptörü | Sözleşme ve resmî onay gerekir `[UZMAN ONAYI]` | 11 |

**Yol haritasında da yer almayanlar:** e-Defter ve beyanname gönderimi, bordro/SGK, stok ve üretim, sabit kıymet amortismanı, enflasyon düzeltmesi, yerel mobil uygulama, kullanıcı tanımlı roller, Türkiye dışı vergi motorları.

## 5. Değişmez Ürün Kuralları

1. Tenant ve şirket kapsamı sunucuda doğrulanır; istemciden gelen ID yetki kanıtı değildir.
2. Para hesabı `Decimal.js` ve `NUMERIC(19,4)` ile yapılır.
3. `POSTED` kayıt güncellenmez ve silinmez.
4. OCR/AI çıktısı insan onayı olmadan kesin kayda dönüşmez.
5. AI asistan serbest SQL üretmez.
6. Arayüzde "Resmî e-Defter" veya "Beyanname Gönderimi" ibaresi kullanılmaz. `[UZMAN ONAYI]`

## 6. İşlevsel Olmayan Gereksinimler

| Alan | Gereksinim |
|---|---|
| Güvenlik | RLS (`ENABLE` + `FORCE`), `PlatformAdmin` ve `TenantOwner` için zorunlu MFA |
| Dosya | En fazla 15 MB, magic-byte kontrolü, 5 dk süreli imzalı URL |
| Erişilebilirlik | WCAG AA |
| Dil ve biçim | Türkçe arayüz, `Europe/Istanbul` varsayılan saat dilimi, zaman damgaları UTC |
| Loglama | TCKN/VKN, token ve belge içeriği loglanmaz |
| KVKK | Veri sorumlusu/işleyen rolleri, saklama süresi ve veri lokasyonu yayından önce netleşir `[UZMAN ONAYI]` |

### Performans hedefleri (öneri, Faz 12'de ölçülecek)

- Liste ve ekstre uçları: p95 < 500 ms
- Dashboard (cache'li): p95 < 300 ms
- OCR sonucu: belgelerin %95'inde < 60 sn

## 7. Başarı Ölçütleri (öneri)

- Yeni kullanıcının ilk onaylı kaydına kadar geçen medyan süre < 15 dk
- Tenant'lar arası veri sızıntısı: 0
- Dengesiz `POSTED` fiş: 0
- OCR alanlarında kullanıcı düzeltmesi gerekmeyen oran ≥ %80

## 8. Açık Kararlar

| # | Soru | Karar sahibi | En geç |
|---|---|---|---|
| A1 | Pilot, 9–11. geliştirme fazları beklenmeden 12. fazla açılabilir mi? | Ürün sahibi | Faz 8 sonu |
| A2 | Belge ve kayıt saklama süreleri `[UZMAN ONAYI]` | Hukuk + mali müşavir | Faz 7 |
| A3 | Üretim veri lokasyonu: Türkiye mi AB mi? `[UZMAN ONAYI]` | Ürün sahibi + hukuk | Faz 12 |
| A4 | Yuvarlama yönteminin e-Belge doğrulamasıyla uyumu `[UZMAN ONAYI]` | Mali müşavir | Faz 4 |
