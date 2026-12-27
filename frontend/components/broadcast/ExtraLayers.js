import { useMemo } from 'react'
import { tx } from './i18n'

// 2026-12-22 — Canlı maç ekranının yeni katmanları: kayan şerit (B3) ve ekrandaki anket (D4).
// Veri: payload `ticker` (yalnız ayar açık + paket uygunsa gelir) ve `poll` (ekrana alınmış anket).

function nextMatchText(data) {
  const list = data?.schedule || []
  const cur = list.findIndex((m) => m.id === data?.matchId)
  const nxt = cur >= 0 ? list.slice(cur + 1).find((m) => !['FINALIZED', 'CANCELLED'].includes(m.status)) : null
  if (!nxt) return null
  const time = nxt.scheduledAt ? new Date(nxt.scheduledAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : null
  return `${tx('SIRADAKİ')}: ${tx('MAÇ')} ${nxt.matchNo}${nxt.mapName ? ` · ${String(nxt.mapName).toLocaleUpperCase('tr')}` : ''}${time ? ` · ${time}` : ''}`
}

export function TickerBar({ data }) {
  const tk = data?.ticker
  const items = useMemo(() => {
    if (!tk) return []
    const out = [...(tk.items || [])]
    if (tk.autoStandings && tk.standings?.length) out.push(`${tx('GENEL SIRALAMA')}: ${tk.standings.map((s) => `${s.rank}. ${s.tag || s.name} ${s.points}`).join('   ')}`)
    if (tk.autoNext) { const n = nextMatchText(data); if (n) out.push(n) }
    return out.filter(Boolean)
  }, [tk, data])
  if (!tk || !items.length) return null
  // içerik iki kez yazılır; -%50 kaydırınca kesintisiz döner. Süre = uzunluk / hız.
  const chars = items.join('').length + items.length * 6
  const dur = Math.max(12, Math.round((chars * 11) / (tk.speed || 90)))
  return (
    <div className="wos-ticker" data-wos-ticker style={{ [tk.position === 'top' ? 'top' : 'bottom']: 0 }}>
      <div className="wos-ticker-label">{tk.label}</div>
      <div className="wos-ticker-track">
        <div className="wos-ticker-run" style={{ '--wos-tk-dur': `${dur}s` }}>
          {[0, 1].map((rep) => items.map((t, i) => <span key={`${rep}-${i}`} className="wos-ticker-item" aria-hidden={rep === 1}>{t}</span>))}
        </div>
      </div>
    </div>
  )
}

export function PollBox({ data, side = 'left', command = '!oy' }) {
  const p = data?.poll
  if (!p) return null
  const closed = p.status === 'CLOSED'
  const lead = Math.max(0, ...p.options.map((o) => o.votes))
  return (
    <div className="wos-poll" data-wos-poll style={{ [side]: 40, top: 600 }}>
      <div style={{ fontSize: 12, letterSpacing: 2, color: 'var(--wos-gold, var(--wos-brand, var(--brand)))', fontWeight: 800, marginBottom: 4 }}>
        {p.kind === 'PREDICTION' ? tx('TAHMİN') : tx('ANKET')}{closed ? ` · ${tx('SONUÇ')}` : ''}
      </div>
      <div className="wos-poll-q">{p.question}</div>
      {p.options.slice(0, 8).map((o) => (
        <div key={o.key} className="wos-poll-row" style={closed && o.votes === lead && lead > 0 ? { outline: '2px solid #fff' } : undefined}>
          <div className="wos-poll-bar" style={{ width: `${o.percent}%` }} />
          <span className="wos-poll-key">{o.key}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.label}</span>
          <span className="wos-poll-pct">%{Math.round(o.percent)}</span>
        </div>
      ))}
      <div className="wos-poll-foot">
        <span>{p.total} {tx('oy')}</span>
        {!closed && <span>{tx('Sohbete yaz')}: {command} {p.options[0]?.key}</span>}
      </div>
    </div>
  )
}
