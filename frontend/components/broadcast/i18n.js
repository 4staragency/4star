// OBS ekranlarının sabit yazıları — Türkçe / İngilizce (2026-12-15, kullanıcı seçimi f5).
// Dil: linkteki ?lang=tr|en, yoksa panelde seçilen yayın dili (theme.overlayLang).
// Bir OBS sayfası tek dilde çizildiği için dil sayfa başında bir kez ayarlanır
// (setOverlayLang) ve sahneler tx('ANAHTAR') ile okur. Sözlükte olmayan yazı aynen döner.
// Takım/oyuncu/turnuva adları ÇEVRİLMEZ (yalnız buradaki sabit etiketler).

const DICT = {
  // 2026-12-21 şampiyon / maç arası / kapanış / yorumcu bandı
  'TOPLAM ELEME': { tr: 'ELEME', en: 'ELIMS' },
  'GALİBİYET': { tr: 'GALİBİYET', en: 'WINS' },
  'ÖDÜL': { tr: 'ÖDÜL', en: 'PRIZE' },
  'ŞAMPİYONLUK YOLU': { tr: 'ŞAMPİYONLUK YOLU', en: 'ROAD TO THE TITLE' },
  'TAKIMIN MVP': { tr: 'TAKIMIN MVP', en: 'TEAM MVP' },
  'Harita belirlenmedi': { tr: 'Harita belirlenmedi', en: 'Map to be announced' },
  'Birazdan': { tr: 'Birazdan', en: 'Coming up' },
  'BAŞLAMASINA': { tr: 'BAŞLAMASINA', en: 'STARTS IN' },
  'YAYIN BİRAZDAN DEVAM EDECEK': { tr: 'YAYIN BİRAZDAN DEVAM EDECEK', en: 'WE WILL BE RIGHT BACK' },
  'SPONSORUMUZ': { tr: 'SPONSORUMUZ', en: 'OUR SPONSOR' },
  'İLK 5': { tr: 'İLK 5', en: 'TOP 5' },
  'SIRADAKİ YAYIN': { tr: 'SIRADAKİ YAYIN', en: 'NEXT BROADCAST' },
  'Program yakında açıklanacak': { tr: 'Program yakında açıklanacak', en: 'Schedule coming soon' },
  'DESTEKLERİ İÇİN TEŞEKKÜRLER': { tr: 'DESTEKLERİ İÇİN TEŞEKKÜRLER', en: 'THANKS TO OUR SPONSORS' },
  'YORUMCU': { tr: 'YORUMCU', en: 'CASTER' },
  'Kısa bir aradayız, sıradaki maç birazdan başlıyor': { tr: 'Kısa bir aradayız, sıradaki maç birazdan başlıyor', en: 'Short break, the next match starts soon' },
  'Bir sonraki yayında görüşmek üzere': { tr: 'Bir sonraki yayında görüşmek üzere', en: 'See you at the next broadcast' },
  'H:TURNUVA': { tr: 'TURNUVA', en: 'TOURNAMENT' },
  'H:ŞAMPİYONU': { tr: 'ŞAMPİYONU', en: 'CHAMPION' },
  'H:ARASI': { tr: 'ARASI', en: 'BREAK' },
  'H:İZLEDİĞİNİZ İÇİN': { tr: 'İZLEDİĞİNİZ İÇİN', en: 'THANK YOU' },
  'H:TEŞEKKÜRLER': { tr: 'TEŞEKKÜRLER', en: 'FOR WATCHING' },
  // genel tablo başlıkları
  TAKIM: { tr: 'TAKIM', en: 'TEAM' },
  SIRA: { tr: 'SIRA', en: 'RANK' },
  PUAN: { tr: 'PUAN', en: 'PTS' },
  AYAKTA: { tr: 'AYAKTA', en: 'ALIVE' },
  ELEME: { tr: 'ELM', en: 'ELIMS' },
  'ELEME UZUN': { tr: 'ELEME', en: 'ELIMS' },
  // 2026-12-16 — puan tablosu yenileme
  'CANLI SIRALAMA': { tr: 'CANLI SIRALAMA', en: 'LIVE STANDINGS' },
  'TAKIM AYAKTA': { tr: 'TAKIM AYAKTA', en: 'TEAMS ALIVE' },
  'OYUNCU AYAKTA': { tr: 'OYUNCU AYAKTA', en: 'PLAYERS ALIVE' },
  'SIRA P.': { tr: 'SIRA P.', en: 'PLACE' },
  'ÜLKE': { tr: 'ÜLKE', en: 'NAT' },
  'SPONSORU': { tr: 'SPONSORU', en: 'PRESENTED BY' },
  'H:CANLI': { tr: 'CANLI', en: 'LIVE' },
  'H:SIRALAMA': { tr: 'SIRALAMA', en: 'STANDINGS' },
  SKOR: { tr: 'SKOR', en: 'KILLS' },
  'TOPLAM PUAN': { tr: 'TOPLAM PUAN', en: 'TOTAL POINTS' },
  'SIRALAMA PUANI': { tr: 'SIRALAMA PUANI', en: 'PLACEMENT POINTS' },
  'SIRALAMA P.': { tr: 'SIRALAMA P.', en: 'PLACE PTS' },
  SIRALAMA: { tr: 'SIRALAMA', en: 'RANKING' },
  SIRALAMASI: { tr: 'SIRALAMASI', en: 'STANDINGS' },
  'MAÇ SIRALAMASI': { tr: 'MAÇ SIRALAMASI', en: 'MATCH STANDINGS' },
  'GENEL SIRALAMA': { tr: 'GENEL SIRALAMA', en: 'OVERALL STANDINGS' },
  GEÇİCİ: { tr: 'GEÇİCİ', en: 'PROVISIONAL' },
  HASAR: { tr: 'HASAR', en: 'DAMAGE' },
  DÜŞÜRME: { tr: 'DÜŞÜRME', en: 'KNOCKS' },
  'ALINAN HASAR': { tr: 'ALINAN HASAR', en: 'DAMAGE TAKEN' },
  ASİST: { tr: 'ASİST', en: 'ASSISTS' },
  // sahne başlıkları
  'YAYIN BAŞLIYOR': { tr: 'YAYIN BAŞLIYOR', en: 'STARTING SOON' },
  // 2026-12-20 — teknik ara yenileme
  'SUNUCU SORUNU': { tr: 'SUNUCU SORUNU', en: 'SERVER ISSUE' },
  'OYUN DURDU': { tr: 'OYUN DURDU', en: 'GAME STOPPED' },
  'BAĞLANTI SORUNU': { tr: 'BAĞLANTI SORUNU', en: 'CONNECTION ISSUE' },
  'OYUNCU BEKLENİYOR': { tr: 'OYUNCU BEKLENİYOR', en: 'WAITING FOR PLAYER' },
  'HAKEM İNCELEMESİ': { tr: 'HAKEM İNCELEMESİ', en: 'REFEREE REVIEW' },
  'YAYIN SORUNU': { tr: 'YAYIN SORUNU', en: 'BROADCAST ISSUE' },
  'KISA ARA': { tr: 'KISA ARA', en: 'SHORT BREAK' },
  'YAYIN DURAKLATILDI': { tr: 'YAYIN DURAKLATILDI', en: 'BROADCAST PAUSED' },
  'TAHMİNİ KALAN SÜRE': { tr: 'TAHMİNİ KALAN SÜRE', en: 'ESTIMATED TIME LEFT' },
  'GEÇEN SÜRE': { tr: 'GEÇEN SÜRE', en: 'TIME ELAPSED' },
  'ÇOK AZ KALDI': { tr: 'ÇOK AZ KALDI', en: 'ALMOST READY' },
  'MAÇ SONUCU': { tr: 'MAÇ SONUCU', en: 'MATCH RESULT' }, 'MAÇTA SON DURUM': { tr: 'MAÇTA SON DURUM', en: 'MATCH SO FAR' },
  'TEKNİK ARA': { tr: 'TEKNİK ARA', en: 'TECHNICAL BREAK' },
  'Yayın birazdan devam edecek': { tr: 'Yayın birazdan devam edecek', en: 'We will be right back' },
  'EN ÇOK HASAR': { tr: 'EN ÇOK HASAR VEREN 5', en: 'TOP 5 DAMAGE DEALERS' },
  'EN ÇOK ELEYEN': { tr: 'EN ÇOK ELEYEN', en: 'TOP ELIMINATOR' },
  'ÖNE ÇIKANLAR': { tr: 'ÖNE ÇIKANLAR', en: 'HIGHLIGHTS' },
  TEKRAR: { tr: 'TEKRAR', en: 'REPLAY' },
  'CANLI İSTATİSTİK': { tr: 'CANLI İSTATİSTİK', en: 'LIVE STATS WITH' },
  Destekleyenler: { tr: 'Destekleyenler', en: 'Supported by' },
  'TAKIM ELENDİ': { tr: 'TAKIM ELENDİ', en: 'TEAM ELIMINATED' },
  'KILL SERİSİ': { tr: 'KILL SERİSİ', en: 'KILL STREAK' },
  'ELEYEN': { tr: 'ELEYEN', en: 'ELIMINATED BY' },
  'ELENDİ': { tr: 'ELENDİ', en: 'ELIMINATED' },
  // "X TARAFINDAN" ↔ "BY X" (sözcük sırası dile göre)
  'ELEYEN_ÖN': { tr: '', en: 'BY ' },
  'ELEYEN_SON': { tr: ' TARAFINDAN', en: '' },
  'SMASH POINT': { tr: 'MAÇ PUANI EŞİĞİ', en: 'SMASH POINT' },
  'GERİ ÇAĞIRMA': { tr: 'GERİ ÇAĞIRMA', en: 'RECALL' },
  'GERİ ÇAĞIRMA SÜRESİ': { tr: 'GERİ ÇAĞIRMA SÜRESİ', en: 'RECALL TIME' },
  'KAZANMA OLASILIĞI': { tr: 'KAZANMA OLASILIĞI', en: 'WIN PROBABILITY' },
  'TAHMİNDİR': { tr: 'TAHMİNDİR', en: 'ESTIMATE' },
  'resmî istatistik değil': { tr: 'resmî istatistik değil', en: 'not an official statistic' },
  'TAHMİN': { tr: 'İZLEYİCİ TAHMİNİ', en: 'VIEWER PREDICTION' },
  'MAÇ PROGRAMI': { tr: 'MAÇ PROGRAMI', en: 'MATCH SCHEDULE' },
  'SIRADAKİ': { tr: 'SIRADAKİ', en: 'UP NEXT' },
  'ANKET': { tr: 'ANKET', en: 'POLL' }, // 2026-12-22
  'SONUÇ': { tr: 'SONUÇ', en: 'RESULT' }, // 2026-12-22
  'Sohbete yaz': { tr: 'Sohbete yaz', en: 'Type in chat' }, // 2026-12-22
  'SON DAKİKA': { tr: 'SON DAKİKA', en: 'BREAKING' }, // 2026-12-22
  'LİG': { tr: 'LİG', en: 'LEAGUE' }, // 2026-12-22 F1
  'TURNUVA': { tr: 'TURNUVA', en: 'EVENTS' }, // 2026-12-22 F1
  'SIRA PUANI': { tr: 'SIRA PUANI', en: 'PLACEMENT POINTS' }, // 2026-12-22 F1
  'PUAN TOPLAMI': { tr: 'PUAN TOPLAMI', en: 'TOTAL POINTS' }, // 2026-12-22 F1
  'Bu turnuva bir lige bağlı değil': { tr: 'Bu turnuva bir lige bağlı değil', en: 'This tournament is not part of a league' }, // 2026-12-22 F1
  'G:ELEME': { tr: 'ELEME', en: 'ELIMINATION' }, // 2026-12-22 (grafik başlığı; ELEME anahtarı tabloda ELM kısaltması)
  'Bu grupta henüz kesinleşmiş maç yok': { tr: 'Bu grupta henüz kesinleşmiş maç yok', en: 'No finalized matches in this group yet' }, // 2026-12-22
  'GÜNÜN': { tr: 'GÜNÜN', en: 'DAY' }, // 2026-12-22
  'ÖZETİ': { tr: 'ÖZETİ', en: 'SUMMARY' }, // 2026-12-22
  'KILL': { tr: 'KILL', en: 'KILLS' }, // 2026-12-22
  'MAÇ KAZANANLARI': { tr: 'MAÇ KAZANANLARI', en: 'MATCH WINNERS' }, // 2026-12-22
  'GÜNÜN EN ÇOK KILL ALAN TAKIMI': { tr: 'GÜNÜN EN ÇOK KILL ALAN TAKIMI', en: 'MOST KILLS OF THE DAY' }, // 2026-12-22
  'Bugün henüz kesinleşmiş maç yok': { tr: 'Bugün henüz kesinleşmiş maç yok', en: 'No finalized matches today yet' }, // 2026-12-22
  'KARŞILAŞTIRMA': { tr: 'KARŞILAŞTIRMA', en: 'HEAD TO HEAD' }, // 2026-12-22
  'ORT. SIRA': { tr: 'ORT. SIRA', en: 'AVG. PLACE' }, // 2026-12-22
  'EN İYİ SIRA': { tr: 'EN İYİ SIRA', en: 'BEST PLACE' }, // 2026-12-22
  'Karşılaştırmak için en az iki takımın kesinleşmiş maçı olmalı': { tr: 'Karşılaştırmak için en az iki takımın kesinleşmiş maçı olmalı', en: 'At least two teams need finalized matches to compare' }, // 2026-12-22
  'GRUPLAR': { tr: 'GRUPLAR', en: 'GROUPS' }, // 2026-12-22
  'Henüz maç yok': { tr: 'Henüz maç yok', en: 'No matches yet' }, // 2026-12-22
  'GRUP': { tr: 'GRUP', en: 'GROUP' }, // 2026-12-22
  'Kırmızı çizginin üstündekiler üst tura geçer': { tr: 'Kırmızı çizginin üstündekiler üst tura geçer', en: 'Teams above the red line advance' }, // 2026-12-22
  'İLK': { tr: 'İLK', en: 'TOP' }, // 2026-12-22
  'GRAFİĞİ': { tr: 'GRAFİĞİ', en: 'TIMELINE' }, // 2026-12-22
  'Maç henüz başlamadı': { tr: 'Maç henüz başlamadı', en: 'Match has not started yet' }, // 2026-12-22
  'AYAKTA TAKIM': { tr: 'AYAKTA TAKIM', en: 'TEAMS ALIVE' }, // 2026-12-22
  'YERDE': { tr: 'YERDE', en: 'KNOCKED' }, // 2026-12-22
  'HAYATTA': { tr: 'HAYATTA', en: 'ALIVE' }, // 2026-12-22
  'BİTTİ': { tr: 'BİTTİ', en: 'DONE' },
  'CANLI': { tr: 'CANLI', en: 'LIVE' },
  'AŞAMA': { tr: 'AŞAMA', en: 'PHASE' },
  'SÜRE': { tr: 'SÜRE', en: 'TIME' },
  'GÜN': { tr: 'GÜN', en: 'DAY' },
  'MAÇ': { tr: 'MAÇ', en: 'MATCH' },
  'SPONSOR': { tr: 'SPONSOR', en: 'SPONSOR' },
  // 2026-12-15 paket 2
  'ŞAMPİYON': { tr: 'ŞAMPİYON', en: 'CHAMPION' },
  'HEDEF': { tr: 'HEDEF', en: 'TARGET' },
  'EŞİKTE': { tr: 'EŞİKTE', en: 'ON SMASH' },
  'SONRAKİ GALİBİYET ŞAMPİYON YAPAR': { tr: 'SONRAKİ GALİBİYET ŞAMPİYON YAPAR', en: 'NEXT WIN TAKES THE TITLE' },
  'TAKIMLAR': { tr: 'TAKIMLAR', en: 'TEAMS' },
  'OYUNCU': { tr: 'OYUNCU', en: 'PLAYER' },
  'MVP': { tr: 'MVP', en: 'MVP' },
  'SPONSORLU': { tr: 'DESTEKLEYEN', en: 'SPONSORED BY' },
  'YAKINDA': { tr: 'BİRAZDAN', en: 'COMING SOON' },
  // 2026-12-16 yayın başlıyor yenilemesi
  'DAKİKA': { tr: 'DAKİKA', en: 'MINUTES' },
  'SANİYE': { tr: 'SANİYE', en: 'SECONDS' },
  'BUGÜNKÜ TAKIMLAR': { tr: 'BUGÜNKÜ TAKIMLAR', en: 'TODAY’S TEAMS' },
  'SIRADAKİ MAÇ': { tr: 'SIRADAKİ MAÇ', en: 'NEXT MATCH' },
  'BAŞLAMA': { tr: 'BAŞLAMA', en: 'STARTS AT' },
  'HARİTA': { tr: 'HARİTA', en: 'MAP' },
  'BUGÜNÜN MAÇLARI': { tr: 'BUGÜNÜN MAÇLARI', en: 'TODAY’S MATCHES' },
  'BELİRLENECEK': { tr: 'BELİRLENECEK', en: 'TBD' },
  'UÇUŞ ROTASI': { tr: 'UÇUŞ ROTASI', en: 'FLIGHT PATH' },
  // 2026-12-16 premium yayın başlıyor
  'SAAT': { tr: 'SAAT', en: 'HOURS' },
  'DUYURU': { tr: 'DUYURU', en: 'NEWS' },
  'ANA SPONSOR': { tr: 'ANA SPONSOR', en: 'PRESENTED BY' },
  'BİZİ TAKİP EDİN': { tr: 'BİZİ TAKİP EDİN', en: 'FOLLOW US' },
  'Canlı yayın birazdan başlıyor': { tr: 'Canlı yayın birazdan başlıyor', en: 'The live broadcast starts shortly' },
  'OLAY': { tr: 'OLAY', en: 'EVENT' },
  'oy': { tr: 'oy', en: 'votes' },
  CLUTCH: { tr: 'CLUTCH', en: 'CLUTCH' },
  MULTI_KILL: { tr: 'ÇOKLU ELEME', en: 'MULTI KILL' },
  WIPE: { tr: 'TAKIM BİTİRME', en: 'TEAM WIPE' },
  GRENADE: { tr: 'BOMBA', en: 'GRENADE' },
  KNOCK: { tr: 'DÜŞÜRME', en: 'KNOCK' },
  OTHER: { tr: 'ÖNE ÇIKAN AN', en: 'HIGHLIGHT' },
  HEADSHOT: { tr: 'KAFADAN VURUŞ', en: 'HEADSHOT' },
  LONGSHOT: { tr: 'UZAK MESAFE', en: 'LONG SHOT' },
  VEHICLE: { tr: 'ARAÇ HAREKETİ', en: 'VEHICLE PLAY' },
  'AĞIR ÇEKİM': { tr: 'AĞIR ÇEKİM', en: 'SLOW MOTION' },
  'ANLIK TEKRAR': { tr: 'ANLIK TEKRAR', en: 'INSTANT REPLAY' },
  'MAÇ ZAMANI': { tr: 'MAÇ ZAMANI', en: 'MATCH TIME' },
  'TEKRAR SUNUMU': { tr: 'TEKRAR SUNUMU', en: 'REPLAY PRESENTED BY' },
  ÖLDÜRME: { tr: 'ÖLDÜRME', en: 'KILLS' },
  // 2026-12-19 son çember ekranı
  'SON ÇEMBER': { tr: 'SON ÇEMBER', en: 'FINAL CIRCLE' },
  'TAKIM KALDI': { tr: 'TAKIM KALDI', en: 'TEAMS LEFT' },
  'OYUNCU KALDI': { tr: 'OYUNCU KALDI', en: 'PLAYERS LEFT' },
  'ALAN DARALIYOR': { tr: 'KALAN SÜRE', en: 'TIME LEFT' },
  'HAYATTA KALAN TAKIMLAR': { tr: 'HAYATTA KALAN TAKIMLAR', en: 'TEAMS STILL ALIVE' },
  'MAÇIN KAZANANI': { tr: 'MAÇIN KAZANANI', en: 'MATCH WINNER' },
  'KAZANMA TAHMİNİ': { tr: 'KAZANMA TAHMİNİ', en: 'WIN ESTIMATE' },
  // sahne büyük başlıkları (beyaz + kırmızı parça) — txHead ile okunur
  'H:TOPLAM PUAN': { tr: 'TOPLAM PUAN', en: 'OVERALL' },
  'H:SIRALAMASI': { tr: 'SIRALAMASI', en: 'STANDINGS' },
  'H:WWCD': { tr: 'WWCD', en: 'WWCD' },
  'H:İSTATİSTİĞİ': { tr: 'İSTATİSTİĞİ', en: 'STATS' },
  'H:MAÇIN EN İYİ': { tr: 'MAÇIN EN İYİ', en: 'TOP PLAYERS' },
  'H:OYUNCULARI': { tr: 'OYUNCULARI', en: 'OF THE MATCH' },
  'ELEYEN_NOT': { tr: 'ELEMEYE GÖRE SIRALI · EŞİTLİKTE HASARI ÇOK OLAN ÜSTTE', en: 'RANKED BY ELIMINATIONS · TIES BROKEN BY DAMAGE' },
  'HASAR BİRİNCİSİ': { tr: 'EN ÇOK HASAR', en: 'MOST DAMAGE' },
  'H:TAKIM': { tr: 'TAKIM', en: 'TEAM' },
  'H:TANITIMI': { tr: 'TANITIMI', en: 'SPOTLIGHT' },
  'Henüz eleme yok': { tr: 'Henüz eleme yok', en: 'No eliminations yet' },
  'H:MAÇ': { tr: 'MAÇ', en: 'MATCH' },
  // boş durumlar
  'Henüz kazanan belirlenmedi': { tr: 'Henüz kazanan belirlenmedi', en: 'No winner yet' },
  'Henüz kesinleşmiş maç yok': { tr: 'Henüz kesinleşmiş maç yok', en: 'No finalized match yet' },
  'Henüz finalize edilmiş maç yok.': { tr: 'Henüz kesinleşmiş maç yok.', en: 'No finalized match yet.' },
  'Highlight marker bekleniyor': { tr: 'Öne çıkan an bekleniyor', en: 'Waiting for a highlight' },
  'Replay marker bekleniyor': { tr: 'Tekrar işareti bekleniyor', en: 'Waiting for a replay marker' },
  'Takım seçilmedi': { tr: 'Takım seçilmedi', en: 'No team selected' },
  'Oyuncu seçilmedi': { tr: 'Oyuncu seçilmedi', en: 'No player selected' },
  Kills: { tr: 'Kill', en: 'Kills' },
  Damage: { tr: 'Hasar', en: 'Damage' },
  Assists: { tr: 'Asist', en: 'Assists' },
  Silah: { tr: 'Silah', en: 'Weapon' },
  Mermi: { tr: 'Mermi', en: 'Ammo' },
}

let LANG = 'tr'

export function normalizeLang(l) {
  return l === 'en' ? 'en' : 'tr'
}

// Sayfa (ya da önizleme) render'ının başında çağrılır.
export function setOverlayLang(l) {
  LANG = normalizeLang(l)
}

export function getOverlayLang() {
  return LANG
}

export function tx(key) {
  const e = DICT[key]
  return e ? e[LANG] : key
}

// Sahne başlığı parçaları: sözlükte yoksa aynen
export function txHead(s) {
  const e = DICT[`H:${s}`]
  return e ? e[LANG] : s
}

export const OVERLAY_DICT_KEYS = Object.keys(DICT)
