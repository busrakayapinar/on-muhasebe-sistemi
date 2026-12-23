-- İlk (boş) migration. Tablolar Faz 3'te eklenecek.
-- Kural: her tablo migration'ı app_user yetkilerini açıkça GRANT eder ve
-- tenant tablolarında RLS'i ENABLE + FORCE ile açar (ADR-002).
SELECT 1;
