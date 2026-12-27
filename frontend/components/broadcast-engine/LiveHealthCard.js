import { useEffect, useRef, useState } from 'react'
import api from '../../lib/api'
import { section, h2 } from './styles'

// 2026-12-22 (E2) — yayın sırasında tek bakışta sağlık: sunucu gecikmesi, açık OBS ekranları (ve
// bildirdikleri kare hızı), yapay zekâ gözlemci, OBS'in kendi kare hızı / atlanan kareler.
// Salt okunur; hiçbir şeyi değiştirmez. 5 sn'de bir yenilenir.
const OK = '#00C878', WARN = '#F6C400', BAD = '#FF4D5E', OFF = '#75758F'

function Tile({ title, value, sub, color }) {
  return (
    <div style={{ padding: '10px 12px', borderRadius: 8, background: '#0D0D14', border: `1px solid ${color}55`, minWidth: 0 }}>
      <div style={{ fontSize: 11, color: '#9999BB', display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: color, flexShrink: 0 }} />{title}
      </div>
      <div style={{ fontSize: 18, fontWeight: 800, color: '#E2E2F0', marginTop: 2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: '#8E8EA8', lineHeight: 1.4 }}>{sub}</div>}
    </div>
  )
}

export default function LiveHealthCard({ tournamentId, matchId, obs }) {
  const [ping, setPing] = useState(null)
  const [screens, setScreens] = useState(null)
  const [vision, setVision] = useState(null)
  const [obsStats, setObsStats] = useState(null)
  const prev = useRef(null)
  const obsRef = useRef(obs)
  obsRef.current = obs

  useEffect(() => {
    if (!tournamentId) return undefined
    let dead = false
    const tick = async () => {
      const t0 = performance.now()
      try {
        const r = await api.get(`/broadcast/tournaments/${tournamentId}/overlay-sessions`)
        if (dead) return
        setPing(Math.round(performance.now() - t0))
        const live = (r.data.sessions || []).filter((s) => !s.disconnectedAt && Date.now() - new Date(s.lastHeartbeatAt).getTime() < 90000)
        setScreens(live)
      } catch { if (!dead) setPing(-1) }
      if (matchId) api.get(`/broadcast/matches/${matchId}/vision/status`).then((r) => { if (!dead) setVision({ ...(r.data.status || {}), check: r.data.check || null }) }).catch(() => {})
      const o = obsRef.current
      if (o?.connected && o.getStats) {
        const s = await o.getStats()
        if (!dead && s) {
          // son 5 sn'deki atlama oranı (toplam sayaçların farkı)
          const p = prev.current
          const d = p ? { render: s.renderSkipped - p.renderSkipped, renderT: s.renderTotal - p.renderTotal, out: s.outputSkipped - p.outputSkipped, outT: s.outputTotal - p.outputTotal } : null
          prev.current = s
          setObsStats({ ...s, recent: d })
        }
      } else if (!dead) { setObsStats(null); prev.current = null }
    }
    tick()
    const t = setInterval(tick, 5000)
    return () => { dead = true; clearInterval(t) }
  }, [tournamentId, matchId])

  const pingColor = ping == null ? OFF : ping < 0 ? BAD : ping < 300 ? OK : ping < 1000 ? WARN : BAD
  const scrColor = screens == null ? OFF : screens.length ? OK : WARN
  const lowFps = (screens || []).filter((s) => s.fps && s.fps < 50)
  const mism = vision?.check?.mismatch
  const vColor = !matchId ? OFF : vision?.active ? (mism ? WARN : OK) : OFF
  const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0)
  const rSkip = obsStats?.recent ? pct(obsStats.recent.render, obsStats.recent.renderT) : 0
  const oSkip = obsStats?.recent ? pct(obsStats.recent.out, obsStats.recent.outT) : 0
  const obsColor = !obs?.connected ? OFF : (rSkip > 2 || oSkip > 2 || (obsStats?.fps && obsStats.fps < 55)) ? (rSkip > 10 || oSkip > 10 ? BAD : WARN) : OK

  return (
    <div className="card" style={section} data-live-health>
      <p style={h2}>Yayın sağlığı</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))', gap: 8 }}>
        <Tile title="Sunucu" color={pingColor} value={ping == null ? '…' : ping < 0 ? 'Ulaşılamıyor' : `${ping} ms`} sub="Panelin sunucuya yanıt süresi" />
        <Tile title="Açık OBS ekranları" color={scrColor} value={screens == null ? '…' : `${screens.length}`}
          sub={screens && !screens.length ? 'Hiç ekran bağlı değil — OBS açık mı?' : lowFps.length ? `${lowFps.length} ekran 50 kare/sn altında` : 'Bağlı ve çalışıyor'} />
        <Tile title="Yapay zekâ gözlemci" color={vColor} value={!matchId ? 'Maç seçilmedi' : vision?.active ? 'Okuyor' : 'Kapalı'}
          sub={mism ? `Okunan ${vision.check.read.teams ?? '?'} takım / ${vision.check.read.players ?? '?'} oyuncu · sistemde ${vision.check.engine.teams} / ${vision.check.engine.players} — kaçan vuruş olabilir` : vision?.active && vision.stats?.fps ? `${vision.stats.fps} okuma/sn` : vision?.lastSeenAt ? `Son görülme ${new Date(vision.lastSeenAt).toLocaleTimeString('tr-TR')}` : 'Kullanılmıyorsa sorun değil'} />
        <Tile title="OBS" color={obsColor} value={!obs?.connected ? 'Bağlı değil' : obsStats ? `${Math.round(obsStats.fps || 0)} kare/sn` : '…'}
          sub={!obs?.connected ? 'OBS ve Ekranlar → OBS bağlantısı' : obsStats ? `Çizim atlama %${rSkip.toFixed(1)} · kodlama atlama %${oSkip.toFixed(1)}${obsStats.streaming ? ' · YAYINDA' : ''}` : ''} />
      </div>
    </div>
  )
}
