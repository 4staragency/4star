import { brandName } from '../../../lib/brand'
import { useState, useEffect } from 'react'
import BroadcastCanvas from '../BroadcastCanvas'
import TeamLogo from '../TeamLogo'
import CountryFlag from '../CountryFlag'
import NoData from '../NoData'
import CountdownTimer from '../CountdownTimer'
import broadcastApi from '../../../lib/broadcastApi'
import { BrandMark, EventMark, PlayerPhoto, teamShort, imgUrl } from '../kit'
import { SponsorSpot } from '../Sponsor'
import { tx, txHead } from '../i18n'

// 2026-12-21 (B2-B4) — yeni tam ekran sahneler:
//   sampiyon  Turnuva şampiyonu: genel sıralamanın 1.'si (smash point şampiyonu varsa o),
//             toplam puan / galibiyet / eleme / maç, maç maç yolculuk, takımın MVP'si, ödül.
//   ara       Maç arası: sıradaki maç (harita, saat, fotoğraf), geri sayım, genel sıralama ilk 8, sponsor.
//   kapanis   Yayın kapanışı: teşekkür, genel sıralama ilk 5, sıradaki maçlar, sosyal hesaplar, sponsorlar.
// Yazılar paneldeki "Görünüm → Yeni ekranlar"dan (payload `extraScreens`); boşsa varsayılan.
// Sunucuya hiçbir şey YAZMAZ; yalnız token ile sıralama/MVP okur.
// Kırmızı/siyah/beyaz yayın teması; vurgu altın (#F6C400) yalnız şampiyonda.

const GOLD = '#F6C400'
const RED = 'var(--wos-brand, var(--brand))'

function useRanking(tournamentId, token) {
  const [r, setR] = useState(null)
  useEffect(() => {
    if (!tournamentId || !token) return undefined
    let off = false
    const load = () => broadcastApi.get(`/broadcast/tournaments/${tournamentId}/ranking?token=${token}`).then((x) => { if (!off) setR(x.data) }).catch(() => {})
    load()
    const t = setInterval(load, 20000)
    return () => { off = true; clearInterval(t) }
  }, [tournamentId, token])
  return r
}

function useMvp(tournamentId, token) {
  const [m, setM] = useState(null)
  useEffect(() => {
    if (!tournamentId || !token) return undefined
    broadcastApi.get(`/broadcast/tournaments/${tournamentId}/mvp?token=${token}&limit=20`).then((x) => setM(x.data)).catch(() => {})
    return undefined
  }, [tournamentId, token])
  return m
}

// Kesinleşmemiş maçlar arasında sıradaki (önce bu maç başlamadıysa bu, sonra numaraca sonraki)
export function upcomingMatches(data, limit = 6) {
  const list = (data?.schedule || []).filter((m) => m.status === 'PENDING' || m.status === 'LIVE')
  return list.filter((m) => m.matchNo >= (data?.status === 'PENDING' ? data.matchNo : (data?.matchNo || 0) + 1)).slice(0, limit)
}
const timeOf = (d) => (d ? new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '')
const dayOf = (d) => (d ? new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '')
const mapPhoto = (data, mapName) => {
  if (!mapName) return null
  const imgs = data?.mapImages || {}
  const low = mapName.replace(/[İIı]/g, 'i').toLowerCase()
  const k = Object.keys(imgs).find((x) => x.replace(/[İIı]/g, 'i').toLowerCase() === low)
  return k ? imgs[k] : null
}

function Corners({ data }) {
  return (
    <>
      <div style={{ position: 'absolute', left: 60, top: 32 }}><BrandMark data={data} height={84} /></div>
      <div style={{ position: 'absolute', right: 60, top: 40 }}><EventMark data={data} /></div>
    </>
  )
}

function Title({ white, red, top = 40, size = 112, color = RED }) {
  return (
    <h1 className="wos-display" style={{ position: 'absolute', left: 0, right: 0, top, margin: 0, textAlign: 'center', fontSize: size, color: '#fff', textShadow: '0 6px 24px rgba(0,0,0,0.5)' }}>
      {txHead(white)} {red ? <span style={{ color }}>{txHead(red)}</span> : null}
    </h1>
  )
}

