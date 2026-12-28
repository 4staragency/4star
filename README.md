# 4STAR

4STAR'ın herkese açık sitesi (`site/`, port 3200), site paneli (`site-panel/`, port 3300) ve bunların sunucusu (`backend/`, port 5100).

## Yayın motoru

4STAR'da yayın motoru yoktur. 4STAR ile R7 GAMES iki ayrı şirkettir ve sistemleri birbirinden tamamen bağımsızdır. Aralarındaki tek bağlantı, R7'nin 4STAR'a verdiği **R7 Broadcast Engine Partner API** anahtarıdır:

- 4STAR bu API ile yalnız kendi yayın turnuvalarını, maçlarını ve sonuçlarını kullanır. Veri kaynağı yalnız PCOB'dur.
- Yapay zekâ gözlemcisi R7'ye aittir ve 4STAR'a açık değildir.
- API istemcisi `backend/lib/r7Client.js` dosyasındadır. Anahtar yalnız sunucudadır, tarayıcıya hiç gitmez.
- `backend/.env` dosyasına şunları girin:
  - `R7_API_URL`: R7'nin API adresi
  - `R7_API_KEY`: R7'nin verdiği `r7p_...` anahtarı
- Bu iki değer yoksa site açılır ama turnuva sayfalarında sıralama, maç ve canlı tablo görünmez. Panel "R7 yayın motoru bağlı değil" diye uyarır.
- Turnuvanın bilgileri (ad, tarih, ödül, açıklama, afiş) 4STAR'da tutulur. Panelde Turnuvalar bölümünden turnuva R7'deki yayın turnuvasına bağlanır.
- Takım başvurusu onaylandıktan sonra panelden R7'deki bir maça misafir takım olarak aktarılabilir.

## Çalıştırma (bu bilgisayar)
`BASLAT.bat` dosyasını çift tıklayın. Şu adresler açılır:
- Sunucu: `http://localhost:5100`
- Site: `http://localhost:3200`
- Site paneli: `http://localhost:3300/giris`

Yerel siteyi başka bir ağdan geçici olarak göstermek için `UZAK_AC.bat` kullanılır. Bu betik 4STAR'ın kendi `tools\cloudflared\cloudflared.exe` dosyasıyla çalışır.

## İlk kurulum (yeni bilgisayar)
```
cd backend
npm install
copy .env.example .env      (JWT_SECRET ve FIELD_ENCRYPTION_KEY için uzun rastgele değer girin)
npx prisma db push
node scripts/setup.js --username <kullanıcı> --email <e-posta> --password <en az 10 karakter> --company 4STAR
cd ../site && npm install
cd ../site-panel && npm install
```

## Canlı sunucu
Adresler:
- Site: https://4staresports.com
- Panel: https://panel.4staresports.com

Sunucu güncellemesi `/usr/local/sbin/4star-guncelle` ile yapılır. Bu betik git pull, bağımlılıklar, veritabanı şeması ve derleme adımlarını çalıştırır, sonra PM2 programlarını yeniden yükler.

## Testler
```
cd backend && npx jest --runInBand
```
`tests/r7Bridge.test.js` R7'yi sahte (mock) bir sunucuyla taklit eder. Gerçek R7'ye bağlanmaz.

## Site
- **Sayfalar:** ana sayfa, takımlar, oyuncular, turnuvalar, canlı turnuva, maç takvimi (.ics), sponsorlar, haberler, galeri, takım kaydı, sponsor başvurusu, turnuva düzenletme başvurusu, hakkımızda, iletişim, KVKK, gizlilik, çerez.
- **Gizlilik:** kaptanın telefonu ve e-postası ile PUBG ID sitede gösterilmez, yalnız panelde görünür.
- **Yasal metinler:** taslaktır. Panelde şirket unvanı girilmeden "taslak" uyarısı görünür.
- **Yayına alırken:**
  - Sitede `NEXT_PUBLIC_SITE_URL` derlemeden önce girilir.
  - Sunucuda `SITE_URL` aynı adres olur.
  - E-posta için `SMTP_*` ve `MAIL_FROM` girilir.
