// 2026-12-15 (b3, kullanıcı seçimi) — yorumcu ekranı. Yorumcuların tablet/telefon/ikinci
// ekranda açtığı OKUMA ekranı (yayına konmaz): canlı sıralama, ayakta kalanlar, vuruş akışı,
// maçın en iyileri, turnuva MVP'si, smash point, bölge süresi ve otomatik konuşma notları.
// Salt-okunur OBS linkiyle (token) çalışır; panelde hiçbir şeyi değiştiremez.
// Link: /broadcast/<turnuva>/yorumcu?matchId=...&token=...
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import useBroadcastSocket from '../../../hooks/useBroadcastSocket'
import broadcastApi from '../../../lib/broadcastApi'
import TeamLogo from '../../../components/broadcast/TeamLogo'
import { aliveOf, estimateWinProbability, fmtClock, isOnSmash, activeRecall, useNow, WIN_PROB_FORMULA } from '../../../components/broadcast/LiveExtras'

const RED = 'var(--brand)'
const panel = { background: '#111', border: '1px solid #222', borderRadius: 10, padding: 12 }
const h = { fontSize: 13, fontWeight: 800, letterSpacing: 1, color: '#bbb', margin: '0 0 8px', textTransform: 'uppercase' }
const KIND = { HEADSHOT: 'kafadan', FINISH: 'bitirdi', GRENADE: 'bomba', KNOCK: 'bayılttı' }
const STATUS = { PENDING: 'BAŞLAMADI', LIVE: 'CANLI', PAUSED: 'DURAKLATILDI', ENDED: 'BİTTİ', REVIEW: 'KONTROLDE', FINALIZED: 'KESİNLEŞTİ' }

