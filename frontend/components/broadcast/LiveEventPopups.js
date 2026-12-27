import { useEffect, useRef, useState } from 'react'
import TeamLogo from './TeamLogo'
import CountryFlag from './CountryFlag'
import { teamShort } from './kit'
import { tx } from './i18n'

// 2026-12-14 (kullanıcı: "takım elenme animasyonları... ne kadar animasyon gereken
// yer varsa") — canlı maç ekranının ortasında çıkan olay kartları. Referans
// yayındaki "10 ELIMS ELIMINATED #7", "X ELIMINATED → Y", "5 ELIMS DOMINATING".
//
// Kaynaklar GERÇEK veri değişimleri:
//  - Takım elendi: team.isEliminated false → true (leaderboard:update). Kartta
//    takımın kill'i, sırası (placement; yoksa elendiği andaki kalan takım + 1)
//    ve son killfeed'de o takımı vuran takım (varsa) yazar.
//  - Seri: killfeed:add — oyuncunun maçtaki kill sayısı 3/5/7/10+'a ulaşınca.
//    Sayı = sayfa yüklenirken gelen oyuncu kill'i + bu oturumda gelen killfeed.
// İlk yüklemede zaten elenmiş takımlar / eski killfeed kartı ÇIKARMAZ.
// Kartlar sıraya girer, tek tek gösterilir; elenme kartı seriden önce gelir.
const SHOW_MS = 4200
const OUT_MS = 350
const STREAKS = [[10, 'GODLIKE'], [7, 'UNSTOPPABLE'], [5, 'DOMINATING'], [3, 'ON FIRE']]

export default function LiveEventPopups({ teams = [], players = [], killfeed = [], testLabel = null }) {
  const [queue, setQueue] = useState([])
  const [current, setCurrent] = useState(null)
  const [leaving, setLeaving] = useState(false)
  const prevElim = useRef(null)
  const seenFeed = useRef(null)
  const killCount = useRef({})
  const lastHitBy = useRef({}) // victimTeamId -> killerTeamId

  // Takım elenmesi
  useEffect(() => {
    const now = {}
    for (const t of teams) now[t.id] = !!t.isEliminated
    const before = prevElim.current
    prevElim.current = now
    if (!before || !teams.length) return
    const newly = teams.filter((t) => now[t.id] && before[t.id] === false)
    if (!newly.length) return
    const aliveTeams = teams.filter((t) => !t.isEliminated).length
    const cards = newly.map((t, i) => {
      const hitId = lastHitBy.current[t.id] || killfeed.find((k) => k.victimTeamId === t.id)?.killerTeamId
      const killer = teams.find((x) => x.id === hitId && x.id !== t.id)
      return {
        id: `elim-${t.id}-${Date.now()}`, kind: 'elim', team: t, killer,
        place: t.placement || (aliveTeams + newly.length - i),
      }
    })
    setQueue((q) => [...q.filter((c) => c.kind === 'elim'), ...cards, ...q.filter((c) => c.kind !== 'elim')])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams])

  // Killfeed → seri
  useEffect(() => {
    if (seenFeed.current == null) {
      seenFeed.current = new Set(killfeed.map((k) => k._id))
      return
    }
    const fresh = killfeed.filter((k) => !seenFeed.current.has(k._id)).reverse()
    if (!fresh.length) return
    const cards = []
    for (const ev of fresh) {
      seenFeed.current.add(ev._id)
      if (ev.victimTeamId && ev.killerTeamId) lastHitBy.current[ev.victimTeamId] = ev.killerTeamId
      if (!ev.killerPlayerId) continue
      const p = players.find((x) => x.id === ev.killerPlayerId)
      if (killCount.current[ev.killerPlayerId] == null) killCount.current[ev.killerPlayerId] = p?.kills || 0
      const n = ++killCount.current[ev.killerPlayerId]
      const hit = STREAKS.find(([k]) => n === k || (k === 10 && n > 10))
      if (hit) {
        cards.push({ id: `streak-${ev._id}`, kind: 'streak', count: n, label: hit[1], player: p, team: teams.find((t) => t.id === ev.killerTeamId) })
      }
    }
    if (cards.length) setQueue((q) => [...q, ...cards])
  }, [killfeed, players, teams])

  // Sıradan göster
  useEffect(() => {
    if (current || !queue.length) return
    const [next, ...rest] = queue
    setQueue(rest)
    setCurrent(next)
    setLeaving(false)
  }, [queue, current])

  useEffect(() => {
    if (!current) return undefined
    const t1 = setTimeout(() => setLeaving(true), SHOW_MS)
    const t2 = setTimeout(() => setCurrent(null), SHOW_MS + OUT_MS)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [current])

  if (!current) return null
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: 140, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, pointerEvents: 'none' }}>
      <span style={{ height: 22, fontSize: 16, fontWeight: 700, color: '#F6C400', letterSpacing: 2, visibility: testLabel ? 'visible' : 'hidden' }}>{testLabel}</span>
      <div key={current.id} className={`wos-pop${leaving ? ' wos-pop--out' : ''}`} style={{ position: 'relative', overflow: 'hidden' }}>
        {current.kind === 'elim' ? <ElimCard c={current} /> : <StreakCard c={current} />}
        <span className="wos-pop-shine" />
        <div className="wos-pop-timer" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 4, background: 'rgba(255,255,255,0.85)', animationDuration: `${SHOW_MS}ms` }} />
      </div>
    </div>
  )
}

