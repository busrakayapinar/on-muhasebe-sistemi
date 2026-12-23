# ADR-001: Modüler Monolit (NestJS) ve Drizzle ORM

- **Tarih:** 2026-12-23
- **Durum:** Kabul Edildi
- **İlgili Faz:** Faz 1 (uygulama: Faz 2)

## Bağlam

Yevmiye, hazine, cari ve belge modülleri aynı finansal işlemde birlikte değişir. Örneğin bir tahsilat fişi, kasa bakiyesini ve denetim izini aynı anda yazmalıdır. Bu yazımların ya tamamı ya hiçbiri gerçekleşmelidir. Ayrıca RLS için her transaction'da PostgreSQL oturum değişkeni ayarlanabilmeli ve şema SQL düzeyinde denetlenebilmelidir.

## Karar

1. Backend, tek dağıtım birimi olan **NestJS 11 modüler monolit** olarak yazılır. Modüller `ARCHITECTURE.md` Bölüm 2'deki dokuz modüldür.
2. Modüller birbirinin tablosuna veya repository'sine doğrudan erişmez; yalnızca dışa açılan servisleri kullanır. Transaction nesnesi (`tx`) servis çağrısına parametre olarak geçer.
3. Yevmiye satırlarını yalnızca `AccountingModule` yazar.
4. Tek ayrık servis **Python FastAPI OCR worker**'dır. PostgreSQL'e doğrudan yazmaz; sonucu API doğrular ve kaydeder.
5. Veri erişimi **Drizzle ORM**, migration **Drizzle Kit** ile yapılır. RLS politikaları, trigger'lar ve yetkiler elle yazılmış SQL migration olarak repoda tutulur.
6. Tüm tenant sorguları `withTenantContext(...)` üzerinden geçer (bkz. [ADR-002](002-postgresql-rls-multi-tenant.md)).
7. Drizzle sürümü "latest" olarak bırakılmaz; Faz 2'de seçilen sürüm lockfile'da sabitlenir.

## Alternatifler ve Neden Elendikleri

- **Mikroservisler:** Finansal işlem servisler arasına bölünür, saga/outbox karmaşıklığı ve işletim yükü getirir. Bu ölçekte karşılığı yok.
- **Sınırsız (klasik) monolit:** Başlangıçta hızlıdır, ancak yevmiye kurallarının farklı modüllerden atlanmasına açık kapı bırakır.
- **Prisma:** Olgun bir araçtır; ancak transaction'a özel `SET LOCAL`, RLS ve elle SQL ağırlıklı bu projede Drizzle'ın SQL'e yakınlığı daha uygundur.
- **TypeORM:** Entity yaşam döngüsü ve örtük kaydetme davranışı, değişmez defter yaklaşımı için fazla örtüktür.

## Sonuçlar ve Riskler

- **Olumlu:** Tek veritabanı transaction'ı, basit dağıtım, paylaşılan tipler, kolay entegrasyon testi.
- **Risk — sınır aşınması:** Modüller arası yasak import'lar Faz 2'de lint kuralıyla engellenmeli.
- **Risk — Drizzle API değişimi:** Sürüm yükseltmeleri ayrı iş olarak ve testlerle yapılmalı.
- **Risk — ağır işler:** PDF/Excel ve OCR işleri API sürecinde değil BullMQ worker'larında çalışmalı.
- **Yeniden değerlendirme koşulu:** Bir modülün bağımsız ölçeklenmesi gerektiği ölçümle gösterilirse.
