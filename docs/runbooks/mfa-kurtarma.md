# MFA Kurtarma

Kullanıcı hem doğrulama uygulamasını hem kurtarma kodlarını kaybettiğinde uygulanır. Kurtarma kodu olan kullanıcı giriş ekranından kendisi devam eder; bu süreç gerekmez.

**Neden sıkı:** MFA sıfırlamak, hesabı ele geçirmenin en kolay yoludur. Tek kişinin kararıyla veya yalnızca e-posta talebiyle yapılmaz.

## Adımlar

1. **Talep.** Kullanıcı kayıtlı e-posta adresinden yazar. Telefonla gelen talep tek başına yeterli değildir.
2. **Kimlik doğrulama (birinci kişi).** Aşağıdakilerin ikisi doğrulanır:
   - Sözleşmedeki telefon numarası **geri aranır**; arayanın verdiği numara kullanılmaz.
   - Son abonelik ödemesinin tarihi ve tutarı sorulur.
   - Hesabın diğer sahibi (varsa) kendi oturumundan destek talebi açarak onaylar.
3. **Onay (ikinci kişi).** Doğrulamayı yapmayan ikinci yetkili kaydı inceler ve onaylar.
4. **Bekleme.** Kayıtlı e-posta adresine "MFA sıfırlanacak, siz istemediyseniz yanıtlayın" bildirimi gönderilir ve 24 saat beklenir.
5. **Sıfırlama.** Komut MFA'yı ve kurtarma kodlarını siler, bütün oturumları kapatır ve denetim izine yazar. İki onaylayan aynı kişi olamaz.

   ```powershell
   pnpm admin:reset-mfa kisi@ornek.com --talep DESTEK-123 --dogrulayan ayse --onaylayan mehmet
   ```

   Yayın ortamında aynı komut: `docker compose … run --rm migrate node scripts/reset-mfa.mjs …`

6. **Sonrası.** Kullanıcı parolasıyla girer; hesap sahibi rolünde MFA yeniden kurulmadan hiçbir veri açılmaz.

Kimlik belgesi fotoğrafı istenmez ve saklanmaz (KVKK veri minimizasyonu). `[UZMAN ONAYI]`
