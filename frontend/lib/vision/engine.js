// Yapay zekâ gözlemci — okuma motoru (2026-12-15).
//
// Kaynak: tarayıcıda bir <video> (ekran/pencere yakalama ya da video dosyası) ya
// da <img>. Her döngüde yalnız tanımlı küçük bölgeler kesilir, siyah-beyaza
// çevrilir ve YEREL OCR'a (tesseract.js, dosyaları /public/vision altında —
// internete gitmez) verilir. Görüntü hiçbir sunucuya gönderilmez; sunucuya
// yalnız okunan sonuç (ad, sayı) gider.
//
// İki işçi paralel çalışır: biri vuruş yazıları (en önemli, en büyük bölge),
// diğeri sayaçlar + alt kart + maç sonu yazısı.
import { REGION_DEFS, parseClock, parseResultsText } from './regions'
import { buildCandidates, parseKillLine, matchName, isMatchFinishedText, slotFromLabel, parseIntSafe, normName } from './match'
import { iconZoneFromHits, iconClusters, classifyIcon, templatesFromAnswer, COUNTS_AS_KILL } from './killIcons'

const KNOCK_RE = /knock|yere\s*ser|bayılt|bayilt|devir/i
const OCR_OPTS = {
  workerPath: '/vision/worker.min.js',
  corePath: '/vision/core',
  langPath: '/vision/lang',
  gzip: false,
  logger: () => {},
  errorHandler: () => {},
}

async function makeWorker() {
  const T = await import('tesseract.js')
  return T.createWorker(['eng', 'tur'], 1, OCR_OPTS)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function sourceSize(el) {
  if (!el) return null
  if (el.tagName === 'VIDEO') return el.videoWidth ? { w: el.videoWidth, h: el.videoHeight } : null
  if (el.tagName === 'IMG') return el.naturalWidth ? { w: el.naturalWidth, h: el.naturalHeight } : null
  return null
}

// Kaynakta siyah kenar (ör. 16:9 pencerede 4:3 oyun) varsa oyun alanını bulur.
export function detectGameRect(el) {
  const size = sourceSize(el)
  if (!size) return [0, 0, 1, 1]
  const W = 320, H = Math.round((size.h / size.w) * 320)
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(el, 0, 0, W, H)
  const { data } = ctx.getImageData(0, 0, W, H)
  const colBright = (x) => { let s = 0; for (let y = 0; y < H; y++) { const i = (y * W + x) * 4; s += data[i] + data[i + 1] + data[i + 2] } return s / (H * 3) }
  const rowBright = (y) => { let s = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; s += data[i] + data[i + 1] + data[i + 2] } return s / (W * 3) }
  let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1
  while (x0 < W / 3 && colBright(x0) < 10) x0++
  while (x1 > (2 * W) / 3 && colBright(x1) < 10) x1--
  while (y0 < H / 3 && rowBright(y0) < 10) y0++
  while (y1 > (2 * H) / 3 && rowBright(y1) < 10) y1--
  return [x0 / W, y0 / H, (x1 + 1) / W, (y1 + 1) / H]
}

export class VisionEngine {
  // 2026-12-19 — üç ekran: getSource/getBoxes/getGameRect bölge anahtarını alır; her bölge
  // kendi ekranından okunur (ör. vuruşlar 3. ekrandan, alt kart 2. ekrandan).
  // opts: { getSource, getBoxes, getGameRect, getContext: () => ({ match, aliases }), on: (type, data) => void }
  constructor(opts) {
    this.opts = opts
    this.running = false
    this.workers = null
    this.canvases = {}
    this.reset()
  }

  reset() {
    this.sentVictims = new Set()
    this.knockSeen = new Map() // bayıltma satırı: vuran|vurulan → zaman
    this.iconAsks = new Map() // simgesi sorulan satırlar: token → bekleyen vuruş
    this.unknownSeen = new Map() // metin → zaman
    this.rowCache = [] // vuruş satırı önbelleği: ekranda duran satır yeniden okunmaz
    this.rowSeq = 0
    this.lastTickAt = 0
    this.hud = { remaining: null, teams: null, spect: null, card: null }
    this.zone = { cand: null, sentAt: 0, sentEnd: 0 }
    this.confirm = { remaining: null, teams: null, spect: null, card: null, finished: 0 }
    this.finished = false
    this.lastReads = {}
    this.stats = { killLoopMs: 0, hudLoopMs: 0, ocrMs: 0 }
  }

  emit(type, data) {
    try { this.opts.on?.(type, data) } catch { /* arayüz hatası okumayı durdurmasın */ }
  }

