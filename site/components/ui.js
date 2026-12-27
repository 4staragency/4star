import { useRef, useState } from 'react'
import Link from 'next/link'
import { Star, ImagePlus, Loader2, X } from 'lucide-react'
import { uploadImage } from '../lib/api'
import { ROLE_LABELS } from '../lib/labels'

const initials = (s) => String(s || '?').replace(/[^A-Za-zÇĞİÖŞÜçğıöşü0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toLocaleUpperCase('tr') || '?'

// pageKey verilirse panelde (Site içerikleri → Sayfa metinleri) girilen başlıklar varsayılanın yerine geçer
export function PageHead({ kicker: k0, title: t0, lead: l0, crumbs, pageKey, content }) {
  const o = (pageKey && content?.pageTexts?.[pageKey]) || {}
  const kicker = o.kicker || k0
  const title = o.title || t0
  const lead = o.lead || l0
  return (
    <section className="page-head">
      <div className="wrap">
        {crumbs ? <div className="crumbs">{crumbs.map((c, i) => <span key={i}>{i ? ' / ' : ''}{c.href ? <Link href={c.href}>{c.label}</Link> : c.label}</span>)}</div> : null}
        {kicker ? <div className="kicker">{kicker}</div> : null}
        <h1>{title}</h1>
        {lead ? <p className="lead">{lead}</p> : null}
      </div>
    </section>
  )
}

export function TeamLogo({ team, size }) {
  const st = size ? { width: size, height: size } : undefined
  return team?.logoUrl
    ? <img className="team-logo" src={team.logoUrl} alt={`${team.name} logosu`} style={st} loading="lazy" />
    : <div className="team-logo-ph" style={st}>{team?.tag || initials(team?.name)}</div>
}

// Mavi tik: 4STAR resmi takımı (yalnız panelden verilir)
export function VerifiedBadge({ size = 18, title = '4STAR resmi takımı' }) {
  return (
    <svg className="verified" width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={title}>
      <title>{title}</title>
      <path fill="#1D9BF0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" />
      <path fill="#fff" d="M10.54 16.2 6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36z" />
    </svg>
  )
}

export function TeamCard({ team }) {
  return (
    <Link href={`/takimlar/${team.slug}`} className={`card card-hover team-card reveal${team.verified ? ' is-verified' : ''}`}>
      {team.featured ? <Star className="featured-star" size={18} fill="currentColor" aria-label="Öne çıkan takım" /> : null}
      <TeamLogo team={team} />
      <div>
        <h3>{team.name}{team.verified ? <> <VerifiedBadge size={17} /></> : null}</h3>
        {team.tag ? <div className="tag">{team.tag}</div> : null}
      </div>
      <div className="meta">{[team.city, team.playerCount ? `${team.playerCount} oyuncu` : null].filter(Boolean).join(' · ')}</div>
    </Link>
  )
}

export function PlayerAvatar({ player }) {
  return player?.photoUrl
    ? <img className="avatar" src={player.photoUrl} alt="" loading="lazy" />
    : <div className="avatar-ph">{initials(player?.nickname)}</div>
}

export function PlayerCard({ player, team }) {
  return (
    <div className="card player-card reveal">
      <PlayerAvatar player={player} />
      <div style={{ minWidth: 0 }}>
        <b>{player.nickname}</b>
        <span>{[player.role ? ROLE_LABELS[player.role] : null, player.isSubstitute ? 'Yedek' : null].filter(Boolean).join(' · ') || 'Oyuncu'}</span>
        {team ? <span style={{ display: 'block' }}><Link href={`/takimlar/${team.slug}`} style={{ color: 'var(--gold-light)' }}>{team.name}</Link></span> : null}
      </div>
    </div>
  )
}

export function SponsorLogo({ sponsor, className = '' }) {
  return sponsor.logoUrl
    ? <img src={sponsor.logoUrl} alt={sponsor.name} className={className} loading="lazy" />
    : <span className="sponsor-name-ph">{sponsor.name}</span>
}

export function Empty({ children, action }) {
  return (
    <div className="card empty">
      <img src="/brand/logo-192.png" alt="" />
      <div>{children}</div>
      {action || null}
    </div>
  )
}

export function Field({ label, required, hint, error, children }) {
  return (
    <div className="field">
      {label ? <label>{label}{required ? <span className="req">*</span> : null}</label> : null}
      {children}
      {error ? <span className="err">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  )
}

export function ImageInput({ value, onChange, label = 'Görsel seç', small = false }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = async (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setBusy(true); setErr('')
    try { onChange(await uploadImage(f)) } catch (x) { setErr(x.message) }
    setBusy(false)
  }
  return (
    <div>
      <div className={`upload${small ? ' sm' : ''}`}>
        <div className="prev">{value ? <img src={value} alt="" /> : busy ? <Loader2 className="spin" size={20} /> : <ImagePlus size={small ? 18 : 24} color="var(--gold)" />}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => ref.current?.click()} disabled={busy}>{busy ? 'Yükleniyor' : value ? 'Değiştir' : label}</button>
          {value ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(null)} aria-label="Görseli kaldır"><X size={14} /></button> : null}
        </div>
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
      </div>
      {err ? <span className="err" style={{ display: 'block', marginTop: 6, fontSize: '0.82rem', color: 'var(--err)' }}>{err}</span> : null}
    </div>
  )
}

export function CtaBand({ title, text, href, label }) {
  return (
    <section className="section-tight">
      <div className="wrap">
        <div className="card cta-band reveal">
          <div>
            <h2>{title}</h2>
            {text ? <p>{text}</p> : null}
          </div>
          <Link href={href} className="btn btn-gold">{label}</Link>
        </div>
      </div>
    </section>
  )
}
