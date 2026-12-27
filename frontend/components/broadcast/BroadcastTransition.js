import { useState, useEffect, useRef } from 'react'
import { brandName } from '../../lib/brand'

// Sahneler arası geçiş (master linki: panelden TAKE ile activeScene değişince).
// 2026-12-14 (kullanıcı: "geçiş animasyonları ekle") — eski düz opacity geçişinin
// yerine yayın "stinger"ı: iki eğik levha ekranı kapatır, ortada logo belirir,
// perde kapalıyken sahne değişir, levhalar açılır (4WOS perdesi aşağıda).
// Yeni sahnenin parçaları ardından CSS'teki giriş animasyonuyla sırayla açılır.
// Ayrı sahne linkleri (starting/live/...) OBS'in kendi geçişini kullanır; onlarda
// yalnız giriş animasyonu çalışır.
// 4WOS: logo ve marka adı okunacak kadar kalsın (toplam ~1,8 sn; turnuvanın kendi perdesi süreyi ayrıca ölçekler)
const IN_MS = 620
const HOLD_MS = 640
const OUT_MS = 540
const STAR_ANGLES = [-90, -18, 54, 126, 198] // logodaki yıldızın beş ucu

// Logodaki parçalı halka: beş metal yay, aralarından yıldız uçları geçer; dış kenarda ince altın çizgi
function StingerRing() {
  const arc = (r, a0, a1) => {
    const p = (a) => [100 + r * Math.cos((a * Math.PI) / 180), 100 + r * Math.sin((a * Math.PI) / 180)]
    const [x0, y0] = p(a0), [x1, y1] = p(a1)
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`
  }
  const segs = STAR_ANGLES.map((s) => [s + 11, s + 61])
  return (
    <svg className="wos-st-ring" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="wos-st-metal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5A6070" /><stop offset="0.35" stopColor="#1B1F28" /><stop offset="0.6" stopColor="#3A404D" /><stop offset="1" stopColor="#0C0E13" />
        </linearGradient>
      </defs>
      {segs.map(([a0, a1], i) => <path key={`m${i}`} d={arc(84, a0, a1)} stroke="url(#wos-st-metal)" strokeWidth="11" fill="none" />)}
      {segs.map(([a0, a1], i) => <path key={`g${i}`} d={arc(90.5, a0, a1)} stroke="var(--st-gold-l)" strokeWidth="0.8" fill="none" opacity="0.9" />)}
      {segs.map(([a0, a1], i) => <path key={`h${i}`} d={arc(79, a0 + 4, a1 - 4)} stroke="rgba(255,255,255,0.35)" strokeWidth="0.6" fill="none" />)}
    </svg>
  )
}
const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'
const abs = (u) => (u && u.startsWith('/uploads/') ? `${API_URL}${u}` : u)

// 2026-12-22 (B6) — stinger: Kurumsal pakette kendi perdesi (renkler, logo, yazı, hareket, süre).
// Yoksa 4WOS perdesi (aşağıda). Süre: giriş %40, bekleme %20, çıkış %40.
export default function BroadcastTransition({ transitionKey, children, logoUrl, stinger }) {
  const total = stinger?.durationMs || IN_MS + HOLD_MS + OUT_MS
  const k = total / (IN_MS + HOLD_MS + OUT_MS)
  const tIn = Math.round(IN_MS * k), tHold = Math.round(HOLD_MS * k), tOut = Math.round(OUT_MS * k)
  const [displayedKey, setDisplayedKey] = useState(transitionKey)
  const [phase, setPhase] = useState(null) // null | 'in' | 'out'
  const timers = useRef([])
  // Perde kapanana kadar ESKİ sahne çizilmeye devam eder (son çizilen öğe).
  const shownChildren = useRef(children)
  if (transitionKey === displayedKey) shownChildren.current = children
  const displayedChildren = shownChildren.current

  useEffect(() => {
    if (transitionKey === displayedKey) {
      // Perde kapanırken sahne eski haline döndüyse (ör. başka bir panelden gelen
      // durum güncellemesi) bekleyen değişim iptal edilir ve perde AÇILIR —
      // önceden perde ekranda takılı kalıyordu.
      if (phase === 'in') {
        timers.current.forEach(clearTimeout)
        setPhase('out')
        timers.current = [setTimeout(() => setPhase(null), tOut + 120)]
      }
      return undefined
    }
    timers.current.forEach(clearTimeout)
    setPhase('in')
    timers.current = [
      setTimeout(() => setDisplayedKey(transitionKey), tIn),
      setTimeout(() => setPhase('out'), tIn + tHold),
      setTimeout(() => setPhase(null), tIn + tHold + tOut + 120),
    ]
    return () => timers.current.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transitionKey])

  const logoSrc = abs(stinger?.logoUrl) || logoUrl || '/brand/logo-512.png'

  return (
    <>
      <div key={displayedKey} className={phase ? 'wos-after-stinger' : undefined} style={{ width: '100%', height: '100%' }}>{displayedChildren}</div>
      {/* 4WOS perdesi (turnuvanın kendi perdesi yoksa): yıldız açısıyla kesik iki levha altın derzle
          birleşir, yıldız uçları fırlar, parçalı halka oturur, logo + ışık süzmesi + marka adı.
          Yalnız transform/opacity/clip-path ile; OBS'e hafif. */}
      {phase && !stinger && (
        <div className={`wos-stinger-layer wos-st is-${phase}`} style={{ '--wos-st-k': k }}>
          <div className="wos-st-half wos-st-half--a"><div className="wos-st-fill" /><div className="wos-st-edge" /></div>
          <div className="wos-st-half wos-st-half--b"><div className="wos-st-fill" /><div className="wos-st-edge" /></div>
          <div className="wos-st-seam" />
          <div className="wos-st-center">
            <div className="wos-st-core">
              <div className="wos-st-glow" />
              {STAR_ANGLES.map((a) => <div key={a} className="wos-st-blade" style={{ '--a': `${a}deg` }} />)}
              <StingerRing />
              <img className="wos-st-logo" src={logoSrc} alt="" onError={(e) => { e.target.style.display = 'none' }} />
              <div className="wos-st-shine" style={{ WebkitMaskImage: `url("${logoSrc}")`, maskImage: `url("${logoSrc}")` }} />
            </div>
          </div>
          <div className="wos-st-brand" lang="en"><i className="wos-st-rule wos-st-rule--l" /><span>{brandName()}</span><i className="wos-st-rule wos-st-rule--r" /></div>
        </div>
      )}
      {phase && stinger && (
        <div className={`wos-stinger-layer is-${phase}${stinger ? ` wos-stinger--${stinger.style}` : ''}`} style={{ '--wos-st-k': k }}>
          <div className="wos-stinger-panel wos-stinger-panel--a" style={{ background: stinger ? `linear-gradient(90deg, ${stinger.color1}, ${stinger.color2})` : 'linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)), var(--wos-brand, var(--brand)) 60%, var(--wos-brand-light, var(--brand-light)))' }} />
          <div className="wos-stinger-panel wos-stinger-panel--b" style={{ background: '#060606', left: '-5%', right: '-5%', top: '-10%', bottom: '-10%', clipPath: 'inset(0 8% 0 8%)' }} />
          <div className="wos-stinger-logo" style={{ flexDirection: 'column', gap: 18 }}>
            <img src={logoSrc} alt="" style={{ height: '22vh', objectFit: 'contain', filter: 'drop-shadow(0 0 30px rgba(0,0,0,0.6))' }} onError={(e) => { e.target.style.display = 'none' }} />
            {stinger?.text && <div className="wos-display" style={{ color: '#fff', fontSize: 64, letterSpacing: 4, textShadow: '0 4px 20px rgba(0,0,0,.6)' }}>{stinger.text}</div>}
          </div>
        </div>
      )}
    </>
  )
}