export default function CommentatorPage() {
  const router = useRouter()
  const { tournamentId, matchId, token } = router.query
  const { state, killfeed, connected } = useBroadcastSocket({
    tournamentId: typeof tournamentId === 'string' ? tournamentId : null,
    matchId: typeof matchId === 'string' ? matchId : null,
    token: typeof token === 'string' ? token : null,
    scene: 'yorumcu',
  })
  const now = useNow(1000)
  const [log, setLog] = useState([])
  const [mvp, setMvp] = useState(null)
  const [sel, setSel] = useState(null)
  const seen = useRef(new Set())

  // Uzun vuruş geçmişi (soket son 6'yı tutar; burada 40)
  useEffect(() => {
    const add = []
    for (const k of killfeed || []) if (!seen.current.has(k._id)) { seen.current.add(k._id); add.push({ ...k, at: Date.now() }) }
    if (add.length) setLog((l) => [...add, ...l].slice(0, 40))
  }, [killfeed])

  const finals = (state?.schedule || []).filter((m) => m.status === 'FINALIZED').length
  useEffect(() => {
    if (!tournamentId || !token) return
    broadcastApi.get(`/broadcast/tournaments/${tournamentId}/mvp?token=${token}&limit=5`).then((r) => setMvp(r.data)).catch(() => setMvp(null))
  }, [tournamentId, token, finals])

  const teams = useMemo(() => [...(state?.teams || [])].sort((a, b) => b.totalPoints - a.totalPoints || b.kills - a.kills), [state?.teams])
  const players = state?.players || []
  const teamById = (id) => (state?.teams || []).find((t) => t.id === id)
  const playerById = (id) => players.find((p) => p.id === id)
  const live = state?.liveState || {}
  const est = estimateWinProbability(state?.teams || [], players)
  const aliveTeams = (state?.teams || []).filter((t) => aliveOf(t, players) > 0).length
  const alivePlayers = (state?.teams || []).reduce((s, t) => s + aliveOf(t, players), 0)
  const zoneLeft = live.zoneEndsAt ? Math.max(0, (new Date(live.zoneEndsAt).getTime() - now) / 1000) : null
  const topPlayers = [...players].sort((a, b) => b.kills - a.kills || b.damage - a.damage).slice(0, 6)
  const rc = activeRecall(state, now)

  // Otomatik konuşma notları — yalnız gerçek veriden
  const notes = []
  if (state?.smashPoint?.champion) notes.push(`${state.smashPoint.champion.teamName} smash point ile ŞAMPİYON (Maç ${state.smashPoint.champion.matchNo}).`)
  else if (state?.smashPoint?.onSmash?.length) notes.push(`Smash point eşiğinde: ${state.smashPoint.onSmash.map((s) => s.teamName).join(', ')} — bu maçı kazanırsa şampiyon.`)
  if (topPlayers[0]?.kills >= 3) notes.push(`${topPlayers[0].nickname} bu maçta ${topPlayers[0].kills} kill ile en iyi (${teamById(topPlayers[0].teamId)?.teamName || ''}).`)
  const leader = teams[0]
  if (leader && leader.kills >= 5) notes.push(`${leader.teamName} ${leader.kills} kill, ${leader.totalPoints} puanla maçın lideri.`)
  const full = (state?.teams || []).filter((t) => aliveOf(t, players) === 4)
  if (aliveTeams > 0 && aliveTeams <= 6 && full.length) notes.push(`Tam kadro ayakta: ${full.map((t) => t.teamName).join(', ')}.`)
  if (rc) notes.push(`${rc.teamName}${rc.playerName ? ` (${rc.playerName})` : ''} geri çağırma bekliyor — ${fmtClock(rc.left)}.`)
  if (est.length >= 2 && est.length <= 4) notes.push(`Tahmini kazanma şansı (formül: ${WIN_PROB_FORMULA}): ${est.map((e) => `${e.team.teamName} %${e.pct}`).join(', ')}.`)

  if (!router.isReady) return null
  if (!token) return <div style={{ padding: 30, color: '#fff', background: '#0A0A0A', minHeight: '100vh' }}>OBS linkindeki token gerekli (?token=...). Paneldeki &quot;OBS linkleri&quot;nden yorumcu linkini kopyalayın.</div>

  const selTeam = sel ? teamById(sel) : null
  return (
    <div style={{ background: '#0A0A0A', minHeight: '100vh', color: '#fff', fontFamily: 'Inter, Arial, sans-serif', padding: 12 }} data-commentator>
      <Head><title>Yorumcu ekranı</title></Head>
      <header style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', marginBottom: 12, borderBottom: `3px solid ${RED}`, paddingBottom: 10 }}>
        <b style={{ fontSize: 18 }}>{state?.tournamentName || 'Turnuva'}</b>
        <span style={{ background: state?.status === 'LIVE' ? RED : '#333', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 800 }}>{STATUS[state?.status] || state?.status || '…'}</span>
        <span>Maç {state?.matchNo ?? '—'}/{state?.totalMatches ?? '—'}{state?.mapName ? ` · ${state.mapName}` : ''}{state?.stageName ? ` · ${state.stageName}` : ''}</span>
        <span>Takım <b>{aliveTeams}</b> · Oyuncu <b>{alivePlayers}</b></span>
        <span>Bölge <b>{live.circleStage || '—'}</b>{zoneLeft != null ? <> · <b style={{ color: '#F6C400' }}>{fmtClock(zoneLeft)}</b></> : null}</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: connected ? '#00C776' : '#F6C400' }}>{connected ? 'bağlı' : 'bağlanıyor…'}</span>
      </header>

      {notes.length > 0 && (
        <div style={{ ...panel, marginBottom: 12, borderLeft: `4px solid ${RED}` }} data-commentator-notes>
          <p style={h}>Konuşma notları</p>
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6, fontSize: 15 }}>{notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 12 }}>
        <section style={panel}>
          <p style={h}>Canlı sıralama (dokun: takım ayrıntısı)</p>
          {teams.map((t, i) => {
            const alive = aliveOf(t, players)
            const out = alive === 0 && (players.some((p) => p.teamId === t.id) || t.isEliminated)
            return (
              <button key={t.id} type="button" onClick={() => setSel(sel === t.id ? null : t.id)} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '5px 4px', background: sel === t.id ? '#0C1123' : 'transparent', border: 'none', borderTop: '1px solid #1d1d1d', color: '#fff', cursor: 'pointer', opacity: out ? 0.45 : 1, textAlign: 'left' }}>
                <span style={{ width: 20, color: '#888', fontSize: 13 }}>{i + 1}</span>
                <span style={{ width: 4, alignSelf: 'stretch', background: t.color || 'transparent' }} />
                <TeamLogo logo={t.logo} name={t.teamName} size={22} />
                <span style={{ flex: 1, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.slotNo ? `${t.slotNo}. ` : ''}{t.teamName}{isOnSmash(state, t) ? <span style={{ color: '#F6C400', fontSize: 11, marginLeft: 6 }}>SP</span> : null}</span>
                <span style={{ display: 'flex', gap: 2 }}>{[0, 1, 2, 3].map((k) => <span key={k} style={{ width: 5, height: 14, background: k < alive ? RED : '#2a2a2a' }} />)}</span>
                <span style={{ width: 46, textAlign: 'right', fontSize: 13, color: '#ccc' }}>{t.kills} K</span>
                <b style={{ width: 34, textAlign: 'right' }}>{t.totalPoints}</b>
                <span style={{ width: 28, textAlign: 'right', fontSize: 12, color: '#888' }}>{t.placement ? `#${t.placement}` : ''}</span>
              </button>
            )
          })}
        </section>

        <section style={panel}>
          <p style={h}>{selTeam ? `${selTeam.teamName} — oyuncular` : 'Vuruş akışı'}</p>
          {selTeam ? (
            <div>
              {players.filter((p) => p.teamId === selTeam.id).map((p) => (
                <div key={p.id} style={{ display: 'flex', gap: 8, padding: '5px 0', borderTop: '1px solid #1d1d1d', fontSize: 14, opacity: p.aliveStatus === 'ELIMINATED' ? 0.45 : 1 }}>
                  <span style={{ flex: 1 }}>{p.nickname}</span>
                  <span style={{ color: p.aliveStatus === 'KNOCKED' ? '#F6C400' : p.aliveStatus === 'ELIMINATED' ? '#888' : '#00C776', fontSize: 12 }}>{p.aliveStatus === 'KNOCKED' ? 'yerde' : p.aliveStatus === 'ELIMINATED' ? 'elendi' : 'ayakta'}</span>
                  <span style={{ width: 50, textAlign: 'right' }}>{p.kills} K</span>
                  <span style={{ width: 70, textAlign: 'right', color: '#ccc' }}>{p.damage} hsr</span>
                </div>
              ))}
              <p style={{ fontSize: 12, color: '#888', marginTop: 8 }}>Sıra puanı {selTeam.placePoints ?? 0} · kill puanı {selTeam.killPoints ?? 0}{selTeam.penaltyPoints ? ` · ceza −${selTeam.penaltyPoints}` : ''}</p>
            </div>
          ) : !log.length ? <p style={{ color: '#888', fontSize: 13 }}>Henüz vuruş yok.</p> : log.map((k) => {
            const kt = teamById(k.killerTeamId)
            const vt = teamById(k.victimTeamId)
            return (
              <div key={k._id} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '4px 0', borderTop: '1px solid #1d1d1d', fontSize: 13 }}>
                <span style={{ width: 54, color: '#777', fontSize: 11 }}>{new Date(k.at).toLocaleTimeString('tr-TR')}</span>
                <TeamLogo logo={kt?.logo} name={kt?.teamName} size={16} />
                <b>{k.killerName || playerById(k.killerPlayerId)?.nickname || kt?.teamName || '?'}</b>
                <span style={{ color: RED }}>{KIND[k.kind] || '✕'}</span>
                <TeamLogo logo={vt?.logo} name={vt?.teamName} size={16} />
                <span>{k.victimName || playerById(k.victimPlayerId)?.nickname || 'oyuncu'}</span>
              </div>
            )
          })}
        </section>

        <section style={panel}>
          <p style={h}>Maçın en iyileri</p>
          {topPlayers.map((p) => (
            <div key={p.id} style={{ display: 'flex', gap: 8, padding: '4px 0', borderTop: '1px solid #1d1d1d', fontSize: 14 }}>
              <TeamLogo logo={teamById(p.teamId)?.logo} name={teamById(p.teamId)?.teamName} size={18} />
              <span style={{ flex: 1 }}>{p.nickname}</span>
              <b style={{ width: 44, textAlign: 'right' }}>{p.kills} K</b>
              <span style={{ width: 70, textAlign: 'right', color: '#ccc' }}>{p.damage} hsr</span>
            </div>
          ))}
          {mvp?.players?.length > 0 && (
            <>
              <p style={{ ...h, marginTop: 14 }}>Turnuva MVP ({mvp.matchesCounted} maç)</p>
              {mvp.players.map((p) => (
                <div key={p.key} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0' }}>
                  <span style={{ width: 18, color: '#888' }}>{p.rank}</span>
                  <span style={{ flex: 1 }}>{p.nickname} <span style={{ color: '#888' }}>({p.tag || p.teamName})</span></span>
                  <b>{String(p.score).replace('.', ',')}</b>
                </div>
              ))}
              <p style={{ fontSize: 11, color: '#777', marginTop: 4 }}>{mvp.formula}</p>
            </>
          )}
          {state?.smashPoint?.enabled && (
            <>
              <p style={{ ...h, marginTop: 14 }}>Smash point · hedef {state.smashPoint.target}</p>
              <p style={{ fontSize: 13, color: '#ccc' }}>{state.smashPoint.champion ? `Şampiyon: ${state.smashPoint.champion.teamName}` : state.smashPoint.onSmash.length ? `Eşikte: ${state.smashPoint.onSmash.map((s) => `${s.teamName} (${s.totalPoints})`).join(', ')}` : 'Eşikte takım yok.'}</p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
