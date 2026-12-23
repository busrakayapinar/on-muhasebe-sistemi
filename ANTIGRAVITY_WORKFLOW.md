# Antigravity Token Dostu Çalışma Rehberi

## 1. Neden 12 Küçük Faz?
Büyük tek parça yol haritaları LLM bağlam penceresini hızla doldurur, modelin eski kuralları unutmasına (context drift) ve yüksek token maliyetine yol açar. Bu projede her faz **izole, test edilebilir ve tek oturumda bitirilebilir** şekilde bölünmüştür.

## 2. Token Tasarrufu İçin Altın Kurallar
1. **Her Faz İçin Yeni Sohbet Açın:** Faz 2 bittiğinde eski sohbeti kapatın, yeni sohbet açıp yalnızca Faz 3 promptunu verin.
2. **Aynı Anda Tek Faz Dosyası:** Antigravity'ye yalnızca `phases/faz-XX-*.md` dosyasını okutun.
3. **Git Branch Disiplini:** Her fazda `git checkout -b feat/faz-XX` açın; faz testleri geçince `main` branch'ine merge edin.
4. **Önce Plan, Sonra Kod:** Her fazda önce 10 satırlık dosya/şema planını onaylayın, ardından kodu yazdırın.

## 3. Kopyala-Yapıştır Faz Başlangıç Promptu

Her yeni faza başlarken aşağıdaki şablonda sadece `[FAZ_DOSYASI]` kısmını değiştirip Antigravity'ye gönderin:

```text
AGENTS.md, ARCHITECTURE.md ve yalnızca phases/[FAZ_DOSYASI] dosyasını oku.
Diğer faz dosyalarını okuma.

Henüz kod yazma. Önce:
1. Bu fazın kapsamını ve kapsam dışı bırakılanları 5 maddede özetle.
2. Oluşturulacak/değiştirilecek dosyaların tam listesini ver.
3. Tenant izolasyonu, finansal bütünlük ve güvenlik risklerini belirt.
4. Kabul kriterlerini ve çalıştıracağın test komutlarını yaz.

Onayımı aldıktan sonra bu fazı adım adım uygula ve testleri çalıştır.
```

### Örnek Kullanım Sırası:
- **Oturum 1:** `phases/faz-01-kesif-ve-mimari-kararlar.md`
- **Oturum 2:** `phases/faz-02-monorepo-ve-ci-altyapisi.md`
- **Oturum 3:** `phases/faz-03-kimlik-mfa-ve-multi-tenant-rls.md`
- ... ve bu şekilde `faz-12`ye kadar ilerleyin.
