// Vuruş satırındaki simgeyi tanıma (2026-12-15).
//
// Kullanıcının kuralı (doğrulandı):
//   yalnız silah                → KILL      (öldürme, sayılır)
//   silah + nişangah            → HEADSHOT  (kafadan öldürme, sayılır)
//   silah + sürünen adam        → KNOCK     (bayıltma, SAYILMAZ)
//   mezar taşı                  → FINISH    (bayılan bitirildi, soldakine sayılır)
//
// Tahmin yok: simge bölgesindeki her şekil, gerçek oyun görüntülerinden
// kesilmiş örneklerle piksel ızgarası üzerinden karşılaştırılır. Hiçbir örneğe
// yeterince benzemeyen bir işaret ya da belirsiz bir eşleşme UNKNOWN döner →
// gözlemci ekranı operatöre sorar; operatörün cevabı yeni örnek olarak saklanır.
//
// Bu dosya saf fonksiyonlardır (DOM yok) → Node'da da test edilir.

import { ICON_TEMPLATES } from './killIconTemplates'
import { normName } from './match'

export const KILL_KINDS = ['KILL', 'HEADSHOT', 'KNOCK', 'FINISH']
export const KIND_LABEL = { KILL: 'Öldürme', HEADSHOT: 'Kafadan öldürme', KNOCK: 'Bayıltma', FINISH: 'Bitirme (mezar)' }
export const COUNTS_AS_KILL = { KILL: true, HEADSHOT: true, FINISH: true, KNOCK: false }

const G = 8 // ızgara boyu (küçük simgede 12 fazla ayrıntılı: aynı simge iki karede %76 benziyordu)

// Simge mürekkebi: açık ve renksiz (beyaz/gri). Renkli takım logoları dışarıda kalır.
function inkAt(data, i) {
  const r = data[i], g = data[i + 1], b = data[i + 2]
  const mn = Math.min(r, g, b), mx = Math.max(r, g, b)
  return (r * 0.299 + g * 0.587 + b * 0.114) >= 150 && mx - mn < 70
}

// Simge bölgesi = vuranın adının bittiği yer ile vurulanın adının başladığı yer
// arası. Adların satır metnindeki konumu (parseKillLine: start/end, normName
// harf sırasıyla) OCR sözcüklerine geri eşlenir → kesin piksel aralığı.
// Sözcük güvenine bakılmaz (simgenin yanındaki ad bazen %3 güvenle okunuyor).
export function iconZoneFromHits(words, killerEnd, victimStart, map) {
  const ws = (words || []).filter((w) => w && w.bbox)
  // Yaklaşık eşleşmede ad sınırı 1 harf kayabilir ("wf Sibelsly" → başlangıç
  // "f"te). Bu yüzden: vuranın SON sözcüğü = ad aralığıyla harflerinin en az
  // %60'ı örtüşen en sağdaki sözcük; vurulanın İLK sözcüğü = öyle en soldaki.
  const killerStart = killerEnd - 1000, victimEnd = victimStart + 1000
  let pos = 0, kw = null, vw = null
  for (const w of ws) {
    const n = normName(w.text).length
    if (!n) continue
    const a = pos, b = pos + n
    const ovK = Math.max(0, Math.min(b, killerEnd) - Math.max(a, killerStart))
    const ovV = Math.max(0, Math.min(b, victimEnd) - Math.max(a, victimStart))
    if (ovK >= n * 0.6 && b <= killerEnd + 1) kw = w
    if (vw === null && ovV >= n * 0.6 && a >= victimStart - 1) vw = w
    pos = b
  }
  if (!kw || !vw || vw === kw) return null
  const toSrc = (x) => (x - map.pad) / map.scale
  const x0 = Math.max(0, Math.floor(toSrc(kw.bbox.x1)) + 1), x1 = Math.ceil(toSrc(vw.bbox.x0)) - 1
  return x1 - x0 >= 4 ? { x0, x1 } : null
}

