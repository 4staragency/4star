import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'

// 2026-12-21 (B1) — "Yayına hazır mı?" kontrol listesi, yayın masasının en üstü.
// Sunucu: GET /broadcast/matches/:id/readiness (lib/broadcastReadiness.js), yalnız okur.
// Kırmızı = yayında görünür sorun, sarı = eksik ama yayın yapılabilir, gri = bilgi.
// "Düzelt" ilgili sekmeyi açar. 20 sn'de bir kendiliğinden yenilenir.
const COLORS = { ok: '#00C776', warn: '#F6C400', fail: '#FF3B6B', info: '#8E8EA8' }
const MARK = { ok: '✓', warn: '!', fail: '✕', info: 'i' }

export default function ReadinessCard({ matchId, onOpenTab, refreshKey }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [open, setOpen] = useState(null) // null = otomatik (sorun varsa açık)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!matchId) return
    setBusy(true)
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/readiness`)
      setData(r.data.readiness); setErr(null)
    } catch (e) { setErr(e.response?.data?.message || 'Kontrol listesi alınamadı') }
    setBusy(false)
  }, [matchId])

  useEffect(() => { setData(null); setOpen(null); load() }, [load])
  useEffect(() => { if (refreshKey) load() }, [refreshKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(load, 20000)
    return () => clearInterval(t)
  }, [load])

  const s = data?.summary
  const bad = s ? s.fail + s.warn : 0
  const isOpen = open ?? bad > 0
  const head = !data ? (err || 'Kontrol ediliyor…')
    : s.fail ? `${s.fail} sorun yayında görünür` + (s.warn ? ` · ${s.warn} eksik` : '')
    : s.warn ? `Yayına hazır · ${s.warn} eksik var`
    : 'Yayına hazır'
  const headColor = !data ? '#8E8EA8' : s.fail ? COLORS.fail : s.warn ? COLORS.warn : COLORS.ok
  const groups = data ? [...new Set(data.checks.map((c) => c.group))] : []

  return (
    <div className="card" data-wos-readiness style={{ ...section, borderLeft: `4px solid ${headColor}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <p style={{ ...h2, margin: 0, flex: 1 }}>
          Yayına hazır mı? <span style={{ color: headColor, fontSize: 14, fontWeight: 700, marginLeft: 6 }}>{head}</span>
        </p>
        {s && <span style={{ fontSize: 12, color: '#8E8EA8' }}>{s.ok}/{s.total} tamam</span>}
        <button className="btn-secondary" style={btnSm} disabled={busy} onClick={load}>{busy ? 'Bakılıyor…' : 'Yeniden kontrol et'}</button>
        <button className="btn-secondary" style={btnSm} onClick={() => setOpen(!isOpen)}>{isOpen ? 'Gizle' : 'Ayrıntı'}</button>
      </div>
      {isOpen && data && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginTop: 12 }}>
          {groups.map((g) => (
            <div key={g}>
              <p style={{ fontSize: 11, color: '#8A8A94', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>{g}</p>
              <div style={{ display: 'grid', gap: 5 }}>
                {data.checks.filter((c) => c.group === g).map((c) => (
                  <div key={c.key} data-wos-check={c.key} data-status={c.status} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#0A0A12', border: '1px solid #242322', borderRadius: 8, padding: '7px 9px' }}>
                    <span style={{ flexShrink: 0, width: 20, height: 20, borderRadius: '50%', background: COLORS[c.status], color: '#0D0D14', fontSize: 12, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{MARK[c.status]}</span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: '#E2E2F0', lineHeight: 1.4 }}>
                      {c.label}
                      {c.detail ? <span style={{ display: 'block', fontSize: 11, color: c.status === 'ok' ? '#8E8EA8' : COLORS[c.status] }}>{c.detail}</span> : null}
                    </span>
                    {c.status !== 'ok' && c.fixTab && onOpenTab ? (
                      <button className="btn-secondary" style={{ ...btnSm, padding: '3px 9px', fontSize: 11 }} onClick={() => onOpenTab(c.fixTab)}>Düzelt</button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
