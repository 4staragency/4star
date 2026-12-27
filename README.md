# 4STAR Yayın Motoru

PUBG Mobile turnuvaları için yayın yönetimi: maç ve skor, OBS yayın ekranları, yapay zekâ gözlemci, sponsor, rapor.

## Çalıştırma (bu bilgisayar)
`BASLAT.bat` çift tıklayın. Sunucu `http://localhost:5100`, panel `http://localhost:3100/giris` adresinde açılır.

Elle:
```
cd backend && node server.js
cd frontend && npm run dev
```

## İlk kurulum (yeni bilgisayar)
```
cd backend
npm install
copy .env.example .env      (JWT_SECRET ve FIELD_ENCRYPTION_KEY için uzun rastgele değer girin)
npx prisma db push
node scripts/setup.js --username <kullanıcı> --email <e-posta> --password <en az 10 karakter> --company 4STAR

cd ../frontend
npm install
copy .env.example .env.local
```
`setup.js` ilk şirket sahibi hesabını açar. Diğer hesaplar panelde **Ekip hesapları** bölümünden açılır; herkese açık kayıt yoktur.

## Roller
| Rol | Yetki |
|---|---|
| Şirket sahibi | Her şey; yönetici hesabı açar |
| Yönetici | Turnuva ve ekip hesapları |
| Yayın operatörü / Skor sorumlusu | Bütün turnuvalarda yayın masası |
| Ekip üyesi (izinle) | Yalnız izin verilen turnuvada, verilen işler (Yayın masası → Yönetim → Operatör ekibi) |

## Marka
Ad, renk ve logo tek yerden gelir:
- `frontend/.env.local` → `NEXT_PUBLIC_BRAND_NAME`, `NEXT_PUBLIC_BRAND_COLOR`, `NEXT_PUBLIC_BRAND_COLOR_DARK`, `NEXT_PUBLIC_BRAND_COLOR_LIGHT`, `NEXT_PUBLIC_BRAND_LOGO` (logo dosyası `frontend/public/` altına)
- `backend/.env` → `COMPANY_NAME`, `BRAND_COLOR_HEX` (PDF rapor, Discord mesajı, OBS dosyası adı)

Değiştirdikten sonra panel yeniden başlatılır.

## PCOB (PUBG Mobile resmî veri)
Bağlantı noktası hazır (`backend/lib/pubgAdapters/officialPcobAdapter.js`), resmî belge gelene kadar "yapılandırılmadı" döner. Belge gelmeden adres/alan uydurulmaz.

## Testler
```
cd backend && npx jest --runInBand
```

## Herkese açık site (site/, port 3200)

- Sayfalar: ana sayfa, takımlar, oyuncular, turnuvalar, sponsorlar, takım kaydı, sponsor başvurusu, turnuva düzenletme başvurusu, hakkımızda, iletişim, KVKK, gizlilik, çerez.
- Veri 4STAR sunucusundan gelir (/api/site). Yönetim: panel, "Site ve başvurular" (/panel/site).
- Kaptan telefonu ve e-postası ile PUBG ID sitede gösterilmez, yalnız panelde görünür.
- Yasal metinler taslaktır. Panelde şirket unvanı girilmeden "taslak" uyarısı görünür.
- Başlatma: BASLAT.bat (veya site klasöründe `npm run dev`).

### Site ekleri (2026-12-27)
- Haberler, galeri, maç takvimi (.ics), canlı turnuva sayfası, Discord, bülten, şifremi unuttum, Google site haritası/robots, paylaşım kartları (/api/og), çerez onayı + Google Analytics (yalnız onayla).
- Yayına alırken: sitede NEXT_PUBLIC_SITE_URL=https://alanadiniz (derlemeden önce), sunucuda SITE_URL aynı adres; e-posta için backend .env içine SMTP_* ve MAIL_FROM.
- Panel: Site ve başvurular → Haberler / Galeri / Bülten / Site içerikleri.