  async init() {
    if (this.workers) return
    this.emit('status', { text: 'Okuma motoru yükleniyor (ilk açılışta ~10 MB)…' })
    const [a, b] = await Promise.all([makeWorker(), makeWorker()])
    // Vuruş işçisi yalnız tek satır okur (satırlar önceden ayrılır).
    await a.setParameters({ tessedit_pageseg_mode: '7', preserve_interword_spaces: '1' })
    this.workers = { kill: a, hud: b }
    this.emit('status', { text: 'Okuma motoru hazır.' })
  }

  async destroy() {
    this.running = false
    const ws = this.workers
    this.workers = null
    if (ws) await Promise.all([ws.kill.terminate(), ws.hud.terminate()]).catch(() => {})
    if (this.resultsWorker) { const rw = this.resultsWorker; this.resultsWorker = null; await rw.terminate().catch(() => {}) }
  }

  start() {
    if (this.running || !this.workers) return
    this.running = true
    // Satır önbelleği sayesinde boş/değişmeyen karede OCR yok → sık bakılabilir.
    this.loop('kill', ['killfeed'], 50)
    // Alt kart ve maç sonu önce okunur (logo ve WWCD gecikmesin), sayaçlar sonra.
    this.loop('hud', ['slot', 'teamLabel', 'name', 'banner', 'remaining', 'teams', 'zone'], 100)
  }

  stop() { this.running = false }

  // Önce yalnız gereken bölge ekran kartında 1:1 kesilir, sonra işlemciye o küçük parça alınır.
  // Video doğrudan okuma tuvaline çizilince tarayıcı her seferinde BÜTÜN kareyi geri çekiyordu
  // (üç ekran + canlı aktarımda ana iş parçacığının %66'sı; görüntü 13-19 kare/sn'ye düşüyordu).
  crop(el, key, sx, sy, sw, sh) {
    const x = Math.floor(sx), y = Math.floor(sy)
    const w = Math.ceil(sx + sw) - x, h = Math.ceil(sy + sh) - y
    const id = `__crop_${key}`
    let c = this.canvases[id]
    if (!c) { c = document.createElement('canvas'); this.canvases[id] = c }
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    c.getContext('2d').drawImage(el, x, y, w, h, 0, 0, w, h)
    return [c, sx - x, sy - y, sw, sh]
  }

