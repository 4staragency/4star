// Yapay zekâ gözlemci — okunacak ekran bölgeleri (2026-12-15).
// Koordinatlar OYUN ALANINA göre 0-1 arası [x0, y0, x1, y1]. Varsayılanlar
// kullanıcının gönderdiği 4:3 tablet gözlemci ekranlarından ölçüldü
// (PUBG Mobile Türkçe arayüz). Gözlemci ekranından ayarlanabilir; ayar
// tarayıcıda saklanır (localStorage wos-vision-regions).
//
// mode: 'white' = beyaz yazı (koyu/renkli zemin üstünde), 'dark' = koyu yazı
// (kırmızı takım etiketi gibi açık zemin üstünde). psm: Tesseract sayfa düzeni
// (6 = çok satırlı blok, 7 = tek satır). h: okumadan önce ölçeklenecek yükseklik.
export const REGION_DEFS = {
  killfeed: { label: 'Vuruş yazıları', hint: 'Sol üstte "VURAN [silah] VURULAN" satırlarının çıktığı alan.', box: [0, 0.17, 0.25, 0.40], psm: 6, mode: 'white', h: 0, color: '#FF3B3B' },
  remaining: { label: 'Kalan oyuncu sayısı', hint: 'Sol üst "Kalan" kutusundaki sayı.', box: [0.040, 0.004, 0.068, 0.030], psm: 7, wl: '0123456789', mode: 'white', h: 60, color: '#00C776' },
  teams: { label: 'Kalan takım sayısı', hint: 'Sol üst "Takım" kutusundaki sayı.', box: [0.109, 0.004, 0.137, 0.030], psm: 7, wl: '0123456789', mode: 'white', h: 60, color: '#00C776' },
  slot: { label: 'İzlenen: takım numarası', hint: 'Alt ortadaki kartta büyük takım numarası.', box: [0.336, 0.852, 0.366, 0.894], psm: 7, wl: '0123456789', mode: 'white', h: 70, color: '#38BDF8' },
  teamLabel: { label: 'İzlenen: "Team" etiketi', hint: 'Alt karttaki renkli "Team2" etiketi.', box: [0.369, 0.848, 0.41, 0.868], psm: 7, mode: 'darkrel', h: 50, color: '#38BDF8' },
  name: { label: 'İzlenen: oyuncu adı', hint: 'Alt kartta takım etiketinin altındaki oyuncu adı.', box: [0.371, 0.871, 0.57, 0.895], psm: 7, mode: 'white', h: 50, color: '#38BDF8' },
  banner: { label: '"Maç sona erdi" yazısı', hint: 'Ekranın ortasındaki büyük maç sonu yazısı.', box: [0.36, 0.40, 0.64, 0.48], psm: 7, mode: 'white', h: 0, color: '#F6C400' },
  // 2026-12-15 (a3/a1, kullanıcı seçimi) — İSTEĞE BAĞLI alanlar. Gözlemci arayüzünde
  // bunların yeri ölçülmedi (elimizdeki ekranlarda yoktu) → varsayılan kutu yalnız
  // başlangıç; kullanıcı kendi ekranında çizip "oku" kutusunu açar. Açılmadıkça okunmaz.
  zone: { label: 'Bölge sayacı (isteğe bağlı)', hint: 'Bölgenin daralmasına kalan süre (ör. 1:25). Yeri ekrana göre değişir — kendiniz çizin.', box: [0.46, 0.05, 0.54, 0.09], psm: 7, wl: '0123456789:', mode: 'white', h: 60, color: '#A3E635', optional: true },
  results: { label: 'Maç sonu sonuç tablosu (isteğe bağlı)', hint: 'Maç bitince çıkan sıralama tablosu (sıra · takım · kill). Yalnız "Sonuç tablosunu oku" düğmesiyle okunur.', box: [0.2, 0.18, 0.8, 0.88], psm: 6, mode: 'white', h: 0, color: '#F472B6', optional: true, onDemand: true },
}

export const REGION_KEYS = Object.keys(REGION_DEFS)

