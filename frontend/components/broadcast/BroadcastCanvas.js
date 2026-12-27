import { createContext, useContext, useState, useEffect, useRef } from 'react'

// Denetim madde-5/14: bağlantı kopunca overlay hiçbir görsel ipucu vermeden
// donuk kalıyordu. STALE_MS boyunca hiç event gelmezse (veya socket
// disconnect olursa) sağ üstte küçük, göze batmayan bir rozet çıkar — normal
// akışta (connected + taze veri) HİÇ görünmez, canlı yayının görünümünü
// bozmaz.
const STALE_MS = 20000

// [scene].js router seviyesinde, TÜM sahnelerin ortak fixed katmanında bir kez
// render edilir — 16 ayrı sahne bileşenine tek tek connected/lastEventAt
// prop'u geçirmeye gerek kalmaz, canvas'ın scale'inden de etkilenmez (her
// zaman aynı gerçek-piksel boyutta okunur).
export function ConnectionBadge({ connected, lastEventAt }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 3000)
    return () => clearInterval(t)
  }, [])
  if (connected === undefined) return null
  const stale = lastEventAt && now - lastEventAt > STALE_MS
  if (connected && !stale) return null
  return (
    <div style={{
      position: 'fixed', top: 14, right: 14, display: 'flex', alignItems: 'center', gap: 6,
      background: 'rgba(0,0,0,0.55)', border: '1px solid rgba(255,59,107,0.6)', borderRadius: 100,
      padding: '4px 10px', fontSize: 11, fontFamily: 'var(--wos-font-heading, sans-serif)',
      color: 'var(--wos-brand-light, var(--brand-light))', letterSpacing: '0.03em', zIndex: 9999,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--wos-brand-light, var(--brand-light))' }} />
      {connected ? 'VERİ GECİKMELİ' : 'BAĞLANTI YOK — son veri gösteriliyor'}
    </div>
  )
}

// Tüm overlay sahneleri 1920x1080 referans canvas üzerine tasarlanır; gerçek
// OBS Browser Source boyutu farklıysa (1280x720, 2560x1440 vb.) transform:scale
// ile oranlı küçültülür/büyütülür — PDF Faz 1/6 kuralı. fullScene=true ise
// arka plan wos-canvas--full (kırmızı/siyah gradient) olur, false ise şeffaf
// (oyun görüntüsünün üstüne binen HUD sahneleri için).
// 2026-12-15 (b5) — vertical=true: 1080×1920 dikey tuval (TikTok/Shorts/Reels yayını)
// 2026-12-19 — tam ekran sahneler canlı maçın katmanı olarak da çizilir: dıştaki tuval zaten
// ölçeklendiği için içteki yalnız 1920×1080 kutu olur.
export const CanvasEmbed = createContext(false)

export default function BroadcastCanvas({ children, fullScene = false, vertical = false }) {
  const W = vertical ? 1080 : 1920
  const H = vertical ? 1920 : 1080
  const embedded = useContext(CanvasEmbed)
  const wrapperRef = useRef(null)
  const [scale, setScale] = useState(1)

  useEffect(() => {
    const recalc = () => {
      const vw = window.innerWidth
      const vh = window.innerHeight
      setScale(Math.min(vw / W, vh / H))
    }
    recalc()
    window.addEventListener('resize', recalc)
    return () => window.removeEventListener('resize', recalc)
  }, [W, H])

  if (embedded) return <div className={`wos-canvas ${fullScene ? 'wos-canvas--full' : ''}`}>{children}</div>

  return (
    <div className="wos-broadcast-root" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: 'transparent', overflow: 'hidden' }}>
      <div
        ref={wrapperRef}
        className={`wos-canvas ${fullScene ? 'wos-canvas--full' : ''}`}
        // 2026-12-16 — transformOrigin merkez: CSS'teki "top left" ile translate(-50%) birleşince
        // 1920×1080 dışındaki kaynak boyutlarında (1280×720, dikey 540×960) tuval sol üste kayıyordu.
        style={{ position: 'absolute', top: '50%', left: '50%', transformOrigin: 'center center', transform: `translate(-50%, -50%) scale(${scale})`, ...(vertical ? { '--wos-canvas-w': `${W}px`, '--wos-canvas-h': `${H}px` } : {}) }}
      >
        {children}
      </div>
    </div>
  )
}