  // Bölgeyi kesip ikili (siyah yazı / beyaz zemin) görüntüye çevirir.
  grab(key) {
    const el = this.opts.getSource(key)
    const size = sourceSize(el)
    if (!size) return null
    const def = REGION_DEFS[key]
    const box = this.opts.getBoxes(key)[key] || def.box
    const g = this.opts.getGameRect(key) || [0, 0, 1, 1]
    const gw = (g[2] - g[0]) * size.w, gh = (g[3] - g[1]) * size.h
    const sx = g[0] * size.w + box[0] * gw, sy = g[1] * size.h + box[1] * gh
    const sw = Math.max(4, (box[2] - box[0]) * gw), sh = Math.max(4, (box[3] - box[1]) * gh)
    const scale = def.h ? def.h / sh : Math.min(2, 1000 / sw)
    const W = Math.max(8, Math.round(sw * scale)), H = Math.max(8, Math.round(sh * scale))
    const PAD = 12
    let c = this.canvases[key]
    if (!c) { c = document.createElement('canvas'); this.canvases[key] = c }
    c.width = W + PAD * 2; c.height = H + PAD * 2
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(...this.crop(el, key, sx, sy, sw, sh), PAD, PAD, W, H)
    const img = ctx.getImageData(PAD, PAD, W, H)
    const d = img.data
    // 'darkrel': zemininden belirgin koyu piksel yazıdır ("Team1" etiketi: mavi/
    // kırmızı zemin üstünde koyu mavi/koyu kırmızı yazı — sabit eşik yakalamıyor).
    let relThr = 0
    if (def.mode === 'darkrel') {
      const lum = []
      for (let i = 0; i < d.length; i += 16) lum.push(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114)
      lum.sort((a, b) => a - b)
      relThr = lum[Math.floor(lum.length / 2)] * 0.62
    }
    let on = 0, x0 = W, x1 = -1, y0 = H, y1 = -1
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const r = d[i], gg = d[i + 1], b = d[i + 2]
      const mn = Math.min(r, gg, b), mx = Math.max(r, gg, b)
      const hit = def.mode === 'darkrel' ? (r * 0.299 + gg * 0.587 + b * 0.114) < relThr
        : def.mode === 'dark' ? mx < 70 : (mn > 190 && mx - mn < 45)
      const v = hit ? 0 : 255
      if (hit) {
        on++
        const x = p % W, y = (p - x) / W
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      }
      d[i] = d[i + 1] = d[i + 2] = v
      d[i + 3] = 255
    }
    ctx.putImageData(img, PAD, PAD)
    // Hiç yazı pikseli yoksa OCR'a hiç sorma (boş bölge → hız).
    return { canvas: c, ink: on / (W * H), bbox: x1 >= 0 ? { w: x1 - x0 + 1, h: y1 - y0 + 1, H } : null }
  }

  async read(worker, key) {
    const def = REGION_DEFS[key]
    const g = this.grab(key)
    if (!g) return null
    if (g.ink < 0.004) { this.lastReads[key] = { text: '', at: Date.now(), empty: true }; return { text: '', lines: [] } }
    await worker.setParameters({ tessedit_pageseg_mode: String(def.psm), tessedit_char_whitelist: def.wl || '' })
    const t0 = performance.now()
    const { data } = await worker.recognize(g.canvas, {}, key === 'killfeed' ? { text: true, blocks: true } : { text: true })
    const ms = performance.now() - t0
    this.stats.ocrMs = Math.round(this.stats.ocrMs * 0.8 + ms * 0.2)
    let text = (data.text || '').trim()
    // İnce "1" rakamını OCR çoğu karede boş döndürüyor (kullanıcının videosu):
    // takım numarası kutusunda tek, ince ve uzun bir dikey çizgi varsa 1'dir.
    if (key === 'slot' && !/\d/.test(text) && g.bbox && g.bbox.h >= g.bbox.H * 0.5 && g.bbox.w / g.bbox.h < 0.42) text = '1'
    this.lastReads[key] = { text, at: Date.now(), ms: Math.round(ms) }
    const lines = key === 'killfeed'
      ? (data.blocks || []).flatMap((b) => b.paragraphs || []).flatMap((p) => p.lines || [])
      : []
    return { text, lines }
  }

  // ---- Vuruş yazıları: satır satır okuma -------------------------------------
  // 1) Bölge kaynağın KENDİ çözünürlüğünde kesilir, beyaz yazı maskesi çıkarılır.
  // 2) Yatay yoğunluktan satırlar (koyu şerit üstündeki yazı bantları) bulunur.
  // 3) Her satırın küçük bir parmak izi alınır; ekranda zaten duran satır
  //    (önbellekte) YENİDEN OKUNMAZ → yalnız yeni çıkan satır OCR'a gider
  //    (~50-150 ms). Böylece hem hızlı hem aynı satır üst üste işlenmez.
  grabRaw(key) {
    const el = this.opts.getSource(key)
    const size = sourceSize(el)
    if (!size) return null
    const def = REGION_DEFS[key]
    const box = this.opts.getBoxes(key)[key] || def.box
    const g = this.opts.getGameRect(key) || [0, 0, 1, 1]
    const gw = (g[2] - g[0]) * size.w, gh = (g[3] - g[1]) * size.h
    const sx = g[0] * size.w + box[0] * gw, sy = g[1] * size.h + box[1] * gh
    const sw = Math.max(4, (box[2] - box[0]) * gw), sh = Math.max(4, (box[3] - box[1]) * gh)
    const scale = Math.min(1, 900 / sw)
    const W = Math.max(8, Math.round(sw * scale)), H = Math.max(8, Math.round(sh * scale))
    let c = this.canvases.__raw
    if (!c) { c = document.createElement('canvas'); this.canvases.__raw = c }
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    const ctx = c.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(...this.crop(el, key, sx, sy, sw, sh), 0, 0, W, H)
    return { W, H, data: ctx.getImageData(0, 0, W, H).data }
  }

  static whiteMask(data, W, H, min) {
    const m = new Uint8Array(W * H)
    for (let p = 0, i = 0; p < W * H; p++, i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2]
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b)
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b)
      m[p] = mn > min && mx - mn < 50 ? 1 : 0
    }
    return m
  }

  static rowBands(m, W, H) {
    const thr = Math.max(2, Math.round(W * 0.012))
    const minH = Math.max(4, Math.round(H * 0.02))
    const raw = []
    let start = -1
    for (let y = 0; y <= H; y++) {
      let c = 0
      if (y < H) for (let x = 0, o = y * W; x < W; x++) c += m[o + x]
      const on = y < H && c > thr
      if (on && start < 0) start = y
      if (!on && start >= 0) { raw.push([start, y]); start = -1 }
    }
    // 1-2 piksellik kopukluklar (harf boşluğu) aynı satırdır.
    const merged = []
    for (const b of raw) {
      const last = merged[merged.length - 1]
      if (last && b[0] - last[1] <= 2) last[1] = b[1]
      else merged.push([...b])
    }
    return merged.filter(([a, b]) => b - a >= minH)
  }

  // Satırın parmak izi: yazının x aralığı + 48×6 ızgarada mürekkep deseni.
  static rowSig(m, W, y0, y1) {
    let xa = W, xb = -1
    for (let y = y0; y < y1; y++) for (let x = 0, o = y * W; x < W; x++) if (m[o + x]) { if (x < xa) xa = x; if (x > xb) xb = x }
    if (xb < xa) return null
    const GX = 48, GY = 6
    const bits = new Uint8Array(GX * GY)
    const cw = (xb - xa + 1) / GX, ch = (y1 - y0) / GY
    for (let gy = 0; gy < GY; gy++) {
      for (let gx = 0; gx < GX; gx++) {
        let on = 0, tot = 0
        const X0 = Math.floor(xa + gx * cw), X1 = Math.max(X0 + 1, Math.floor(xa + (gx + 1) * cw))
        const Y0 = Math.floor(y0 + gy * ch), Y1 = Math.max(Y0 + 1, Math.floor(y0 + (gy + 1) * ch))
        for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { tot++; on += m[y * W + x] }
        bits[gy * GX + gx] = on / tot > 0.15 ? 1 : 0
      }
    }
    return { xa, xb, w: xb - xa, h: y1 - y0, bits }
  }

  static sigDist(a, b) {
    if (!a || !b) return 1
    if (Math.abs(a.w - b.w) > Math.max(6, a.w * 0.06) || Math.abs(a.xa - b.xa) > Math.max(6, a.w * 0.05)) return 1
    let d = 0
    for (let i = 0; i < a.bits.length; i++) if (a.bits[i] !== b.bits[i]) d++
    return d / a.bits.length
  }

  async ocrRow(worker, m, W, y0, y1, H) {
    const TH = 56, PAD = 14
    const ya = Math.max(0, y0 - 2), yb = Math.min(H, y1 + 2)
    const h = yb - ya
    let src = this.canvases.__rowSrc
    if (!src) { src = document.createElement('canvas'); this.canvases.__rowSrc = src }
    src.width = W; src.height = h
    const sctx = src.getContext('2d', { willReadFrequently: true })
    const img = sctx.createImageData(W, h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < W; x++) {
        const v = m[(ya + y) * W + x] ? 0 : 255
        const i = (y * W + x) * 4
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v
        img.data[i + 3] = 255
      }
    }
    sctx.putImageData(img, 0, 0)
    const scale = TH / h
    const w2 = Math.round(W * scale)
    let c = this.canvases.__row
    if (!c) { c = document.createElement('canvas'); this.canvases.__row = c }
    c.width = w2 + PAD * 2; c.height = TH + PAD * 2
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(src, 0, 0, W, h, PAD, PAD, w2, TH)
    const t0 = performance.now()
    const { data } = await worker.recognize(c, {}, { text: true, blocks: true })
    const ms = performance.now() - t0
    this.stats.ocrMs = Math.round(this.stats.ocrMs * 0.7 + ms * 0.3)
    const lines = (data.blocks || []).flatMap((b) => b.paragraphs || []).flatMap((p) => p.lines || [])
    const words = lines.flatMap((l) => l.words || [])
    const text = (data.text || '').replace(/\s*\n\s*/g, ' ').trim()
    return { text, words, confidence: data.confidence || 0, map: { scale, pad: PAD } }
  }

  // Satırın renkli piksel şeridi (simge tanıma için; satır önbellekte durduğu
  // sürece adlar sonradan tanınsa da simgeye yeniden bakılabilsin).
  static stripOf(data, W, H, y0, y1) {
    const ext = Math.round((y1 - y0) * 0.45)
    const ya = Math.max(0, y0 - ext), yb = Math.min(H, y1 + ext)
    return { data: data.slice(ya * W * 4, yb * W * 4), W, H: yb - ya, y0: y0 - ya, y1: y1 - ya }
  }

  // Oyunun kendi simgesi (silah + varsa ek işaret), beyaz/şeffaf PNG olarak:
  // yayın katmanı silahı kendisi çizmez, oyundakinin aynısını gösterir.
  static iconPng(strip, clusters, upto) {
    if (typeof document === 'undefined' || !clusters?.length) return null
    const sel = clusters.slice(0, Math.max(0, upto) + 1)
    const x0 = Math.min(...sel.map((c) => c.x0)), x1 = Math.max(...sel.map((c) => c.x1))
    const y0 = Math.min(...sel.map((c) => c.y0)), y1 = Math.max(...sel.map((c) => c.y1))
    const w = x1 - x0 + 1, h = y1 - y0 + 1
    if (w < 3 || h < 3 || w * h > 40000) return null
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const ctx = c.getContext('2d')
    const img = ctx.createImageData(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * strip.W + (x0 + x)) * 4, o = (y * w + x) * 4
      const r = strip.data[i], g = strip.data[i + 1], b = strip.data[i + 2]
      const lum = r * 0.299 + g * 0.587 + b * 0.114
      const sat = Math.max(r, g, b) - Math.min(r, g, b)
      const a = sat < 70 ? Math.max(0, Math.min(1, (lum - 95) / 105)) : 0
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255
      img.data[o + 3] = Math.round(a * 255)
    }
    ctx.putImageData(img, 0, 0)
    return c.toDataURL('image/png')
  }

  learnedIcons() {
    try { return this.opts.getLearnedIcons?.() || [] } catch { return [] }
  }

  async readKillRows(worker) {
    const raw = this.grabRaw('killfeed')
    if (!raw) return null
    const { W, H, data } = raw
    const now = Date.now()
    const m = VisionEngine.whiteMask(data, W, H, 200)
    const bands = VisionEngine.rowBands(m, W, H).slice(0, 8)
    const { candidates } = this.ctx()
    const out = []
    let soft = null // ikinci eşik maskesi yalnız gerekirse hesaplanır
    for (const [y0, y1] of bands) {
      const sig = VisionEngine.rowSig(m, W, y0, y1)
      if (!sig || sig.w < W * 0.12) continue // ad olamayacak kadar kısa (simge, kırıntı)
      const hit = this.rowCache.find((r) => now - r.seen < 12000 && VisionEngine.sigDist(r.sig, sig) <= 0.12)
      if (hit) { hit.seen = now; hit.hits = (hit.hits || 1) + 1; out.push(hit); continue }
      let line = await this.ocrRow(worker, m, W, y0, y1, H)
      // İki ad da tanınmadıysa daha yumuşak eşikle bir kez daha oku, iyi olanı al.
      const known = (ln) => { const p = parseKillLine(ln.text, ln.words, candidates); return p ? (p.killer ? 1 : 0) + (p.victim ? 1 : 0) : -1 }
      const k1 = known(line)
      if (k1 < 2 && this.running) {
        if (!soft) soft = VisionEngine.whiteMask(data, W, H, 170)
        const alt = await this.ocrRow(worker, soft, W, y0, y1, H)
        if (known(alt) > k1) line = alt
      }
      const entry = { id: ++this.rowSeq, sig, seen: now, born: now, line, handled: null, strip: VisionEngine.stripOf(data, W, H, y0, y1) }
      this.rowCache.push(entry)
      out.push(entry)
    }
    this.rowCache = this.rowCache.filter((r) => now - r.seen < 12000).slice(-30)
    this.lastReads.killfeed = { text: out.map((r) => r.line.text).join('\n'), at: now, ms: this.stats.ocrMs }
    return out
  }

  async loop(name, keys, minMs) {
    const worker = this.workers?.[name]
    while (this.running && worker && this.workers) {
      const t0 = performance.now()
      try {
        const has = (k) => !!sourceSize(this.opts.getSource(k))
        const cardOpen = name === 'hud' && this.hud.card === true
        if (!keys.some(has) && !cardOpen) { await sleep(500); continue }
        if (name === 'kill') {
          const rows = await this.readKillRows(worker)
          if (rows) this.handleKillfeed(rows)
        } else {
          const reads = {}
          for (const k of keys) {
            if (!this.running) break
            if (k === 'banner' && this.finished) continue
            if (REGION_DEFS[k]?.optional && !this.opts.isOptionalOn?.(k)) continue
            // Ekranı kapanan alt kart boş sayılır: logolu kart yayında takılı kalmasın.
            if (!has(k)) { if (cardOpen && k === 'slot') reads[k] = { text: '' }; continue }
            reads[k] = await this.read(worker, k)
          }
          this.handleHud(reads)
        }
      } catch (e) {
        this.emit('error', { text: `Okuma hatası: ${e?.message || e}` })
        await sleep(1000)
      }
      const took = performance.now() - t0
      this.stats[name === 'kill' ? 'killLoopMs' : 'hudLoopMs'] = Math.round(took)
      // Arayüzü saniyede ~4 kez güncelle (vuruş döngüsü çok sık döner).
      if (Date.now() - this.lastTickAt > 250) {
        this.lastTickAt = Date.now()
        this.emit('tick', { stats: { ...this.stats }, reads: this.lastReads })
      }
      if (took < minMs) await sleep(minMs - took)
    }
  }

  ctx() {
    const { match, aliases } = this.opts.getContext() || {}
    return { match, aliases: aliases || {}, candidates: buildCandidates(match, aliases || {}) }
  }

  // Her satır bir kez işlenir; ad eşlemesi değişirse (ör. "Tanınmayan adlar"dan
  // takım seçildi) ekranda duran satırlar yeniden değerlendirilir.
  handleKillfeed(rows) {
    const { candidates } = this.ctx()
    const ctxKey = candidates.map((c) => c.key + c.teamId).join('|').length + ':' + candidates.length
    const now = Date.now()
    for (const row of rows) {
      if (row.handled === ctxKey) continue
      row.handled = ctxKey
      const ln = row.line
      const raw = (ln.text || '').trim()
      if (normName(raw).length < 4) continue
      if (KNOCK_RE.test(raw)) { this.emit('knock', { rawText: raw }); continue }
      const parsed = parseKillLine(raw, ln.words || [], candidates)
      if (!parsed) continue
      const { killer, victim } = parsed
      if (!killer || !victim) {
        // Arka plan gürültüsü (gökyüzü, ağaç) de satır gibi okunabilir: hiçbir ad
        // tanınmadıysa yalnız adları net okunmuş (sözcük güveni ≥60; gerçek ad ~%69-96, gürültü %2-48), ad
        // uzunluğunda iki taraf bildirilir. Satır güvenine bakılmaz: silah
        // simgesi gerçek satırın güvenini de ~%50'ye düşürüyor.
        // Kullanıcının videosunda: satır soldan kayarak girerken yarım okunuyor
        // ("e..." → Sibelsls), oyuncu başı üstündeki "2 SARP 777" etiketi de
        // satır sanılıyordu ("2" → "SARD 777"). Bu yüzden tanınmayan satır:
        // iki taraf da en az 3 harf, adlar net okunmuş ve satır en az iki karede
        // aynı (yerine oturmuş) olmalı. Tanınan iki ad bu beklemeye girmez.
        if (normName(parsed.killerText).length < 3 || normName(parsed.victimText).length < 3) continue
        if ((parsed.wordConf || 0) < 60) continue
        if ((row.hits || 1) < 2) { row.handled = null; continue }
        // Satır başına bir kez bildirilir; benzer okunan komşu satırlar için 10 sn.
        const tag = `${normName(parsed.killerText)}|${normName(parsed.victimText)}`
        const last = this.unknownSeen.get(tag) || 0
        if (now - last > 10000) {
          this.unknownSeen.set(tag, now)
          this.emit('unknown', { killerText: parsed.killerText, victimText: parsed.victimText, killer, victim, rawText: raw })
        }
        continue
      }
      if (killer.teamId === victim.teamId) continue
      const victimKey = victim.playerId || `${victim.teamId}-${victim.key}`
      if (this.sentVictims.has(victimKey)) continue
      // Satırdaki simge: öldürme / kafadan / bayıltma / mezar (killIcons.js).
      // Simge bölgesi bulunamazsa (adlar okundu ama aradaki sınır değil) sorulur.
      const zone = row.strip && ln.map ? iconZoneFromHits(ln.words, killer.end, victim.start, ln.map) : null
      const clusters = zone ? iconClusters(row.strip.data, row.strip.W, row.strip.H, row.strip.y0, row.strip.y1, zone.x0, zone.x1) : []
      const icon = zone ? classifyIcon(clusters, this.learnedIcons()) : { kind: 'UNKNOWN', reason: 'simge bölgesi bulunamadı', iconEnd: 0 }
      const kill = {
        killerTeamId: killer.teamId, killerPlayerId: killer.playerId, killerName: killer.name,
        victimTeamId: victim.teamId, victimPlayerId: victim.playerId, victimName: victim.name,
        confidence: Number(parsed.confidence.toFixed(2)), rawText: raw,
        _vk: victimKey, kind: icon.kind, iconConf: Number((icon.conf || 0).toFixed(2)),
        icon: VisionEngine.iconPng(row.strip, clusters, icon.iconEnd ?? 0),
      }
      if (icon.kind === 'UNKNOWN') {
        // Tahmin yok: puana yazılmaz, operatöre sorulur (cevap örnek olarak saklanır).
        const token = `${killer.teamId}|${killer.key}|${victimKey}`
        if (!this.iconAsks.has(token)) {
          this.iconAsks.set(token, { kill, clusters, at: now })
          this.emit('iconUnknown', { token, reason: icon.reason, ...kill })
        }
        continue
      }
      this.dispatchKill(kill)
    }
  }

  // Tür belli bir vuruşu gönderir. Bayıltma puan değildir: yalnız yayın satırı
  // olarak bildirilir, vurulan "ölmüş" sayılmaz (sonra bitirilince sayılır).
  dispatchKill(kill) {
    const now = Date.now()
    const victimKey = kill._vk || kill.victimPlayerId || `${kill.victimTeamId}-${normName(kill.victimName)}`
    if (!COUNTS_AS_KILL[kill.kind]) {
      const k = `${normName(kill.killerName)}|${victimKey}`
      if (now - (this.knockSeen.get(k) || 0) < 20000) return
      this.knockSeen.set(k, now)
      this.emit('knock', kill)
      return
    }
    if (this.sentVictims.has(victimKey)) return
    // İki ad da maç kadrosundaki/öğrenilmiş adlara sıkı kuralla eşlendi
    // (parseKillLine): ikinci okuma beklenmez → anında gönderilir. Gösterilen ad
    // OCR metni değil, adayın kendi adıdır (yazım hatası ekrana çıkmaz).
    this.sentVictims.add(victimKey)
    this.emit('kill', kill)
  }

  // Operatör sorulan simgeyi cevapladı: vuruş o türle gönderilir, şekil öğrenilir.
  answerIcon(token, kind) {
    const ask = this.iconAsks.get(token)
    if (!ask) return null
    this.iconAsks.delete(token)
    const learned = templatesFromAnswer(ask.clusters, kind, this.learnedIcons())
    if (learned.length) { try { this.opts.saveLearnedIcons?.([...this.learnedIcons(), ...learned].slice(-200)) } catch { /* yok */ } }
    this.dispatchKill({ ...ask.kill, kind, iconConf: 1, answeredBy: 'operator' })
    return learned.length
  }

  dropIconAsk(token) { this.iconAsks.delete(token) }

  // Aynı değer art arda iki kez okunursa kabul edilir (titreşimi önler).
  confirmed(field, value) {
    const prev = this.confirm[field]
    this.confirm[field] = value
    return value !== null && value !== undefined && JSON.stringify(prev) === JSON.stringify(value)
  }

  handleHud(reads) {
    const { match, candidates } = this.ctx()
    const state = {}
    const rem = parseIntSafe(reads.remaining?.text)
    const tms = parseIntSafe(reads.teams?.text)
    if (rem !== null && rem >= 0 && rem <= 100 && this.confirmed('remaining', rem) && rem !== this.hud.remaining) { this.hud.remaining = rem; state.remainingPlayers = rem }
    if (tms !== null && tms >= 0 && tms <= 25 && (rem === null || tms <= rem) && this.confirmed('teams', tms) && tms !== this.hud.teams) { this.hud.teams = tms; state.remainingTeams = tms }

    // Alt kart: takım numarası (büyük rakam, yoksa "TeamN" etiketi) + oyuncu adı.
    const nameText = (reads.name?.text || '').split('\n')[0].trim()
    // Numara kutusu ile "TeamN" etiketi çapraz kontrol edilir: açık zeminde (su,
    // gökyüzü) büyük "2" bazen "4" okunuyor (kullanıcının videosu, 16-19. sn).
    // İkisi de okunup çelişirse önceki onaylı numaraya uyan alınır, o da yoksa
    // bu karede karar verilmez.
    const digit = parseIntSafe(reads.slot?.text)
    const lab = slotFromLabel(reads.teamLabel?.text)
    let slot = digit ?? lab
    // Kart yoksa (ad okunmuyorsa) tek bir çizgi/rakam takım sayılmaz.
    if (normName(nameText).length < 3) slot = null
    if (digit && lab && digit !== lab) {
      const prev = this.hud.spect?.slot
      slot = prev === digit ? digit : prev === lab ? lab : null
    }
    // Ad zaten bir takıma kesin bağlıysa ve etiket rakamı doğrulamıyorsa adın
    // takımı esas alınır (tek rakam hatası logoyu başka takıma çevirmesin).
    if (slot && lab !== slot && match && normName(nameText).length >= 3) {
      const byName = matchName(nameText, candidates, 0.85)
      const t = byName && (match.teams || []).find((x) => x.id === byName.teamId)
      if (t?.slotNo && Number(t.slotNo) !== slot) slot = Number(t.slotNo)
    }
    if (!slot && match && normName(nameText).length >= 3) {
      // Numara okunamadıysa ad kesin tanınıyorsa takımı addan bul.
      const byName = matchName(nameText, candidates, 0.85)
      const t = byName && (match.teams || []).find((x) => x.id === byName.teamId)
      if (t?.slotNo) slot = Number(t.slotNo)
    }
    if (slot && match) {
      const team = (match.teams || []).find((t) => Number(t.slotNo) === slot)
      if (team) {
        const inTeam = candidates.filter((c) => c.teamId === team.id)
        const pl = nameText ? matchName(nameText, inTeam, 0.6) : null
        const n = normName(nameText)
        // TAKIM kararı addan ayrı: ad her karede birebir aynı okunmuyor
        // ("Sibelsls"/"Sibels!s") ve eskiden bu yüzden logo ~1 sn geç geçiyordu.
        // Numara ile "TeamN" etiketi aynı karede aynı takımı söylüyorsa hemen,
        // yoksa art arda iki karede aynı takım okununca geçilir.
        const agree = Boolean(digit && lab && digit === lab)
        const teamOk = this.confirmed('spectTeam', team.id) || agree
        if (teamOk && team.id !== this.hud.spect?.teamId) {
          this.hud.spect = { teamId: team.id, playerId: pl?.playerId || null, slot, n: '' }
          state.spectatedTeamId = team.id
          if (pl?.playerId) state.spectatedPlayerId = pl.playerId
          state.spectatedName = nameText
        }
        // Oyuncu adı: art arda iki karede aynı okununca (gürültü öğrenilmesin).
        if (n.length >= 3 && this.confirmed('spectName', `${team.id}|${n}`) && this.hud.spect?.teamId === team.id && this.hud.spect.n !== n) {
          this.hud.spect = { ...this.hud.spect, playerId: pl?.playerId || null, n }
          // Ad → takım eşlemesini öğren (vuruş yazılarında yalnız ad geçiyor).
          // Zaten başka takıma bağlı bir ad yalnız "TeamN" etiketi de bu numarayı
          // söylüyorsa taşınır (tek bir yanlış rakam eşlemeyi bozmasın).
          const anywhere = matchName(nameText, candidates, 0.85)
          if (!anywhere || (anywhere.teamId !== team.id && lab === slot)) this.emit('learn', { key: n, name: nameText, teamId: team.id, playerId: pl?.playerId || null, slot })
          if (pl?.playerId) state.spectatedPlayerId = pl.playerId
          state.spectatedName = nameText
        }
      } else {
        this.emit('nosuchslot', { slot })
      }
    }
    // Alt kart ekranda mı? (harita/serbest kamerada kart kaybolur → logolu katman da gizlenmeli)
    const labelSeen = /te[a@]m/i.test(String(reads.teamLabel?.text || '').replace(/\s+/g, ''))
    const cardRead = reads.slot || reads.teamLabel || reads.name // alt kartın ekranı bağlı mı
    const cardVisible = Boolean(parseIntSafe(reads.slot?.text) || labelSeen || normName(nameText).length >= 3)
    if (cardRead && this.confirmed('card', cardVisible) && cardVisible !== this.hud.card) {
      this.hud.card = cardVisible
      state.cardVisible = cardVisible
    }
    // 2026-12-15 (a3) — bölge sayacı: sayaç her saniye değiştiği için "aynı değer iki kez"
    // yerine "iki okuma birbirini doğruluyor mu" (önceki okuma − geçen süre ≈ bu okuma, ±2 sn).
    // Kabul edilen süre ancak gönderilen tahminden ≥2 sn saparsa ya da 10 sn geçtiyse gider.
    if (reads.zone) {
      const zs = parseClock(reads.zone.text)
      const now = Date.now()
      const prev = this.zone.cand
      this.zone.cand = zs === null ? null : { s: zs, at: now }
      if (zs !== null && prev) {
        const predicted = prev.s - (now - prev.at) / 1000
        if (Math.abs(predicted - zs) <= 2) {
          const end = now + zs * 1000
          if (Math.abs(end - this.zone.sentEnd) >= 2000 || now - this.zone.sentAt > 10000) {
            this.zone.sentEnd = end
            this.zone.sentAt = now
            state.zoneSeconds = zs
          }
        }
      }
    }
    if (Object.keys(state).length) this.emit('state', state)

    if (!this.finished && reads.banner && isMatchFinishedText(reads.banner.text)) {
      // Yazı birebir okunduysa ikinci okuma beklenmez (gecikme olmasın).
      const exact = normName(reads.banner.text).includes('macsonaerdi') || normName(reads.banner.text).includes('matchfinished')
      this.confirm.finished += exact ? 2 : 1
      if (this.confirm.finished >= 2) {
        this.finished = true
        this.emit('finished', { spectatedTeamId: this.hud.spect?.teamId || null, rawText: reads.banner.text })
      }
    } else if (reads.banner) {
      this.confirm.finished = 0
    }
  }

  // 2026-12-15 (a1) — maç sonu sonuç tablosunu bir kez okur (ayrı işçi: döngüdeki
  // işçilerin ayarlarını bozmasın). Dönen satırlar ÖNERİDİR; takım eşleme arayüzde yapılır.
  async readResults() {
    if (!sourceSize(this.opts.getSource('results'))) throw new Error('Kaynak yok')
    if (!this.resultsWorker) this.resultsWorker = await makeWorker()
    const g = this.grab('results')
    if (!g || g.ink < 0.002) return { text: '', rows: [] }
    await this.resultsWorker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '', preserve_interword_spaces: '1' })
    const { data } = await this.resultsWorker.recognize(g.canvas, {}, { text: true })
    const text = (data.text || '').trim()
    this.lastReads.results = { text, at: Date.now() }
    return { text, rows: parseResultsText(text) }
  }

  // Ayar ekranı için: bölgenin işlenmiş (siyah-beyaz) görüntüsü.
  previewRegion(key) {
    const g = this.grab(key)
    return g ? g.canvas.toDataURL('image/png') : null
  }
}