// Bölgedeki şekiller: bağlantılı bileşenler → yakın olanlar tek şekil (kümeler).
export function iconClusters(data, W, H, y0, y1, x0, x1) {
  const th = y1 - y0
  const ext = Math.round(th * 0.4)
  const ya = Math.max(0, y0 - ext), yb = Math.min(H, y1 + ext)
  const w = x1 - x0, h = yb - ya
  if (w < 4 || h < 4) return []
  const m = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = inkAt(data, ((ya + y) * W + (x0 + x)) * 4) ? 1 : 0
  const lab = new Int32Array(w * h)
  const comps = []
  const stack = []
  for (let p = 0; p < w * h; p++) {
    if (!m[p] || lab[p]) continue
    const id = comps.length + 1
    const c = { x0: w, x1: -1, y0: h, y1: -1, n: 0, px: [] }
    lab[p] = id; stack.push(p)
    while (stack.length) {
      const q = stack.pop()
      const qx = q % w, qy = (q - qx) / w
      c.n++; c.px.push(q)
      if (qx < c.x0) c.x0 = qx; if (qx > c.x1) c.x1 = qx; if (qy < c.y0) c.y0 = qy; if (qy > c.y1) c.y1 = qy
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = qx + dx, ny = qy + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const r = ny * w + nx
        if (m[r] && !lab[r]) { lab[r] = id; stack.push(r) }
      }
    }
    comps.push(c)
  }
  // Kırıntılar ve komşu satırdan sızan (bandın dışında kalan) parçalar atılır.
  const bandTop = y0 - ya, bandBot = y1 - ya
  const keep = comps.filter((c) => c.n >= Math.max(4, th * th * 0.02) && c.x1 - c.x0 + 1 >= Math.max(3, th * 0.2) && c.y1 >= bandTop && c.y0 <= bandBot && !(c.y0 === 0 && c.y1 < bandTop + th * 0.3) && !(c.y1 === h - 1 && c.y0 > bandBot - th * 0.3))
  keep.sort((a, b) => a.x0 - b.x0)
  const gapT = Math.max(2, Math.round(th * 0.22))
  const clusters = []
  for (const c of keep) {
    const last = clusters[clusters.length - 1]
    if (last && c.x0 <= last.x1 + gapT) {
      last.x0 = Math.min(last.x0, c.x0); last.x1 = Math.max(last.x1, c.x1); last.y0 = Math.min(last.y0, c.y0); last.y1 = Math.max(last.y1, c.y1)
      last.px.push(...c.px); last.n += c.n
    } else clusters.push({ x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, n: c.n, px: [...c.px] })
  }
  return clusters.map((c) => {
    const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1
    const grid = new Array(G * G).fill(0), tot = new Array(G * G).fill(0)
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      tot[gy * G + gx] = Math.max(1, Math.floor(((gx + 1) * cw) / G) - Math.floor((gx * cw) / G)) * Math.max(1, Math.floor(((gy + 1) * ch) / G) - Math.floor((gy * ch) / G))
    }
    for (const q of c.px) {
      const qx = q % w, qy = (q - qx) / w
      const gx = Math.min(G - 1, Math.floor(((qx - c.x0) * G) / cw)), gy = Math.min(G - 1, Math.floor(((qy - c.y0) * G) / ch))
      grid[gy * G + gx]++
    }
    return {
      x0: x0 + c.x0, x1: x0 + c.x1, y0: ya + c.y0, y1: ya + c.y1,
      w: cw, h: ch, rel: ch / th, aspect: cw / ch, fill: c.n / (cw * ch),
      grid: grid.map((v, i) => Math.round(Math.min(1, v / tot[i]) * 100) / 100),
    }
  })
}

export function shapeSim(a, b) {
  let d = 0
  for (let i = 0; i < a.grid.length; i++) d += Math.abs(a.grid[i] - b.grid[i])
  const gridSim = 1 - d / a.grid.length
  const asp = Math.abs(Math.log(a.aspect / b.aspect))
  return gridSim - 0.35 * asp
}

// Ölçüm (kullanıcının görüntüleri): aynı simge iki farklı satırda 0,94-0,99;
// farklı simgeler en çok 0,77 (beyaz "NOT" takım logosu ~ nişangah).
export const SIM_OK = 0.85  // bu ve üstü: aynı simge
export const SIM_GRAY = 0.72 // bu ile SIM_OK arası: belirsiz → sorulur
const MODIFIERS = { HEADSHOT: 1, KNOCK: 1, FINISH: 1 }

