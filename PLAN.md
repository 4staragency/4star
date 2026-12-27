# 4WOS Yayın Motoru — aktarma planı

Kaynak: R7 GAMES yayın motoru (`Desktop\R7 GAMES 4\fullproject`). R7 dosyalarına DOKUNULMAZ; her şey bu klasöre kopyalanıp burada değiştirilir.

## Kararlar (2026-12-25)
- **Bağımsız uygulama:** yalnız yayın motoru. Kendi girişi, kendi turnuva/takım kaydı, panel + OBS ekranları + yapay zekâ gözlemci. R7 sitesi, mobil uygulama, ödeme/paket, üyelik, hub, destek, Discord botu, çeviri YOK.
- **Tek şirket:** veritabanında tek organizasyon ("4WOS"); bütün turnuvalar ona bağlı. Paket kapısı yok, bütün özellikler açık.
- **Marka:** 4WOS adı/logosu/renkleri gelecek. R7 adı, logosu ve kırmızı tema kaldırılır; renkler tek yerden (`--brand*` CSS değişkenleri) verilir.
- **PCOB (PUBG Mobile resmî veri):** belge henüz yok. Yalnız bağlantı noktası hazırlanır (adaptör arayüzü + ayar alanları). Belge gelmeden uç adresi / alan adı UYDURULMAZ.
- **Klasör:** `Desktop\4WOS`.

## Fazlar
1. **Sunucu (backend):** yayın motoru dosyaları kopyalandı; R7'ye bağlı uçlar sade karşılıklarla değiştirilir (giriş, yetki, organizasyon, bildirim, paket). Ayrı Prisma şeması (yalnız gerekli tablolar), ayrı `server.js`, ilk yönetici hesabı betiği, turnuva/takım/kullanıcı yönetim uçları. Yayın motoru testleri taşınıp çalıştırılır.
2. **Panel ve ekranlar (frontend):** yalnız yayın sayfaları (panel, OBS ekranları, gözlemci, kumanda, herkese açık sonuç, gömme). Yeni giriş sayfası, yeni panel çerçevesi (R7 admin menüsü yerine), turnuva/takım/kullanıcı ekranları.
3. **Marka:** 4WOS logosu, renkleri, yazı tipi; ekranlardaki R7 yazıları.
4. **PCOB:** resmî belge gelince adaptör yazılır (`backend/lib/pubgAdapters/officialPcobAdapter.js`), uçtan uca denenir.
5. **Kurulum:** başlatma betikleri, canlı sunucuya kurulum notları, dayanıklılık provası.

## Durum (2026-12-26)
- **Faz 1 bitti:** sunucu :5100. Taşınan 40 yayın motoru test paketi + 4WOS giriş/yönetim testleri geçiyor.
- **Faz 2 bitti (ilk sürüm):** panel :3100. Giriş (`/giris`), genel bakış, turnuvalar, takımlar, ekip hesapları, işlem kayıtları, hesabım, yayın masası (`/panel/yayin/:id`), gözlemci (`/panel/gozlemci/:id`), OBS ekranları (`/broadcast/...`), canlı sonuç, gömme, kumanda. R7 aktivasyon kilidi, paket bağlantıları, masaüstü uygulaması indirme kartı çıkarıldı.
- **Marka (2026-12-26, yeni kimlik):** yıldız + "4" logosu. `frontend/public/brand/logo*.png` 3D hâli, `logo-flat*.png` düz hâli (beyaz zemin saydam yapıldı). Eski akrep logosu ve çatlak desenleri `public/brand/eski-akrep/` içinde, kullanılmıyor. Renkler logo paletinden: ana altın `#D4A22E` (koyu `#8A6414`, açık `#F2CD55`), ikinci renk lacivert `#1745B8` (koyu `#00287A`), zemin siyah. Panelde düğmeler altın zemin + koyu yazı (`--brand-ink`); yayın ekranlarında beyaz yazılı şeritler lacivert (`--wos-brand`), başlık vurguları altın (`--wos-gold`). Zemin deseni `pattern-stage.svg` / `pattern-panel.svg` (logodaki parçalı halka + yıldız uçları). Ayar: `frontend/.env.local` (NEXT_PUBLIC_BRAND_*, NEXT_PUBLIC_BRAND_ACCENT*; renkler tırnak içinde: `#` tırnaksız yorum sayılır) ve `backend/.env` (BRAND_COLOR_HEX=D4A22E).
- **Sırada:** yerel HTTPS köprüsü (gözlemci ekran yakalama başka bilgisayardan açılacaksa), OBS köprü programı, kurulum notları; PCOB belgesi.

## Kopyalanmayanlar (bilerek)
broadcastBilling (paket satışı/ödeme), broadcastActivationEngine, broadcastMarketplace, takipçilere canlı bildirim (R7 TournamentFollow), odaya slot paylaşımı (R7 odaları), Discord botu, RIVA, çeviri motoru, mobil özellik anahtarları.
