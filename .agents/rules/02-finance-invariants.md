---
description: Muhasebe motoru, para birimi, KDV ve defter bütünlüğü kuralları.
---
# Finansal Alan Kuralları

- Parasal tutarlar DB'de `NUMERIC(19,4)`, TypeScript tarafında `Decimal.js` ile işlenir; `float`/`number` yasaktır.
- Her finansal kayıtta `currency`, `exchange_rate`, `rate_date` ve `rate_source` saklanır.
- Çift taraflı kayıt (double-entry) zorunludur: `SUM(debit) === SUM(credit)` doğrulanmadan commit yapılamaz.
- `POSTED` durumundaki kayıtlar `UPDATE` veya `DELETE` edilemez; düzeltme yalnızca `REVERSAL` kaydıyla yapılır.
- Belge tarihi (`document_date`), işlem tarihi (`transaction_date`), kayıt zamanı (`posted_at` UTC) ve vade tarihi (`due_date`) ayrı kolonlarda tutulur.
- Kapatılmış mali dönemlere (`fiscal_periods.status = LOCKED`) yeni kayıt veya düzeltme girişi engellenir.
- Her mutasyon `Idempotency-Key` ve `audit_logs` kaydı ile korunur.