function bestMatch(cl, templates) {
  let best = { kind: null, sim: -1 }
  for (const t of templates) {
    const s = shapeSim(cl, t)
    if (s > best.sim) best = { kind: t.kind, sim: s }
  }
  return best
}

// clusters: soldan sağa [silah] [ek işaret] [vurulanın logosu].
export function classifyIcon(clusters, learned = []) {
  const templates = [...learned, ...ICON_TEMPLATES]
  if (!clusters || !clusters.length) return { kind: 'UNKNOWN', reason: 'simge bulunamadı', conf: 0 }
  const matches = clusters.map((c) => bestMatch(c, templates))
  // Ek işaret (nişangah / sürünen / mezar) ara: ilk iki şekle bakılır (üçüncüsü logo).
  // (NONE = operatörün "bu ek işaret değil" dediği şekil, ör. beyaz takım logosu.)
  for (let i = 0; i < Math.min(2, clusters.length); i++) {
    const mt = matches[i]
    if (MODIFIERS[mt.kind] && mt.sim >= SIM_OK) {
      // Rakip açıklama: aynı şekil başka bir türe de neredeyse aynı benziyorsa sorulur.
      const other = templates.filter((t) => t.kind !== mt.kind).reduce((s, t) => Math.max(s, shapeSim(clusters[i], t)), -1)
      if (other >= mt.sim - 0.04) return { kind: 'UNKNOWN', reason: 'iki simgeye birden benziyor', conf: mt.sim, iconEnd: i }
      return { kind: mt.kind, conf: mt.sim, iconEnd: i }
    }
    if (MODIFIERS[mt.kind] && mt.sim >= SIM_GRAY) return { kind: 'UNKNOWN', reason: 'simge net değil', conf: mt.sim, iconEnd: Math.max(i, 1) }
  }
  // Ek işaret yok: ilk şekil silah olmalı (yatay, satır boyunda). Yumruk ~1,4, silahlar 2-5 kat enli.
  const wpn = clusters[0]
  if (wpn.aspect >= 1.15 && wpn.rel >= 0.45 && wpn.rel <= 1.9) return { kind: 'KILL', conf: Math.max(0.8, matches[0].kind === 'KILL' ? matches[0].sim : 0.8), iconEnd: 0 }
  return { kind: 'UNKNOWN', reason: 'silah şekli tanınmadı', conf: 0, iconEnd: 0 }
}

// Operatörün cevabından öğrenilecek örnekler.
//  KILL  → ilk şekil silah (KILL); ek işarete benzeyen diğer şekiller "NONE"
//          (logo vb.) olarak saklanır → bir daha ek işaret sanılmaz.
//  diğer → ek işaret: ilk iki şekilden ek işaretlere en çok benzeyen; hiçbiri
//          benzemiyorsa silahtan sonraki şekil (tek şekil varsa kendisi — mezar).
export function templatesFromAnswer(clusters, kind, learned = []) {
  if (!clusters?.length || !KILL_KINDS.includes(kind)) return []
  const templates = [...learned, ...ICON_TEMPLATES]
  const modSim = (c) => templates.filter((t) => MODIFIERS[t.kind]).reduce((s, t) => Math.max(s, shapeSim(c, t)), -1)
  const tpl = (c, k) => ({ kind: k, aspect: c.aspect, grid: c.grid, learned: true })
  if (kind === 'KILL') {
    return [tpl(clusters[0], 'KILL'), ...clusters.slice(1, 3).filter((c) => modSim(c) >= SIM_GRAY).map((c) => tpl(c, 'NONE'))]
  }
  const first = clusters.slice(0, 2)
  let pick = first.reduce((b, c) => (modSim(c) > modSim(b) ? c : b), first[0])
  if (modSim(pick) < SIM_GRAY) pick = clusters.length > 1 ? clusters[1] : clusters[0]
  return [tpl(pick, kind)]
}