// 2026-12-19 — üç ekran (kullanıcı: "birinci ekrandan harita, ikinciden maç ve oyuncular, üçüncüden
// vuruşlar"). Her iş TEK ekrana bağlıdır; ekran numarası 0-2.
export const SCREEN_COUNT = 3
export const JOBS = {
  map: { label: 'Harita', desc: 'Tam harita ekranının sağındaki canlı harita' },
  video: { label: 'Maç görüntüsü', desc: 'Tam harita ekranının solundaki canlı maç' },
  player: { label: 'İzlenen oyuncu', desc: 'Alt karttaki takım ve oyuncu adı' },
  kills: { label: 'Vuruşlar', desc: 'Kim kimi vurdu; puana işlenir' },
  counters: { label: 'Sayılar ve maç sonu', desc: 'Kalan oyuncu/takım, süre, maç sonu yazısı' },
}
export const JOB_KEYS = Object.keys(JOBS)
export const REGION_JOB = { killfeed: 'kills', remaining: 'counters', teams: 'counters', zone: 'counters', banner: 'counters', results: 'counters', slot: 'player', teamLabel: 'player', name: 'player' }
export const ONE_SCREEN = { map: 0, video: 0, player: 0, kills: 0, counters: 0 }
export const THREE_SCREENS = { map: 0, video: 1, player: 1, counters: 1, kills: 2 }
// İlk ekran eski kayıt adını kullanır: önceden yapılmış bölge ayarları kaybolmaz.
export const screenKey = (name, i) => (i ? `${name}-${i + 1}` : name)
export function cleanJobs(raw) {
  return Object.fromEntries(JOB_KEYS.map((k) => [k, Number.isInteger(raw?.[k]) && raw[k] >= 0 && raw[k] < SCREEN_COUNT ? raw[k] : 0]))
}

// İsteğe bağlı alanların açık/kapalı durumu (localStorage wos-vision-optional).
export function loadOptional() {
  try {
    const raw = JSON.parse(localStorage.getItem('wos-vision-optional') || 'null')
    return { zone: !!raw?.zone, results: !!raw?.results }
  } catch {
    return { zone: false, results: false }
  }
}
export function saveOptional(v) {
  try { localStorage.setItem('wos-vision-optional', JSON.stringify(v)) } catch { /* depolama kapalı */ }
}

// "1:25", "01:25", "85" → saniye (0-1800); okunamazsa null.
export function parseClock(text) {
  const t = String(text || '').replace(/[^0-9:]/g, '')
  let m = t.match(/^(\d{1,2}):(\d{2})$/)
  if (m) { const s = Number(m[1]) * 60 + Number(m[2]); return Number(m[2]) < 60 && s <= 1800 ? s : null }
  m = t.match(/^(\d{1,2})(\d{2})$/) // iki nokta okunmadıysa "125" → 1:25
  if (m && t.length >= 3) { const s = Number(m[1]) * 60 + Number(m[2]); return Number(m[2]) < 60 && s <= 1800 ? s : null }
  return null
}

// Sonuç tablosu metni → satırlar. Satır başı sıra (1-64, "#1" de olur); sondaki sayı kill
// (satırda en az iki sayı varsa). Aradaki metin takım adı/etiketi.
export function parseResultsText(text) {
  const rows = []
  const seen = new Set()
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim()
    const m = line.match(/^#?\s*(\d{1,2})[.)\s]+(.+)$/)
    if (!m) continue
    const placement = Number(m[1])
    if (placement < 1 || placement > 64 || seen.has(placement)) continue
    // sondaki sayı sütunları: tek sayı = kill; iki sayı = kill + puan (puan yok sayılır)
    const toks = m[2].replace(/\b(kills?|elims?|eleme|öldürme|pts|puan)\b/gi, ' ').trim().split(' ').filter(Boolean)
    const nums = []
    while (toks.length > 1 && /^\d{1,4}$/.test(toks[toks.length - 1]) && nums.length < 2) nums.unshift(Number(toks.pop()))
    const kills = nums.length ? (nums[0] <= 99 ? nums[0] : undefined) : undefined
    const rest = toks.join(' ')
    if (rest.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü0-9]/g, '').length < 2) continue
    seen.add(placement)
    rows.push({ placement, teamName: rest.slice(0, 40), kills })
  }
  return rows
}

export function defaultBoxes() {
  return Object.fromEntries(REGION_KEYS.map((k) => [k, [...REGION_DEFS[k].box]]))
}

export function loadBoxes(screen = 0) {
  try {
    const raw = JSON.parse(localStorage.getItem(screenKey('wos-vision-regions', screen)) || 'null')
    const def = defaultBoxes()
    if (!raw || typeof raw !== 'object') return def
    for (const k of REGION_KEYS) {
      const b = raw[k]
      if (Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === 'number' && v >= 0 && v <= 1) && b[2] > b[0] && b[3] > b[1]) def[k] = b
    }
    return def
  } catch {
    return defaultBoxes()
  }
}

export function saveBoxes(boxes, screen = 0) {
  try { localStorage.setItem(screenKey('wos-vision-regions', screen), JSON.stringify(boxes)) } catch { /* depolama kapalı */ }
}