function ElimCard({ c }) {
  const t = c.team
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', height: 118, boxShadow: '0 10px 40px rgba(0,0,0,0.55)' }}>
      <div style={{ width: 150, background: '#0B0B0E', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <CountryFlag countryCode={t.countryCode} size={22} showCode />
      </div>
      <div style={{ width: 130, background: '#16161B', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <TeamLogo logo={t.logo} name={t.teamName} size={92} />
      </div>
      <div style={{ background: 'linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)) 0%, var(--wos-brand, var(--brand)) 62%, color-mix(in srgb, var(--wos-brand, var(--brand)) 72%, var(--wos-gold-light, var(--brand-light))) 100%)', borderRight: '4px solid var(--wos-gold, var(--brand))', padding: '0 34px', display: 'flex', flexDirection: 'column', justifyContent: 'center', minWidth: 460 }}>
        <div className="wos-display" style={{ fontSize: 60, lineHeight: 0.95, color: '#fff', whiteSpace: 'nowrap' }}>{teamShort(t).toUpperCase()}</div>
        <div className="wos-display" style={{ fontSize: 30, color: '#fff', opacity: 0.92, whiteSpace: 'nowrap' }}>
          {tx('ELENDİ')}{c.killer ? <span style={{ color: 'var(--wos-gold-light, var(--brand-light))' }}> · {tx('ELEYEN_ÖN')}{teamShort(c.killer).toUpperCase()}{tx('ELEYEN_SON')}</span> : null}
        </div>
      </div>
      <div style={{ width: 150, background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span className="wos-display wos-pop-num" style={{ fontSize: 64, lineHeight: 1, color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{t.kills ?? 0}</span>
        <span className="wos-display" style={{ fontSize: 22, color: '#060606' }}>{tx('ELEME UZUN')}</span>
      </div>
      <div style={{ width: 150, background: '#060606', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span className="wos-display" style={{ fontSize: 22, color: 'rgba(255,255,255,0.7)' }}>{tx('SIRA')}</span>
        <span className="wos-display wos-pop-num" style={{ fontSize: 64, lineHeight: 1, color: '#fff' }}>#{c.place}</span>
      </div>
    </div>
  )
}

function StreakCard({ c }) {
  return (
    <div style={{ display: 'flex', alignItems: 'stretch', height: 104, boxShadow: '0 10px 40px rgba(0,0,0,0.55)' }}>
      <div style={{ width: 150, background: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span className="wos-display wos-pop-num" style={{ fontSize: 70, lineHeight: 1, color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{c.count}</span>
        <span className="wos-display" style={{ fontSize: 22, color: '#060606' }}>{tx('ELEME UZUN')}</span>
      </div>
      <div style={{ background: 'linear-gradient(90deg, var(--wos-brand-dark, var(--brand-dark)) 0%, var(--wos-brand, var(--brand)) 62%, color-mix(in srgb, var(--wos-brand, var(--brand)) 72%, var(--wos-gold-light, var(--brand-light))) 100%)', borderRight: '4px solid var(--wos-gold, var(--brand))', padding: '0 34px', display: 'flex', flexDirection: 'column', justifyContent: 'center', minWidth: 420 }}>
        <div className="wos-display" style={{ fontSize: 58, lineHeight: 0.95, color: '#fff' }}>{c.label}</div>
        <div className="wos-display" style={{ fontSize: 28, color: '#fff', opacity: 0.92, display: 'flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap' }}>
          {c.team && <TeamLogo logo={c.team.logo} name={c.team.teamName} size={28} />}
          {(c.player?.nickname || teamShort(c.team) || '').toUpperCase()}
        </div>
      </div>
    </div>
  )
}
