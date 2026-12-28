# 4STAR — durum

## 2026-12-28: R7'den ayrılma (kullanıcı kararı)

4STAR ile R7 GAMES tamamen bağımsızdır. Kod, veri, marka ya da başka hiçbir şey birleştirilmez. Tek bağlantı R7 Broadcast Engine Partner API'dir:

- 4STAR yalnız kendi alanını kullanır ve veri kaynağı yalnız PCOB'dur.
- Yapay zekâ gözlemcisi yalnız R7'de bulunur.

Bu kararla yapılanlar:

- **Kaldırılanlar:** yayın motorunun kopyası, yani yayın paneli (`frontend/`), yayın uçları, soket, motor kütüphaneleri, `Broadcast*` tabloları ve motor testleri.
  - Yedek: `.yedek/20261228-bagimsiz/4wos-tam.tar.gz` ve git geçmişi.
  - Veritabanı yedeği: `backend/prisma/4wos.db.bak-20261228-bagimsiz` (wal/shm dahil).
- **Turnuvalar:** sıralama, maç, canlı tablo ve takvim R7 Partner API'den okunur (`backend/lib/r7Client.js`). Turnuva kaydına `r7TournamentId` alanı eklendi.
- **Turnuva yönetimi:** site paneline Turnuvalar bölümü eklendi.
- **Takım aktarımı:** R7'deki maça misafir takım olarak API ile yapılır.
- **Uzaktan erişim:** `UZAK_AC.bat` 4STAR'ın kendi cloudflared kopyasını kullanır.

## Açık işler
- R7 Partner API'nin canlı adresi ve 4STAR anahtarı (R7 sunucusu canlıya alınınca).
- PCOB resmî belgesi (R7 tarafında). Belge gelene kadar bağlantı "yapılandırılmadı" der.
