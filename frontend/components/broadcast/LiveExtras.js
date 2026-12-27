// 2026-12-15 kullanıcı seçimi — canlı ekran ekleri:
//   g1 SmashBanner / isOnSmash   smash point (hedef + eşikteki takımlar + şampiyon)
//   g2 WinProbabilityCards       son 4 takım için TAHMİNİ kazanma olasılığı (formül ekranda)
//   g3 RecallNotice              geri çağırma bildirimi
//   g5 RecallTimeTag             oyuncu kamerasının üstünde "GERİ ÇAĞIRMA SÜRESİ"
//   c2 PredictionStrip           izleyici tahmini şeridi
//   b4 useBroadcastSounds        kill / takım elendi / WWCD sesleri (WebAudio ile üretilir — dosya yok)
//      StatStrip                 alt istatistik şeridi (tam harita, highlights)
import { useEffect, useRef, useState } from 'react'
import TeamLogo from './TeamLogo'
import CountryFlag from './CountryFlag'
import { teamShort } from './kit'
import { tx } from './i18n'

export function useNow(intervalMs = 500) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

export const fmtClock = (sec) => {
  const s = Math.max(0, Math.round(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ── g1 Smash point ─────────────────────────────────────────────────────────
export function isOnSmash(data, team) {
  const sp = data?.smashPoint
  if (!sp?.enabled || !team) return false
  return (sp.onSmash || []).some((s) => s.teamId === team.teamId)
}

export function SmashBanner({ data, width = 280 }) {
  const sp = data?.smashPoint
  if (!sp?.enabled) return null
  if (sp.champion) {
    return (
      <div className="wos-display" data-wos-smash="champion" style={{ width, background: '#F6C400', color: '#0A0A0A', padding: '6px 10px', fontSize: 22, textAlign: 'center', boxShadow: '0 4px 14px rgba(0,0,0,0.4)' }}>
        {tx('ŞAMPİYON')}: {sp.champion.teamName}
      </div>
    )
  }
  const on = sp.onSmash || []
  return (
    <div data-wos-smash="target" style={{ width, boxShadow: '0 4px 14px rgba(0,0,0,0.4)' }}>
      <div className="wos-display" style={{ display: 'flex', justifyContent: 'space-between', background: '#0A0A0A', color: '#fff', padding: '5px 10px', fontSize: 20 }}>
        <span>{tx('SMASH POINT')}</span>
        <span style={{ color: 'var(--wos-gold, var(--wos-brand, var(--brand)))' }}>{tx('HEDEF')} {sp.target}</span>
      </div>
      {on.length > 0 && (
        <div style={{ background: 'var(--wos-brand, var(--brand))', color: '#fff', padding: '4px 10px', fontSize: 12, fontWeight: 700 }}>
          {tx('EŞİKTE')}: {on.map((s) => s.tag || s.teamName).join(' · ')}
          <div style={{ fontSize: 10, opacity: 0.85 }}>{tx('SONRAKİ GALİBİYET ŞAMPİYON YAPAR')}</div>
        </div>
      )}
    </div>
  )
}

// ── g2 Kazanma olasılığı (TAHMİN) ──────────────────────────────────────────
// Formül (panelde ve ekranda yazar): ağırlık = ayaktaki oyuncu × (1 + 0,1 × maç kill'i);
// olasılık = ağırlık ÷ kalan takımların ağırlık toplamı. Gerçek veri değil, tahmindir.
export const WIN_PROB_FORMULA = 'ayaktaki oyuncu × (1 + 0,1 × kill) ÷ toplam'
export function aliveOf(team, players) {
  if (team.isEliminated) return 0
  const own = (players || []).filter((p) => p.teamId === team.id)
  if (own.length) return own.filter((p) => p.aliveStatus !== 'ELIMINATED' && p.aliveStatus !== 'KNOCKED').length
  return team.aliveCount ?? team.liveState?.aliveCount ?? 0
}
export function estimateWinProbability(teams, players) {
  const rows = (teams || []).map((t) => ({ team: t, alive: aliveOf(t, players) })).filter((r) => r.alive > 0 && r.team.placement == null)
  const w = rows.map((r) => r.alive * (1 + 0.1 * (r.team.kills || 0)))
  const sum = w.reduce((s, x) => s + x, 0)
  if (!sum) return []
  // yuvarlama artığı en yükseğe eklenir → toplam her zaman 100
  const pct = w.map((x) => Math.floor((x / sum) * 100))
  const rest = 100 - pct.reduce((s, x) => s + x, 0)
  const maxI = w.indexOf(Math.max(...w))
  pct[maxI] += rest
  return rows.map((r, i) => ({ ...r, pct: pct[i] })).sort((a, b) => b.pct - a.pct)
}

export function WinProbabilityCards({ data, teams, players }) {
  if (!data?.theme?.showWinProbability) return null
  const est = estimateWinProbability(teams, players)
  if (est.length < 2 || est.length > 4) return null
  return (
    <div data-wos-winprob style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        {est.map(({ team, alive, pct }) => (
          <div key={team.id} className="wos-card" style={{ width: 190, background: 'rgba(10,10,10,0.88)', borderTop: `4px solid ${team.color || 'var(--wos-brand, var(--brand))'}`, padding: '6px 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <CountryFlag countryCode={team.countryCode} size={14} />
            <TeamLogo logo={team.logo} name={team.teamName} size={30} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="wos-display" style={{ fontSize: 20, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{teamShort(team)}</div>
              <div style={{ display: 'flex', gap: 3 }}>
                {[0, 1, 2, 3].map((i) => <span key={i} style={{ width: 8, height: 12, background: i < alive ? '#fff' : 'rgba(255,255,255,0.18)' }} />)}
                <span style={{ fontSize: 11, color: '#bbb', marginLeft: 4 }}>{team.kills || 0} {tx('ELEME')}</span>
              </div>
            </div>
            {/* 2026-12-21 (A6) — izleyici resmî istatistik sanmasın: her kartta "TAHMİN" */}
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: 1, color: '#0A0A0A', background: '#F6C400', padding: '0 4px', display: 'inline-block' }}>{tx('TAHMİNDİR')}</div>
              <div className="wos-display" style={{ fontSize: 30, color: '#F6C400', lineHeight: 1 }}>%{pct}</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 14, color: '#fff', background: 'rgba(0,0,0,0.75)', borderLeft: '3px solid #F6C400', padding: '3px 10px' }}>
        <b style={{ color: '#F6C400' }}>{tx('TAHMİNDİR')}</b> · {tx('KAZANMA OLASILIĞI')} · {tx('resmî istatistik değil')} ({WIN_PROB_FORMULA})
      </div>
    </div>
  )
}

// ── g3/g5 Geri çağırma ────────────────────────────────────────────────────
export function activeRecall(data, now) {
  const r = data?.recall
  if (!r?.endsAt) return null
  const left = (new Date(r.endsAt).getTime() - now) / 1000
  return left > 0 ? { ...r, left } : null
}

export function RecallNotice({ data }) {
  const now = useNow(500)
  const r = activeRecall(data, now)
  if (!r) return null
  return (
    <div className="wos-no-enter" data-wos-recall style={{ display: 'flex', alignItems: 'stretch', boxShadow: '0 6px 22px rgba(0,0,0,0.5)', animation: 'wos-pop-in 0.35s ease-out' }}>
      <div className="wos-display" style={{ background: 'var(--wos-brand, var(--brand))', color: '#fff', fontSize: 26, padding: '6px 14px', display: 'flex', alignItems: 'center' }}>{tx('GERİ ÇAĞIRMA')}</div>
      <div style={{ background: '#fff', color: '#0A0A0A', padding: '6px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <TeamLogo logo={r.logo} name={r.teamName} size={30} />
        <span className="wos-display" style={{ fontSize: 26 }}>{r.tag || r.teamName}{r.playerName ? ` · ${r.playerName}` : ''}</span>
      </div>
      <div className="wos-display" style={{ background: '#0A0A0A', color: '#F6C400', fontSize: 26, padding: '6px 14px', display: 'flex', alignItems: 'center' }}>{fmtClock(r.left)}</div>
    </div>
  )
}

// Kamera başlığının üstüne binen etiket (kamera o takımın/oyuncunun ise)
export function RecallTimeTag({ data, camPlayer, camTeamId, slot }) {
  const now = useNow(500)
  const r = activeRecall(data, now)
  if (!r || !slot) return null
  const match = (r.playerId && camPlayer?.id === r.playerId) || (!r.playerId && camTeamId && camTeamId === r.teamId) || (camTeamId && camTeamId === r.teamId)
  if (!match) return null
  return (
    <div className="wos-display" data-wos-recall-time style={{ position: 'absolute', left: slot.left, top: slot.top - 34, width: slot.width, height: 34, background: '#0A0A0A', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 10px', fontSize: 22 }}>
      <span>{tx('GERİ ÇAĞIRMA SÜRESİ')}</span>
      <span style={{ color: '#F6C400' }}>{fmtClock(r.left)}</span>
    </div>
  )
}

// ── c2 İzleyici tahmini şeridi ────────────────────────────────────────────
export function PredictionStrip({ data, max = 5 }) {
  const p = data?.predictions
  if (!data?.theme?.predictionStrip || !p || !p.total) return null
  const rows = (p.rows || []).filter((r) => r.votes > 0).slice(0, max)
  return (
    <div data-wos-prediction style={{ display: 'flex', alignItems: 'stretch', boxShadow: '0 4px 16px rgba(0,0,0,0.45)' }}>
      <div className="wos-display" style={{ background: 'var(--wos-brand, var(--brand))', color: '#fff', fontSize: 20, padding: '4px 12px', display: 'flex', alignItems: 'center' }}>{tx('TAHMİN')}</div>
      {rows.map((r) => (
        <div key={r.teamId} style={{ background: 'rgba(10,10,10,0.88)', color: '#fff', display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderLeft: '1px solid rgba(255,255,255,0.15)' }}>
          <TeamLogo logo={r.logo} name={r.teamName} size={20} />
          <span className="wos-display" style={{ fontSize: 18 }}>{r.tag || r.teamName}</span>
          <span className="wos-display" style={{ fontSize: 18, color: '#F6C400' }}>%{r.pct}</span>
        </div>
      ))}
      <div style={{ background: '#fff', color: '#0A0A0A', fontSize: 12, fontWeight: 700, padding: '4px 10px', display: 'flex', alignItems: 'center' }}>{p.total} {tx('oy')}</div>
    </div>
  )
}

// ── Alt istatistik şeridi ─────────────────────────────────────────────────
export function StatStrip({ items, left = 0, right = 0, bottom = 0 }) {
  return (
    <div data-wos-statstrip style={{ position: 'absolute', left, right, bottom, display: 'flex', alignItems: 'stretch', height: 64, boxShadow: '0 -4px 20px rgba(0,0,0,0.4)' }}>
      {items.map(([label, value, accent], i) => (
        <div key={label} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, background: i % 2 ? '#0A0A0A' : '#141414', borderLeft: i ? '1px solid rgba(255,255,255,0.12)' : 'none' }}>
          <span className="wos-display" style={{ fontSize: 22, color: '#bbb' }}>{label}</span>
          <span className="wos-display" style={{ fontSize: 34, color: accent || '#fff' }}>{value}</span>
        </div>
      ))}
    </div>
  )
}

// ── b4 Ses efektleri ──────────────────────────────────────────────────────
// Ses dosyası kullanılmaz (telif yok): kısa tonlar WebAudio ile üretilir.
// OBS'te "Sesi OBS ile kontrol et" işaretlenirse ayrı ses kanalı olur.
function tone(ctx, { f = 660, f2 = null, d = 0.12, type = 'square', v = 0.08, at = 0 }) {
  const t0 = ctx.currentTime + at
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(f, t0)
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d)
  g.gain.setValueAtTime(v, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + d)
  o.connect(g).connect(ctx.destination)
  o.start(t0)
  o.stop(t0 + d + 0.02)
}
export const SOUNDS = {
  kill: (ctx) => { tone(ctx, { f: 880, f2: 440, d: 0.09 }); tone(ctx, { f: 1320, d: 0.05, at: 0.06, v: 0.05 }) },
  wipe: (ctx) => { tone(ctx, { f: 330, d: 0.18, type: 'sawtooth' }); tone(ctx, { f: 220, d: 0.3, at: 0.16, type: 'sawtooth' }) },
  wwcd: (ctx) => { [523, 659, 784, 1046].forEach((f, i) => tone(ctx, { f, d: 0.22, at: i * 0.14, type: 'triangle', v: 0.1 })) },
}
export function useBroadcastSounds(data, killfeed, { enabled }) {
  const ctxRef = useRef(null)
  const prev = useRef(null)
  const play = (name) => {
    if (!enabled || typeof window === 'undefined') return
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return
      if (!ctxRef.current) ctxRef.current = new AC()
      if (ctxRef.current.state === 'suspended') ctxRef.current.resume().catch(() => {})
      SOUNDS[name](ctxRef.current)
    } catch { /* ses çalınamadı — yayını etkilemez */ }
  }
  const kfLen = (killfeed || []).length
  const elimIds = (data?.teams || []).filter((t) => t.isEliminated).map((t) => t.id).join(',')
  const scene = data?.liveState?.activeScene
  useEffect(() => {
    const now = { kfLen, elimIds, scene }
    const before = prev.current
    prev.current = now
    if (!before) return
    if (scene === 'wwcd' && before.scene !== 'wwcd') play('wwcd')
    else if (elimIds.length > before.elimIds.length) play('wipe')
    else if (kfLen > before.kfLen) play('kill')
  }, [kfLen, elimIds, scene]) // eslint-disable-line react-hooks/exhaustive-deps
  return play
}
