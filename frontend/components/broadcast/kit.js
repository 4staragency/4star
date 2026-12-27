import { brandName } from '../../lib/brand'
// 2026-12-14 görsel yenileme — tam ekran sahnelerin ortak parçaları (kullanıcının
// verdiği büyük turnuva yayın referanslarına göre): iki renkli büyük başlık,
// "AŞAMA GÜN | MAÇ x/y" etiketi, "LIVE STATS WITH <sponsor>", köşe logoları,
// oyuncu fotoğrafı, takım kısaltması.
// Telif: oyun/etkinlik logoları KOPYALANMAZ — köşelerde organizasyon logosu ve
// organizasyonun kendi sponsorları gösterilir.
import { SponsorPlate } from './Sponsor'

const API_URL = (typeof window !== 'undefined' && window.__APP_API_URL) || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5100'

export const imgUrl = (src) => (src ? (src.startsWith('/uploads') ? `${API_URL}${src}` : src) : '')

// Takımın yayında görünen kısa adı: kısaltma varsa o, yoksa adın kendisi.
export const teamShort = (t) => (t?.tag || t?.teamName || '').trim()

export function stageLine(data) {
  return [data?.stageName, data?.dayLabel].filter(Boolean).join(' ').toUpperCase()
}

// Sahne yerleşimine uyan ilk aktif sponsor; yoksa ilk sponsor.
export function sponsorFor(data, placement) {
  const list = data?.sponsors || []
  return list.find((s) => (s.placementsJson || []).includes(placement)) || list[0] || null
}

export function BrandMark({ data, height = 74 }) {
  const logo = data?.theme?.logoUrl ? imgUrl(data.theme.logoUrl) : '/brand/logo-512.png'
  return <img src={logo} alt="" style={{ height, objectFit: 'contain', display: 'block' }} onError={(e) => { e.target.style.visibility = 'hidden' }} />
}

// Sağ üst: turnuva adı (etkinlik logosunun yerine — başkasının logosu kullanılmaz).
export function EventMark({ data, width = 300 }) {
  return (
    <div style={{ width, textAlign: 'right' }}>
      <div className="wos-display" style={{ fontSize: 30, color: '#fff' }}>{(data?.tournamentName || brandName()).toUpperCase()}</div>
    </div>
  )
}

export function MatchChip({ data, size = 30 }) {
  const stage = stageLine(data)
  return (
    <div style={{ display: 'inline-flex', alignItems: 'stretch', boxShadow: '0 4px 18px rgba(0,0,0,0.45)' }}>
      {stage && <span className="wos-display wos-chip-red" style={{ fontSize: size, padding: `${size * 0.18}px ${size * 0.35}px` }}>{stage}</span>}
      <span className="wos-display wos-chip-white" style={{ fontSize: size, padding: `${size * 0.18}px ${size * 0.35}px` }}>
        {tx('MAÇ')} {data?.matchNo ?? '—'} / {data?.totalMatches ?? '—'}
      </span>
    </div>
  )
}

export function LiveStatsWith({ data, placement = 'live-stats', size = 30 }) {
  const s = sponsorFor(data, placement)
  if (!s) return null
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
      <span className="wos-display" style={{ fontSize: size, color: '#fff' }}>{tx('CANLI İSTATİSTİK')}</span>
      <SponsorPlate s={s} w={size * 4.4} h={size * 1.4} />
    </div>
  )
}

// Büyük iki renkli başlık + altında etiket satırı; köşelerde logolar.
export function SceneHeader({ data, white, red, align = 'center', titleSize = 118, showLiveStats = true, top = 40 }) {
  return (
    <>
      <div style={{ position: 'absolute', left: 60, top: top - 8 }}><BrandMark data={data} height={90} /></div>
      <div style={{ position: 'absolute', right: 60, top }}><EventMark data={data} /></div>
      <div style={{ position: 'absolute', top: top + 4, left: align === 'center' ? 0 : 'auto', right: align === 'center' ? 0 : 60, textAlign: align === 'center' ? 'center' : 'right' }}>
        <h1 className="wos-display" style={{ fontSize: titleSize, margin: 0, color: '#fff', textShadow: '0 6px 24px rgba(0,0,0,0.5)' }}>
          {txHead(white)} <span style={{ color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{txHead(red)}</span>
        </h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 24, justifyContent: align === 'center' ? 'center' : 'flex-end', marginTop: 14 }}>
          <MatchChip data={data} />
          {showLiveStats && <LiveStatsWith data={data} />}
        </div>
      </div>
    </>
  )
}

// Oyuncu fotoğrafı; yoksa nötr siluet (layout kırılmaz).
export function PlayerPhoto({ src, size = 160, style = {} }) {
  const url = imgUrl(src)
  if (url) {
    return <img src={url} alt="" style={{ width: size, height: size * 1.15, objectFit: 'cover', objectPosition: 'top center', display: 'block', ...style }} onError={(e) => { e.target.style.visibility = 'hidden' }} />
  }
  return (
    <svg width={size} height={size * 1.15} viewBox="0 0 100 115" style={{ display: 'block', ...style }}>
      <defs><linearGradient id="wossil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3F3E3D" /><stop offset="1" stopColor="#15151B" /></linearGradient></defs>
      <circle cx="50" cy="38" r="22" fill="url(#wossil)" />
      <path d="M8 115 C10 80 30 66 50 66 C70 66 90 80 92 115 Z" fill="url(#wossil)" />
    </svg>
  )
}

// Sıra değişim oku (▲ yükseldi, ▼ düştü, — aynı).
export function Movement({ value, size = 22 }) {
  if (value > 0) return <span className="wos-move-up" style={{ fontSize: size, lineHeight: 1 }}>▲</span>
  if (value < 0) return <span className="wos-move-down" style={{ fontSize: size, lineHeight: 1 }}>▼</span>
  return <span className="wos-move-same" style={{ fontSize: size, lineHeight: 1 }}>—</span>
}

// Sayfalı tablolar için: 8'erli sayfalar, `?page=` ile sabitlenebilir, yoksa döner.
import { useEffect, useState } from 'react'
import { tx, txHead } from './i18n'
export function usePager(total, perPage = 8, seconds = 10, fixedPage = null) {
  const pages = Math.max(1, Math.ceil(total / perPage))
  const [page, setPage] = useState(0)
  useEffect(() => {
    if (fixedPage != null || pages < 2) return
    const t = setInterval(() => setPage((p) => (p + 1) % pages), seconds * 1000)
    return () => clearInterval(t)
  }, [pages, seconds, fixedPage])
  const current = fixedPage != null ? Math.min(Math.max(0, fixedPage), pages - 1) : page % pages
  return { page: current, pages, from: current * perPage, to: current * perPage + perPage }
}
