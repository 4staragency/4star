// 2026-12-14 (kullanıcı: "neyin ne olduğu belli değil") — sahne anahtarlarının
// Türkçe adı + tek cümlelik açıklaması. Panelde ham anahtar (match-ranking vb.)
// gösterilmez; anahtarlar overlay rotalarıyla aynı kalır.
export const SCENES = {
  master: { label: 'Otomatik (yayındaki sahne)', desc: 'OBS için önerilen tek link: panelden hangi sahneyi yayına alırsanız onu gösterir, geçiş animasyonu bunda oynar.' },
  starting: { label: 'Yayın başlıyor', desc: 'Maç öncesi bekleme ekranı ve geri sayım.', phase: 'before' },
  ara: { label: 'Maç arası', desc: 'Maçlar arasındaki planlı ara: sıradaki maç (harita, saat, fotoğraf), geri sayım, genel sıralamanın ilk 8’i ve sponsor. Sayacı Yayın masası → Ekrandaki bilgiler’den başlatın.', phase: 'before' },
  'team-spotlight': { label: 'Takım tanıtımı', desc: 'Seçili takımı animasyonla tanıtır: logo, ad ve oyuncular, tam ekran. Takımı “Öne çıkan takım” bölümünden seçin.', phase: 'before' },
  live: { label: 'Canlı maç', desc: 'Oyun görüntüsünün üstü: puan tablosu, kill akışı, kamera, sponsor, son çember, harita ve tekrar. Neyin görüneceğini aşağıdan açıp kapatın.', phase: 'during' },
  // 2026-12-19 — aşağıdaki 5 sahne artık "Canlı maç" ekranının aç/kapa katmanları (LiveLayersCard);
  // phase yok → sahne düğmesi çıkmaz, yalnız tek başına OBS linki olarak seçilebilir.
  // 2026-12-19 — eski adı "Maç sonu" idi; "Maç sonucu" ile karışıyordu (o, maç bittikten sonraki tablo)
  // 2026-12-21 (A4) — `layer: true`: Canlı maç ekranının içinde zaten var; OBS link
  // listesinde ayrı düğme olarak çıkmaz (yalnız "Eski tek başına linkler" altında). Eski linkler çalışır.
  endgame: { label: 'Son çember', desc: 'Maçın son dakikaları, oyunun üstünde: hayatta kalan takımlar ve tek takım kalınca kazanan.', layer: true },
  leaderboard: { label: 'Puan tablosu', desc: 'Bu maçın canlı sıralaması, tam ekran.', layer: true },
  'full-map': { label: 'Tam harita', desc: 'Oyundaki haritanın canlı görüntüsü (gözlemci ekranından aktarılır).', layer: true },
  replay: { label: 'Tekrar (replay)', desc: 'Replay işaretini gösteren ekran.', layer: true },
  'sponsor-lower-third': { label: 'Sponsor bandı', desc: 'Alt bantta sponsor logosu.', layer: true },
  'match-ranking': { label: 'Maç sonucu', desc: 'Maç bittikten sonra: bu maçın tam ekran sonuç tablosu.', phase: 'after' },
  'overall-ranking': { label: 'Genel sıralama', desc: 'Turnuvanın toplam puan tablosu (tüm maçlar).', phase: 'after' },
  wwcd: { label: 'Kazanan (WWCD)', desc: 'Maçı kazanan takımın kutlama ekranı.', phase: 'after' },
  'top-eliminator': { label: 'Maçın en iyi oyuncuları', desc: 'En çok eleme yapan 5 oyuncu ve maçın en çok hasar vereni, tam ekran.', phase: 'after' },
  highlight: { label: 'Öne çıkanlar', desc: 'Maçın öne çıkan anları: klip penceresi, anı yapan oyuncu ve yayına aldığınız anların listesi. Anları “Tekrar” bölümünden yayına alın. Klibi OBS’te bu ekranın altına koyun (konum 480, 112 · boyut 1400 × 788).', phase: 'after' },
  sampiyon: { label: 'Turnuva şampiyonu', desc: 'Final ekranı: genel sıralamanın 1.’si (smash point şampiyonu varsa o), toplam puan, galibiyet, eleme, maç maç yolculuk, takımın MVP’si ve ödül. Yalnız son maç kesinleşince yayına alın.', phase: 'after' },
  kapanis: { label: 'Yayın kapanışı', desc: 'Yayının son ekranı: teşekkür, genel sıralamanın ilk 5’i, sıradaki maçlar, sosyal hesaplar ve sponsorlara teşekkür.', phase: 'after' },
  // 2026-12-22 yeni ekranlar
  'gun-ozeti': { label: 'Günün özeti', desc: 'Günün maçlarından toplanan puan sıralaması, maç maç kazananlar ve günün en çok kill alan takımı.', phase: 'after' },
  karsilastir: { label: 'Takım karşılaştırma', desc: 'İki takım yan yana: puan, kill, galibiyet, ortalama ve en iyi sıra, maç maç puan. Seçili takım ile sıralamada komşusu; linke ?a=&b= takım kimliği yazılabilir.', phase: 'after' },
  asamalar: { label: 'Aşamalar ve gruplar', desc: 'Aşamanın grup tabloları; linke ?gecer=8 eklenirse üst tura geçiş çizgisi çizilir.', phase: 'after' },
  lig: { label: 'Lig sıralaması', desc: 'Bu turnuvanın bağlı olduğu ligdeki tüm turnuvaların toplam sıralaması (Sonuçlar → Lig / sezon).', phase: 'after' },
  'eleme-grafigi': { label: 'Eleme grafiği', desc: 'Maç boyunca ayakta kalan takım sayısı ve takımların eleme anları (maç başladıktan sonra).', phase: 'after' },
  mvp: { label: 'Turnuva MVP', desc: 'Kesinleşmiş maçlardan en iyi 5 oyuncu (formül ekranda yazar).', phase: 'after' },
  yorumcu: { label: 'Yorumcu ekranı (yayına konmaz)', desc: 'Yorumcuların tablet/telefonda açtığı okuma ekranı: canlı sıralama, ayakta kalanlar, vuruş akışı, en iyiler, MVP ve otomatik konuşma notları. OBS’e eklemeyin.' },
  // 2026-12-21 (A7) — isteğe bağlı: link listesinde en altta "İsteğe bağlı" başlığı altında.
  dikey: { label: 'Dikey yayın (9:16)', desc: 'TikTok/Shorts/Reels için 1080×1920 katman: üstte başlık, ortası oyun için boş, altta sıralama. OBS tuvalini 1080×1920 yapın.', optional: true },
  'ai-killfeed': { label: 'Yapay zekâ: logolu vuruş yazısı', desc: 'OBS katmanı: oyunun sol üstteki vuruş yazısının üstüne konur, iki tarafın takım logosunu gösterir.' },
  'ai-izlenen': { label: 'Yapay zekâ: izlenen takım kartı', desc: 'OBS katmanı: alttaki oyuncu kartındaki Team etiketinin üstüne konur, izlenen takımın logosu ve adı.' },
  incident: { label: 'Teknik ara', desc: 'Acil durum ekranı: sebep, kalan ve geçen süre, maçın son durumu. “Teknik ara” kartından açılır.' },
}

