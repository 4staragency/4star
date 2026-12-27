import { useEffect, useState } from 'react'
import { tx, getOverlayLang } from './i18n'
import { imgUrl } from './kit'

// 2026-12-20 — bütün sponsor alanlarının TEK kaynağı (kullanıcı: "çember büyük, fotoğraf küçük").
// Yüklenen görsel tarayıcıda bir kez incelenir:
//   banner : kenarına kadar dolu afiş → alanı doldurur; oranı uymuyorsa arkasına bulanık kopyası konur
//   logo   : şeffaf ya da tek renk zeminli → boş kenarı kırpılır, okunacağı zemine (koyu/açık/kendi
//            zemin rengi) alanın izin verdiği en büyük boyda yerleşir
// Yeni bir ekrana sponsor koyarken çıplak <img> yazma; SponsorPlate / SponsorSpot kullan.
const RED = 'var(--wos-brand, var(--brand))'
const DARK = 'linear-gradient(180deg, #1D1D24 0%, #0C0C10 100%)'
const LIGHT = 'linear-gradient(180deg, #FFFFFF 0%, #E8E8EE 100%)'
const up = (s) => String(s || '').toLocaleUpperCase(getOverlayLang() === 'en' ? 'en' : 'tr')
const lumOf = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

function loadImage(url, cors) {
  return new Promise((resolve, reject) => {
    const im = new Image()
    if (cors) im.crossOrigin = 'anonymous'
    im.onload = () => resolve(im)
    im.onerror = reject
    im.src = url
  })
}

function inspect(im, url) {
  const W = im.naturalWidth, H = im.naturalHeight
  const k = Math.min(1, 400 / Math.max(W, H))
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k))
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const g = c.getContext('2d', { willReadFrequently: true })
  g.drawImage(im, 0, 0, w, h)
  const d = g.getImageData(0, 0, w, h).data
  const at = (x, y) => (y * w + x) * 4

  let clear = 0
  for (let i = 3; i < d.length; i += 4) if (d[i] < 40) clear++
  const transparent = clear / (w * h) > 0.03

  let bg = null
  if (!transparent) {
    const edge = []
    for (let x = 0; x < w; x++) edge.push(at(x, 0), at(x, h - 1))
    for (let y = 0; y < h; y++) edge.push(at(0, y), at(w - 1, y))
    const mean = [0, 1, 2].map((n) => edge.reduce((a, i) => a + d[i + n], 0) / edge.length)
    const dev = edge.reduce((a, i) => a + Math.max(...[0, 1, 2].map((n) => Math.abs(d[i + n] - mean[n]))), 0) / edge.length
    if (dev > 9) return { kind: 'banner', src: url, aspect: W / H, bg: '#0C0C10', ink: '#fff' }
    bg = mean
  }

  // dolu bölge: şeffaf ya da zemin renginden farklı pikseller
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0, lostDark = 0, lostLight = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = at(x, y)
      const on = bg ? Math.max(...[0, 1, 2].map((q) => Math.abs(d[i + q] - bg[q]))) > 26 : d[i + 3] >= 40
      if (!on) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      n++
      const l = lumOf(d[i], d[i + 1], d[i + 2])
      if (l < 0.2) lostDark++
      if (l > 0.7) lostLight++
    }
  }
  const tone = bg
    ? { bg: `rgb(${bg.map(Math.round).join(',')})`, ink: lumOf(...bg) > 0.55 ? '#0A0A0A' : '#fff' }
    : lostDark > lostLight ? { bg: LIGHT, ink: '#0A0A0A' } : { bg: DARK, ink: '#fff' }
  if (!n) return { kind: 'logo', src: url, aspect: W / H, ...tone }

  const cw = x1 - x0 + 1, ch = y1 - y0 + 1
  if (cw * ch > w * h * 0.94) return { kind: 'logo', src: url, aspect: W / H, ...tone }
  const sx = Math.max(0, (x0 - 1) / k), sy = Math.max(0, (y0 - 1) / k)
  const sw = Math.min(W - sx, (cw + 2) / k), sh = Math.min(H - sy, (ch + 2) / k)
  const o = Math.min(1, 1200 / Math.max(sw, sh))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(sw * o)); out.height = Math.max(1, Math.round(sh * o))
  out.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, out.width, out.height)
  return { kind: 'logo', src: out.toDataURL('image/png'), aspect: sw / sh, ...tone }
}