function Footer() {
  return (
    <div style={{ position: 'absolute', left: 80, right: 80, bottom: 40, display: 'flex', alignItems: 'center', gap: 30 }}>
      <span className="wos-display" style={{ fontSize: 28, color: '#fff' }}>{new Date().getFullYear()}</span>
      <span style={{ flex: 1 }} />
      <span className="wos-display" style={{ fontSize: 28, color: '#fff', letterSpacing: '0.12em' }} lang="en">{brandName()}</span>
      <span style={{ width: 480, height: 2, background: 'rgba(255,255,255,0.8)' }} />
    </div>
  )
}

// ─────────────────────────────── ŞAMPİYON ───────────────────────────────
export function ChampionScene({ data, tournamentId, token, follow }) {
  const rank = useRanking(tournamentId, token)
  const mvp = useMvp(tournamentId, token)
  if (!data || !rank) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const list = rank.ranking || []
  const smash = data.smashPoint?.champion
  const champ = (smash && list.find((t) => t.teamId === smash.teamId)) || list[0]
  const cfg = data.extraScreens?.champion || {}
  if (!champ) {
    return (
      <BroadcastCanvas fullScene>
        <div className="wos-stage-bg--dark" />
        <Corners data={data} />
        <Title white="TURNUVA" red="ŞAMPİYONU" color={GOLD} />
        <NoData label={tx('Henüz kesinleşmiş maç yok')} />
      </BroadcastCanvas>
    )
  }
  const finalized = (rank.matchNos || []).length
  const total = data.totalMatches || finalized
  const unfinished = !smash && finalized < total
  const star = (mvp?.players || []).find((p) => p.teamId === champ.teamId)
  const journey = Object.entries(champ.matchDetail || {}).map(([no, d]) => ({ no: Number(no), ...d })).sort((a, b) => a.no - b.no)
  const prize = cfg.prizeText || data.prizePool || ''
  const title = cfg.title || ''

  // 2026-12-22 v3 (kullanıcı: "yapay ve çocukça, daha profesyonel"): konfeti/parıltı/zıplayan kupa yok.
  // Sinematik düzen: arkada büyük soluk logo, tek ince altın halka çizilir, logo netleşir, yazılar maskeyle
  // açılır, istatistikler ince ayraçlı tek satır. Sürekli efekt yalnız arka logonun çok yavaş kayması.
  // Her öğenin durağan hâli son hâlidir (?noanim=1 ile düzgün durur).
  const longName = champ.teamName.length > 14
  const meta = [(data.tournamentName || '').toLocaleUpperCase('tr'), data.stageName ? data.stageName.toLocaleUpperCase('tr') : ''].filter(Boolean).join('  ·  ')
  return (
    <BroadcastCanvas fullScene>
      <div className="wos-no-enter" style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#050505' }}>
        <div className="wos-cp-bglogo" aria-hidden><TeamLogo logo={champ.logo} name={champ.teamName} size={1150} /></div>
        <div className="wos-cp-vignette" aria-hidden />
        <div className="wos-cp-spot" aria-hidden />
        <div className="wos-cp-sweep" aria-hidden />

        <div className="wos-cp-fade" style={{ animationDelay: '2.4s' }}><Corners data={data} /></div>

        {/* Logo: tek ince altın halka çizilir, logo bulanıktan netleşir */}
        <div style={{ position: 'absolute', left: 130, top: 215, width: 580, height: 580 }}>
          <svg className="wos-cp-rings" viewBox="0 0 580 580" width="580" height="580" aria-hidden style={{ position: 'absolute', inset: 0, overflow: 'visible' }}>
            <defs>
              <linearGradient id="woscpgold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#F3DE9A" /><stop offset="0.5" stopColor="#C9A13B" /><stop offset="1" stopColor="#6E561A" />
              </linearGradient>
            </defs>
            <circle className="wos-cp-ring" cx="290" cy="290" r="282" fill="none" stroke="url(#woscpgold)" strokeWidth="2" pathLength="1" />
            <circle className="wos-cp-ring wos-cp-ring--in" cx="290" cy="290" r="250" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="1" pathLength="1" />
          </svg>
          <div className="wos-cp-disc" style={{ position: 'absolute', inset: 40, borderRadius: '50%', background: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.07) 0%, rgba(0,0,0,0.55) 70%)' }} />
          <div className="wos-cp-logo" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <TeamLogo logo={champ.logo} name={champ.teamName} size={360} />
          </div>
          <div className="wos-cp-floor" aria-hidden />
        </div>

        {/* Sağ sütun */}
        <div style={{ position: 'absolute', left: 790, right: 120, top: 236 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <span className="wos-cp-bar" />
            <span className="wos-display wos-cp-eyebrow" style={{ fontSize: 34, letterSpacing: '0.32em', paddingTop: 6 }}>
              {title ? title : `${txHead('TURNUVA')} ${txHead('ŞAMPİYONU')}`}
            </span>
          </div>
          <div style={{ overflow: 'hidden', marginTop: 6, paddingTop: 16 }}>
            <div className="wos-display wos-cp-name" style={{ fontSize: longName ? 112 : 150, color: '#fff', lineHeight: 0.95, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', position: 'relative' }}>
              {champ.teamName}
              <span className="wos-cp-glint" aria-hidden />
            </div>
          </div>
          <div className="wos-cp-fade" style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 18, animationDelay: '1.5s' }}>
            <CountryFlag countryCode={champ.countryCode} size={32} showCode />
            {meta ? <span className="wos-display" style={{ fontSize: 26, color: 'rgba(255,255,255,0.72)', letterSpacing: '0.14em' }}>{meta}</span> : null}
            {smash && <span className="wos-display" style={{ fontSize: 22, color: '#E9CD7A', border: '1px solid rgba(233,205,122,0.6)', padding: '3px 12px 0', letterSpacing: '0.14em' }}>{tx('SMASH POINT')}</span>}
          </div>
          <div className="wos-cp-hair" style={{ marginTop: 34 }} />
          <div style={{ display: 'flex', marginTop: 26 }}>
            <Big label={tx('TOPLAM PUAN')} value={champ.totalPoints} gold i={0} />
            <Big label={tx('GALİBİYET')} value={champ.wins ?? 0} i={1} />
            <Big label={tx('TOPLAM ELEME')} value={champ.kills ?? 0} i={2} />
            <Big label={tx('MAÇ')} value={champ.matchesPlayed ?? journey.length} i={3} />
          </div>
          {prize ? (
            <div className="wos-cp-prize" style={{ marginTop: 30, display: 'flex', alignItems: 'baseline', gap: 18 }}>
              <span className="wos-display" style={{ fontSize: 20, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.28em' }}>{tx('ÖDÜL')}</span>
              <span className="wos-display wos-cp-goldtext" style={{ fontSize: 44, letterSpacing: '0.04em' }}>{prize}</span>
            </div>
          ) : null}
        </div>

        {/* Şampiyonluk yolu */}
        <div style={{ position: 'absolute', left: 130, right: star ? 590 : 130, top: 846 }}>
          <div className="wos-cp-fade" style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12, animationDelay: '2.3s' }}>
            <span className="wos-display" style={{ fontSize: 20, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.28em' }}>{tx('ŞAMPİYONLUK YOLU')}</span>
            <span className="wos-cp-track" />
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {journey.slice(-10).map((m, k) => {
              const win = m.placement === 1
              return (
                <div key={m.no} className="wos-cp-step" style={{ '--i': k, flex: 1, minWidth: 0, background: win ? 'linear-gradient(180deg, rgba(201,161,59,0.22) 0%, rgba(201,161,59,0.05) 100%)' : 'rgba(255,255,255,0.035)', borderTop: `2px solid ${win ? '#D9B85C' : 'rgba(255,255,255,0.18)'}`, padding: '8px 10px 9px', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="wos-display" style={{ fontSize: 17, color: 'rgba(255,255,255,0.5)', letterSpacing: '0.12em' }}>{tx('MAÇ')} {m.no}</div>
                    <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.6)', whiteSpace: 'nowrap' }}>{m.totalPoints} P · {m.kills} K</div>
                  </div>
                  <div className={`wos-display${win ? ' wos-cp-goldtext' : ''}`} style={{ fontSize: 40, lineHeight: 1, color: win ? undefined : '#fff' }}>#{m.placement ?? '-'}</div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Takımın MVP'si */}
        {star && (
          <div className="wos-cp-mvp" style={{ position: 'absolute', right: 120, top: 830, width: 430, height: 140, background: 'linear-gradient(110deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0.02) 100%)', border: '1px solid rgba(255,255,255,0.10)', borderTop: '2px solid #D9B85C', overflow: 'hidden' }}>
            <div className="wos-cp-mvp-photo" style={{ position: 'absolute', right: 0, bottom: 0 }}><PlayerPhoto src={star.photo} size={136} /></div>
            <div style={{ position: 'absolute', left: 22, top: 16, right: 150 }}>
              <div className="wos-display" style={{ fontSize: 18, color: '#E9CD7A', letterSpacing: '0.26em' }}>{tx('TAKIMIN MVP')}</div>
              <div className="wos-display" style={{ fontSize: 46, color: '#fff', lineHeight: 1.05, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{star.nickname}</div>
              <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.7)', whiteSpace: 'nowrap' }}>{star.kills} {tx('TOPLAM ELEME')}  ·  {Math.round(star.damage || 0)} {tx('HASAR')}</div>
            </div>
          </div>
        )}

        {unfinished && follow === 'preview' && (
          <div style={{ position: 'absolute', left: 0, right: 0, top: 150, display: 'flex', justifyContent: 'center' }}>
            <span className="wos-display" style={{ fontSize: 24, background: GOLD, color: '#0A0A0A', padding: '6px 20px 2px' }}>
              DİKKAT: TURNUVA BİTMEDİ · {finalized}/{total} MAÇ KESİNLEŞTİ · BU YAZI YAYINDA GÖRÜNMEZ
            </span>
          </div>
        )}
        <div className="wos-cp-fade" style={{ animationDelay: '2.4s' }}><Footer /></div>
      </div>
    </BroadcastCanvas>
  )
}

// Sayı 0'dan hedefe sayarak dolar (animasyon kapalıysa doğrudan son değer). Yalnız görünüm; veri değişmez.
function useCountUp(target, delayMs, durMs = 1100) {
  const n = Number(target)
  const numeric = target !== null && target !== '' && Number.isFinite(n)
  const [v, setV] = useState(numeric ? 0 : target)
  useEffect(() => {
    if (!numeric) { setV(target); return undefined }
    if (typeof document !== 'undefined' && document.querySelector('.wos-noanim')) { setV(n); return undefined }
    let raf = 0
    let start = 0
    const t = setTimeout(() => {
      const step = (ts) => {
        if (!start) start = ts
        const p = Math.min(1, (ts - start) / durMs)
        setV(Math.round(n * (1 - Math.pow(1 - p, 4))))
        if (p < 1) raf = requestAnimationFrame(step)
      }
      raf = requestAnimationFrame(step)
    }, delayMs)
    return () => { clearTimeout(t); cancelAnimationFrame(raf) }
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps
  return v
}

// İstatistik: kutu yok; ince dikey ayraçlı sütun, büyük sayı + küçük harf aralıklı etiket
function Big({ label, value, gold, i = 0 }) {
  const shown = useCountUp(value, 1800 + i * 120)
  return (
    <div className="wos-cp-stat" style={{ '--i': i, flex: 1, minWidth: 0, paddingLeft: i ? 28 : 0, borderLeft: i ? '1px solid rgba(255,255,255,0.14)' : 'none' }}>
      <div className={`wos-display${gold ? ' wos-cp-goldtext' : ''}`} style={{ fontSize: 88, lineHeight: 0.95, color: gold ? undefined : '#fff', paddingTop: 6 }}>{shown}</div>
      <div className="wos-display" style={{ fontSize: 19, color: 'rgba(255,255,255,0.55)', letterSpacing: '0.24em', marginTop: 6 }}>{label}</div>
    </div>
  )
}

// ─────────────────────────────── MAÇ ARASI ───────────────────────────────
export function IntermissionScene({ data, tournamentId, token }) {
  const rank = useRanking(tournamentId, token)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const cfg = data.extraScreens?.intermission || {}
  const next = upcomingMatches(data, 1)[0] || null
  const photo = next ? mapPhoto(data, next.mapName) : null
  const ends = data.liveState?.countdownEndsAt
  const counting = ends && new Date(ends).getTime() > Date.now()
  const top = (rank?.ranking || []).slice(0, 8)
  const sponsors = (data.sponsors || []).filter((s) => (s.placementsJson || []).some((p) => ['ranking', 'live-stats', 'starting'].includes(p)))
  const list = sponsors.length ? sponsors : (data.sponsors || [])

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg" />
      <Corners data={data} />
      {cfg.title
        ? <h1 className="wos-display" style={{ position: 'absolute', left: 0, right: 0, top: 40, margin: 0, textAlign: 'center', fontSize: 112, color: '#fff' }}>{cfg.title}</h1>
        : <Title white="MAÇ" red="ARASI" />}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 172, textAlign: 'center', fontSize: 30, color: '#ddd' }}>
        {cfg.message || tx('Kısa bir aradayız, sıradaki maç birazdan başlıyor')}
      </div>

      {/* Sol: sıradaki maç + sayaç */}
      <div className="wos-int-card" style={{ position: 'absolute', left: 120, top: 260, width: 760, height: 600, background: '#0B0B0F', overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
        {photo ? <img src={imgUrl(photo)} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', maxWidth: 'none', opacity: 0.55 }} /> : null}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(0,0,0,0.25) 0%, rgba(0,0,0,0.85) 70%)' }} />
        <div className="wos-display" style={{ position: 'absolute', left: 0, top: 0, background: RED, color: '#fff', fontSize: 32, padding: '8px 22px' }}>{tx('SIRADAKİ MAÇ')}</div>
        {next ? (
          <div style={{ position: 'absolute', left: 36, right: 36, top: 110 }}>
            <div className="wos-display" style={{ fontSize: 150, color: '#fff', lineHeight: 0.9 }}>{tx('MAÇ')} {next.matchNo}</div>
            <div className="wos-display" style={{ fontSize: 72, color: RED, lineHeight: 1, marginTop: 8 }}>{(next.mapName || tx('Harita belirlenmedi')).toLocaleUpperCase('tr')}</div>
            <div style={{ fontSize: 28, color: '#ddd', marginTop: 10 }}>
              {[next.dayLabel, next.stageName, next.scheduledAt ? `${dayOf(next.scheduledAt)} ${timeOf(next.scheduledAt)}` : null].filter(Boolean).join(' · ')}
            </div>
          </div>
        ) : (
          <div className="wos-display" style={{ position: 'absolute', left: 36, top: 120, fontSize: 64, color: '#fff' }}>{tx('Birazdan')}</div>
        )}
        <div style={{ position: 'absolute', left: 36, right: 36, bottom: 30, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div>
            <div className="wos-display" style={{ fontSize: 26, color: '#bbb' }}>{counting ? tx('BAŞLAMASINA') : tx('YAYIN BİRAZDAN DEVAM EDECEK')}</div>
            {counting ? <CountdownTimer endsAt={ends} fontSize={120} /> : null}
          </div>
        </div>
      </div>

      {/* Sağ: genel sıralama ilk 8 */}
      <div style={{ position: 'absolute', left: 920, right: 120, top: 260 }}>
        <div className="wos-thead wos-display" style={{ height: 50, display: 'flex', alignItems: 'center', padding: '0 18px', fontSize: 30 }}>{tx('GENEL SIRALAMA')}</div>
        {top.length ? top.map((t) => (
          <div key={t.teamId} className="wos-trow" style={{ height: 62, display: 'grid', gridTemplateColumns: '70px 56px 1fr 120px', alignItems: 'center', padding: '0 18px', gap: 10 }}>
            <span className="wos-display" style={{ fontSize: 40, color: '#fff' }}>#{t.rank}</span>
            <TeamLogo logo={t.logo} name={t.teamName} size={44} />
            <span className="wos-display" style={{ fontSize: 36, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{teamShort(t)}</span>
            <span className="wos-display" style={{ fontSize: 40, color: '#fff', textAlign: 'right' }}>{t.totalPoints}</span>
          </div>
        )) : <div style={{ padding: 20, color: '#bbb', fontSize: 24 }}>{tx('Henüz kesinleşmiş maç yok')}</div>}
      </div>

      {list.length ? (
        <div style={{ position: 'absolute', right: 120, bottom: 96 }}>
          <SponsorSpot list={list} w={330} h={96} seconds={8} token={token} label={tx('SPONSORUMUZ')} />
        </div>
      ) : null}
      <Footer />
    </BroadcastCanvas>
  )
}

// ─────────────────────────────── KAPANIŞ ───────────────────────────────
export function ClosingScene({ data, tournamentId, token }) {
  const rank = useRanking(tournamentId, token)
  if (!data) return <BroadcastCanvas fullScene><NoData /></BroadcastCanvas>
  const cfg = data.extraScreens?.closing || {}
  const top = (rank?.ranking || []).slice(0, 5)
  const next = upcomingMatches(data, 6)
  const socials = data.startingScreen?.socials || []
  const sponsors = data.sponsors || []

  return (
    <BroadcastCanvas fullScene>
      <div className="wos-stage-bg--dark" />
      <Corners data={data} />
      {cfg.title
        ? <h1 className="wos-display" style={{ position: 'absolute', left: 0, right: 0, top: 40, margin: 0, textAlign: 'center', fontSize: 104, color: '#fff' }}>{cfg.title}</h1>
        : <Title white="İZLEDİĞİNİZ İÇİN" red="TEŞEKKÜRLER" size={96} />}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 162, textAlign: 'center', fontSize: 30, color: '#ddd' }}>
        {cfg.message || tx('Bir sonraki yayında görüşmek üzere')}
      </div>

      {/* Sol: günün sonucu */}
      <div style={{ position: 'absolute', left: 120, top: 250, width: 820 }}>
        <div className="wos-thead wos-display" style={{ height: 50, display: 'flex', alignItems: 'center', padding: '0 18px', fontSize: 30 }}>{tx('GENEL SIRALAMA')} · {tx('İLK 5')}</div>
        {top.length ? top.map((t, i) => (
          <div key={t.teamId} className="wos-trow" style={{ height: i === 0 ? 96 : 70, display: 'grid', gridTemplateColumns: '84px 70px 1fr 140px', alignItems: 'center', padding: '0 18px', gap: 12, background: i === 0 ? 'linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)) 0%, var(--wos-brand-dark, var(--brand-dark)) 100%)' : undefined }}>
            <span className="wos-display" style={{ fontSize: i === 0 ? 60 : 44, color: '#fff' }}>#{t.rank}</span>
            <TeamLogo logo={t.logo} name={t.teamName} size={i === 0 ? 64 : 48} />
            <span className="wos-display" style={{ fontSize: i === 0 ? 52 : 40, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.teamName}</span>
            <span className="wos-display" style={{ fontSize: i === 0 ? 56 : 42, color: '#fff', textAlign: 'right' }}>{t.totalPoints} P</span>
          </div>
        )) : <div style={{ padding: 20, color: '#bbb', fontSize: 24 }}>{tx('Henüz kesinleşmiş maç yok')}</div>}
      </div>

      {/* Sağ: sıradaki yayın */}
      <div style={{ position: 'absolute', left: 990, right: 120, top: 250 }}>
        <div className="wos-display" style={{ background: RED, color: '#fff', fontSize: 30, padding: '8px 18px', display: 'inline-block' }}>{tx('SIRADAKİ YAYIN')}</div>
        {cfg.nextText ? <div className="wos-display" style={{ fontSize: 64, color: '#fff', marginTop: 12 }}>{cfg.nextText}</div> : null}
        <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
          {next.length ? next.map((m) => (
            <div key={m.matchNo} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 170px', alignItems: 'center', background: 'rgba(255,255,255,0.07)', borderLeft: `4px solid ${RED}`, padding: '8px 14px' }}>
              <span className="wos-display" style={{ fontSize: 32, color: '#fff' }}>{tx('MAÇ')} {m.matchNo}</span>
              <span className="wos-display" style={{ fontSize: 32, color: '#ddd' }}>{(m.mapName || '—').toLocaleUpperCase('tr')}</span>
              <span style={{ fontSize: 20, color: '#bbb', textAlign: 'right' }}>{m.scheduledAt ? `${dayOf(m.scheduledAt)} ${timeOf(m.scheduledAt)}` : (m.dayLabel || '')}</span>
            </div>
          )) : (!cfg.nextText ? <div style={{ fontSize: 24, color: '#bbb' }}>{tx('Program yakında açıklanacak')}</div> : null)}
        </div>
        {socials.length ? (
          <div style={{ marginTop: 26, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {socials.map((s) => (
              <span key={s.platform + s.handle} style={{ display: 'inline-flex', alignItems: 'stretch', fontSize: 22 }}>
                <span className="wos-display" style={{ background: '#fff', color: '#0A0A0A', padding: '4px 10px', display: 'flex', alignItems: 'center' }}>{s.platform}</span>
                <span style={{ background: 'rgba(0,0,0,0.6)', color: '#fff', padding: '4px 12px', border: '1px solid rgba(255,255,255,0.3)' }}>{s.handle}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {sponsors.length ? (
        <div style={{ position: 'absolute', left: 120, right: 120, bottom: 96, display: 'flex', alignItems: 'center', gap: 16 }}>
          <span className="wos-display" style={{ fontSize: 26, color: '#fff', whiteSpace: 'nowrap' }}>{tx('DESTEKLERİ İÇİN TEŞEKKÜRLER')}</span>
          <span style={{ flex: 1, display: 'flex', gap: 12, overflow: 'hidden' }}>
            {sponsors.slice(0, 6).map((s) => <SponsorSpot key={s.id} list={[s]} w={190} h={74} token={token} slogan={false} />)}
          </span>
        </div>
      ) : null}
      <Footer />
    </BroadcastCanvas>
  )
}

// ─────────────────────────── YORUMCU İSİM BANDI (B5) ───────────────────────────
// Canlı maç ekranının "caster" katmanı. Yalnız listede `on` olan yorumcular; en fazla 2'si yan yana.
// void: sol altta sponsor / sağ altta kamera açıksa bant onların üstüne çıkar (çakışmasın).
export function CasterBand({ data, avoid = {} }) {
  const cfg = data?.extraScreens || {}
  const list = (cfg.casters || []).filter((c) => c.on !== false).slice(0, 2)
  if (!list.length) return null
  const right = cfg.casterSide === 'right'
  return (
    <div data-wos-caster style={{ position: 'absolute', bottom: (right ? avoid.camera : avoid.sponsor) ? 240 : 40, [right ? 'right' : 'left']: 60, display: 'flex', gap: 14, flexDirection: right ? 'row-reverse' : 'row' }}>
      {list.map((c) => (
        <div key={c.name} className="wos-caster" style={{ display: 'flex', alignItems: 'stretch', boxShadow: '0 8px 26px rgba(0,0,0,0.5)' }}>
          <span style={{ width: 8, background: RED }} />
          <div style={{ background: 'rgba(10,10,10,0.92)', padding: '8px 18px 8px 14px', minWidth: 230 }}>
            <div className="wos-display" style={{ fontSize: 20, color: RED, lineHeight: 1 }}>{(c.role || tx('YORUMCU')).toLocaleUpperCase('tr')}</div>
            <div className="wos-display" style={{ fontSize: 40, color: '#fff', lineHeight: 1.05, whiteSpace: 'nowrap' }}>{c.name}</div>
            {c.handle ? <div style={{ fontSize: 16, color: '#bbb' }}>{c.handle}</div> : null}
          </div>
        </div>
      ))}
    </div>
  )
}
