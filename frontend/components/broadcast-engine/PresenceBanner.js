import { useEffect, useState } from 'react'
import api from '../../lib/api'
import { keepText } from '../../lib/autoTranslateDom'

// 2026-12-22 (E4) — aynı anda düzenleme uyarısı. 15 sn'de bir "buradayım" (sekme + maç) gönderir;
// aynı turnuvadaki diğer kişileri gösterir, AYNI sekmede ve aynı maçta olan varsa sarı uyarı verir.
export default function PresenceBanner({ tournamentId, tab, matchId, tabLabel }) {
  const [others, setOthers] = useState([])
  useEffect(() => {
    if (!tournamentId) return undefined
    let dead = false
    const beat = () => api.post(`/broadcast/tournaments/${tournamentId}/presence`, { tab, matchId: matchId || undefined })
      .then((r) => { if (!dead) setOthers(r.data.others || []) }).catch(() => {})
    beat()
    const t = setInterval(beat, 15000)
    const onHide = () => { if (document.visibilityState === 'visible') beat() }
    document.addEventListener('visibilitychange', onHide)
    return () => { dead = true; clearInterval(t); document.removeEventListener('visibilitychange', onHide) }
  }, [tournamentId, tab, matchId])
  useEffect(() => () => { if (tournamentId) api.post(`/broadcast/tournaments/${tournamentId}/presence`, { leave: true }).catch(() => {}) }, [tournamentId])

  if (!others.length) return null
  const same = others.filter((o) => o.tab === tab && (!matchId || !o.matchId || o.matchId === matchId))
  const warn = same.length > 0
  return (
    <div data-presence style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '8px 12px', borderRadius: 8, marginBottom: 10, fontSize: 12,
      background: warn ? 'rgba(246,196,0,0.10)' : '#181716', border: `1px solid ${warn ? '#F6C400' : '#2C2B2A'}`, color: '#E2E2F0' }}>
      {warn
        ? <span><b>Dikkat:</b> {same.map((o, i) => <span key={o.userId}>{i ? ', ' : ''}<span data-username="1">{keepText(o.username)}</span></span>)} şu an da “{tabLabel || tab}” bölümünde. Aynı şeyi iki kişi değiştirirse sonuncu kaydeden geçerli olur.</span>
        : <span>Panelde şu an: {others.map((o, i) => <span key={o.userId}>{i ? ', ' : ''}<span data-username="1">{keepText(o.username)}</span></span>)}</span>}
    </div>
  )
}