const cache = new Map()
function readLogo(url) {
  if (!cache.has(url)) {
    cache.set(url, loadImage(url, true).then((im) => inspect(im, url))
      // başka sitedeki görsel incelenemez: en azından gerçek oranıyla koyu zemine sığdır
      .catch(() => loadImage(url, false).then((im) => ({ kind: 'logo', src: url, aspect: (im.naturalWidth / im.naturalHeight) || 2, bg: DARK, ink: '#fff' })))
      .catch(() => { cache.delete(url); return { kind: 'text', bg: DARK, ink: '#fff' } }))
  }
  return cache.get(url)
}

// url → bilgi (yüklenene kadar null; görsel yoksa/açılmazsa kind:'text')
export function useLogoInfos(list) {
  const key = list.map((s) => s.logoUrl || '').join('\n')
  const [infos, setInfos] = useState({})
  useEffect(() => {
    let off = false
    key.split('\n').filter(Boolean).forEach((u) => readLogo(imgUrl(u)).then((i) => { if (!off) setInfos((m) => (m[u] === i ? m : { ...m, [u]: i })) }))
    return () => { off = true }
  }, [key])
  return (s) => (s?.logoUrl ? infos[s.logoUrl] || null : { kind: 'text', bg: DARK, ink: '#fff' })
}

function NameText({ name, w, h, color }) {
  const t = up(name)
  const one = Math.min(h * 0.62, w / (Math.max(1, t.length) * 0.44))
  const two = one < h * 0.3
  const size = two ? Math.min(h * 0.4, (w * 1.6) / (t.length * 0.44)) : one
  return <span data-sp-text className="wos-display" style={{ maxWidth: w, maxHeight: h, overflow: 'hidden', fontSize: size, lineHeight: 1.2, paddingTop: size * 0.06, color, textAlign: 'center', whiteSpace: two ? 'normal' : 'nowrap' }}>{t}</span>
}

// Sabit w×h alan. Görsel ne olursa olsun alanın içinde ve olabilecek en büyük boyda.
export function SponsorPlate({ s, w, h, withName = false, style }) {
  const info = useLogoInfos([s])(s)
  const px = Math.min(w * 0.08, h * 0.22), py = h * 0.14
  const base = { position: 'relative', width: w, height: h, overflow: 'hidden', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: info?.bg || DARK, ...style }
  if (!info) return <div data-sp-plate="yukleniyor" style={base} />
  const shine = <div className="wos-sp-shine" />

  if (info.kind === 'banner') {
    const loss = 1 - Math.min(info.aspect / (w / h), w / h / info.aspect)
    return (
      <div data-sp-plate="banner" style={base}>
        {loss > 0.12 && <div style={{ position: 'absolute', inset: -24, backgroundImage: `url("${info.src}")`, backgroundSize: 'cover', backgroundPosition: 'center', filter: 'blur(16px) brightness(0.55)' }} />}
        <img src={info.src} alt={s.name || ''} style={{ position: 'relative', width: '100%', height: '100%', objectFit: loss > 0.12 ? 'contain' : 'cover' }} />
        {shine}
      </div>
    )
  }
  const name = withName && info.kind === 'logo' ? s.name : ''
  const maxW = name ? (w - px * 3) * 0.5 : w - px * 2
  const ih = Math.min(h - py * 2, maxW / (info.aspect || 2))
  return (
    <div data-sp-plate={info.kind === 'text' ? 'yazi' : info.ink === '#fff' ? 'koyu' : 'acik'} style={{ ...base, gap: px }}>
      {info.kind === 'logo' && <img src={info.src} alt={s.name || ''} style={{ width: ih * info.aspect, height: ih, flex: 'none' }} />}
      {info.kind === 'text' && <NameText name={s.name} w={w - px * 2} h={h - py * 2} color={info.ink} />}
      {name && <NameText name={name} w={w - px * 3 - ih * info.aspect} h={h * 0.62} color={info.ink} />}
      {shine}
    </div>
  )
}

