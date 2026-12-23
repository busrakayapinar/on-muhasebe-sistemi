---
description: Token optimizasyonu, faz yönetimi ve Git branch disiplini.
---
# Token ve Faz Disiplini

- Bağlam penceresini korumak için yalnızca aktif faz dosyasını (`phases/faz-XX-*.md`) oku; diğer faz dosyalarını gereksiz yere bağlama yükleme.
- Her faz için ayrı bir Git branch'i kullan (`feat/faz-01-altyapi`, `feat/faz-02-auth-tenant` vb.).
- Büyük dosyalar üretmek yerine modüler, tek sorumluluklu (Single Responsibility) dosyalar oluştur.
- Bir fazdaki tüm `- [ ]` maddeleri ve çıkış kriterleri test edilip `[x]` olmadan sonraki faza geçme.
- Her faz bitiminde kısa bir "Faz Özeti + Sonraki Sohbet Başlangıç Promptu" üret.
