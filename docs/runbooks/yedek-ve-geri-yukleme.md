# Yedekleme ve Geri Yükleme

| | |
|---|---|
| Araç | pgBackRest; `backup` servisi (`docker-compose.prod.yml`) |
| Sıklık | Pazar tam, diğer günler fark yedeği; WAL sürekli (en geç 5 dakikada bir) |
| Şifre | AES-256, sunucudan çıkmadan (`BACKUP_CIPHER_PASS`) |
| Saklama | Son 5 tam yedek ve aralarındaki WAL (`BACKUP_KEEP_FULL`) |
| Hedef | RPO < 15 dakika, RTO < 1 saat |

Belgeler veritabanı yedeğinde değildir; bucket sürümlemesiyle korunur. Redis yedeklenmez: yalnızca kuyruk, sınır sayaçları ve önbellek taşır.

Komutlardaki `DC` şudur: `docker compose -f docker-compose.prod.yml --env-file C:/guvenli/production.env`

## Durum

```powershell
DC exec backup pgbackrest info
```

## Belirli bir ana geri dönme

1. Trafiği ve yazmayı durdurun: `DC stop caddy api ocr-worker backup postgres`
2. Bozuk veriyi **silmeyin**. `postgres-data` hacmini başka ada kopyalayın; neden araştırılacak.
3. Boş hacme geri yükleyin (saat dilimini yazın):

   ```powershell
   DC run --rm --no-deps --user postgres postgres restore.sh "2026-12-28 14:05:00+03"
   ```

   Son duruma dönmek için tarih yazılmaz. Klasör doluysa betik durur.

4. `DC up -d --wait postgres`, ardından aşağıdaki denetim.
5. `DC up -d --wait`. Hemen yeni tam yedek alın: `DC exec backup pgbackrest backup --type=full`
6. Geri dönülen andan sonra girilen kayıtlar kaybolur; etkilenen müşterilere bildirilir.

## Denetim

```sql
-- 0 dönmeli: dengesiz fiş
SELECT count(*) FROM (SELECT 1 FROM journal_lines GROUP BY journal_entry_id
  HAVING sum(base_debit) <> sum(base_credit)) x;
-- Son kayıt anı beklenenle karşılaştırılır
SELECT max(created_at) FROM audit_logs;
```

## Silinen veya bozulan belge

Bucket sürümlemesi açıksa silme yalnızca işaret koyar. Depo panelinden nesnenin önceki sürümü geri yüklenir; yol `tenants/{hesap}/companies/{şirket}/documents/` altındadır.

## Tatbikat

Üç ayda bir ve her büyük sürümden önce yapılır; sonucu [tatbikat kayıtlarına](tatbikat-kayitlari.md) yazılır.

```powershell
node tools/rehearsal.mjs up
node tools/rehearsal.mjs seed
node tools/rehearsal.mjs drill
node tools/rehearsal.mjs down
```