// Sırayla dönen sponsor + gösterim sayacı (rapor için; hata yayını bozmaz)
export function useSponsorRotation(list, seconds = 8, token) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (list.length < 2) return undefined
    const t = setInterval(() => setI((x) => (x + 1) % list.length), Math.max(3, seconds || 8) * 1000)
    return () => clearInterval(t)
  }, [list.length, seconds])
  const index = list.length ? i % list.length : 0
  const id = list[index]?.id
  // 2026-12-21 (B6) — gösterim + ekranda kalınan süre (sponsor görünürlük raporu). Sponsor değişince,
  // ekran kapanınca ve tek sponsor uzun süre kalırsa 60 sn'de bir süre gönderilir. Panel önizleme
  // linkleri sunucuda sayılmaz. Hata yayını bozmaz.
  useEffect(() => {
    if (!id || !token || typeof window === 'undefined') return undefined
    const API = window.__APP_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'
    const url = `${API}/api/broadcast/sponsors/${id}/impression`
    const parts = window.location.pathname.split('/')
    const sceneKey = parts[1] === 'broadcast' ? parts[3] || null : null
    const matchId = new URLSearchParams(window.location.search).get('matchId') || null
    const send = (extra, beacon) => {
      const body = JSON.stringify({ token, sceneKey, matchId, ...extra })
      if (beacon && navigator.sendBeacon) { navigator.sendBeacon(url, new Blob([body], { type: 'text/plain' })); return }
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {})
    }
    send({})
    let start = Date.now()
    const flush = (beacon) => {
      const sec = Math.round((Date.now() - start) / 1000)
      start = Date.now()
      if (sec >= 1) send({ seconds: sec }, beacon)
    }
    const t = setInterval(() => flush(false), 60000)
    const onHide = () => flush(true)
    window.addEventListener('pagehide', onHide)
    return () => { clearInterval(t); window.removeEventListener('pagehide', onHide); flush(false) }
  }, [id, token])
  return index
}

export function SponsorDots({ count, index }) {
  if (count < 2) return null
  return <span style={{ display: 'inline-flex', gap: 6 }}>{Array.from({ length: count }, (_, j) => <span key={j} style={{ width: j === index ? 20 : 7, height: 5, background: j === index ? RED : 'rgba(255,255,255,0.3)' }} />)}</span>
}

// Etiket + alan + slogan: canlı maç, teknik ara, sponsor bandı, öne çıkanlar, tekrar
export function SponsorSpot({ list, w, h, label, seconds, token, slogan = true, style }) {
  const index = useSponsorRotation(list, seconds, token)
  const s = list[index]
  if (!s) return null
  const big = Math.max(18, Math.min(26, w / 17))
  return (
    <div data-wos-sponsor-block style={{ width: w, boxShadow: '0 14px 34px rgba(0,0,0,0.5)', ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 12px 3px 0', background: 'rgba(10,10,13,0.94)' }}>
        <span style={{ width: 5, height: big, background: RED }} />
        <span className="wos-display" style={{ flex: 1, fontSize: big, lineHeight: 1.15, color: '#fff' }}>{label || tx('SPONSORLU')}</span>
        <SponsorDots count={list.length} index={index} />
      </div>
      <div key={s.id || index} className="wos-sp-in"><SponsorPlate s={s} w={w} h={h} /></div>
      {slogan && s.slogan && <div data-sp-text style={{ background: 'rgba(10,10,13,0.94)', color: '#E4E4EA', fontSize: Math.max(15, big * 0.75), lineHeight: 1.25, fontWeight: 600, padding: '6px 12px', maxHeight: '2.5em', overflow: 'hidden', boxSizing: 'content-box' }}>{s.slogan}</div>}
    </div>
  )
}

// Yerleşime göre süzülmüş SponsorSpot
export function SponsorBlock({ sponsors = [], placement = 'live-lower-third', rotationSeconds = 8, token, w = 320, h = 112 }) {
  const list = (sponsors || []).filter((s) => [].concat(placement).some((p) => (s.placementsJson || []).includes(p)))
  return <SponsorSpot list={list} w={w} h={h} seconds={rotationSeconds} token={token} />
}