// OBS link listeleri için: ana linkler, isteğe bağlılar, Canlı maç içindeki katmanların eski linkleri.
export const LINK_GROUPS = {
  main: Object.entries(SCENES).filter(([, s]) => !s.layer && !s.optional),
  optional: Object.entries(SCENES).filter(([, s]) => s.optional),
  legacy: Object.entries(SCENES).filter(([, s]) => s.layer),
}

export const PHASES = [
  { key: 'before', label: 'Maç öncesi' },
  { key: 'during', label: 'Maç sırasında' },
  { key: 'after', label: 'Maç sonrası' },
]

// 2026-12-19 kaldırıldı; eski maçlarda seçili kalmış olabilir
const REMOVED = ['team-panel', 'minimap', 'player-hud']
export const sceneLabel = (key) => (key ? SCENES[key]?.label || (REMOVED.includes(key) ? 'Kaldırılmış sahne' : key) : '—')

export const STATUS_LABELS = {
  PENDING: 'Başlamadı', LIVE: 'Canlı', PAUSED: 'Duraklatıldı', ENDED: 'Bitti',
  REVIEW: 'İncelemede', FINALIZING: 'Kesinleştiriliyor', FINALIZED: 'Kesinleşti',
  FAILED: 'Kesinleştirme başarısız', ROLLED_BACK: 'Geri alındı', CANCELLED: 'İptal',
}

export const STATUS_COLORS = {
  LIVE: '#00C776', PAUSED: '#F6C400', REVIEW: '#38BDF8', FINALIZED: '#9999BB', FAILED: '#FF3B6B',
}
