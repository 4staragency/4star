import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import { section, h2 } from './styles'

// Aşama 4 — panel-içi audit log. Genel /admin/logs sayfasından farklı olarak
// SADECE bu turnuva/maça ait broadcast eylemlerini gösterir (entity/entityId
// filtresi — adminExtra.js GET /logs'a bu aşamada eklendi). Not: manuel
// düzeltme/DQ logları entity=BroadcastMatchTeam (teamId) ile kaydedildiği için
// bu panelde YOK — genel /admin/logs sayfasında hâlâ görülebilir, bu bilinçli
// bir kapsam sınırı (matchTeamId listesi çıkarıp ayrı sorgu atmak yerine en
// kritik eylemler — finalize/rollback/take/incident/token — önceliklendirildi).
export default function AuditLogPanel({ tournamentId, matchId }) {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(false)

  const fetchLogs = useCallback(async () => {
    if (!tournamentId) return
    setLoading(true)
    try {
      const [matchLogs, tokenLogs] = await Promise.all([
        matchId ? api.get('/manage/audit-log', { params: { entity: 'BroadcastMatch', entityId: matchId, limit: 30 } }) : Promise.resolve({ data: { logs: [] } }),
        api.get('/manage/audit-log', { params: { entity: 'Tournament', entityId: tournamentId, limit: 50 } }),
      ])
      const combined = [
        ...(matchLogs.data.logs || []),
        ...(tokenLogs.data.logs || []).filter(l => l.action.startsWith('BROADCAST_')),
      ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      setLogs(combined)
    } catch (e) { /* sessizce boş bırak — panel isteğe bağlı bir kolaylık */ }
    setLoading(false)
  }, [tournamentId, matchId])

  useEffect(() => { fetchLogs() }, [fetchLogs])

  return (
    <div className="card" style={section}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <p style={{ ...h2, marginBottom: 0 }}>📋 Yayın Audit Log&apos;u</p>
        <button className="btn-secondary" style={{ fontSize: 11, padding: '4px 10px' }} onClick={fetchLogs}>↻ Yenile</button>
      </div>
      {loading && <p style={{ fontSize: 12, color: '#8A8A94' }}>Yükleniyor...</p>}
      {!loading && logs.length === 0 && <p style={{ fontSize: 12, color: '#8A8A94' }}>Henüz kayıt yok.</p>}
      <div style={{ display: 'grid', gap: 6, maxHeight: 320, overflowY: 'auto' }}>
        {logs.map(l => (
          <div key={l.id} style={{ fontSize: 12, color: '#9999BB', background: '#0D0D14', padding: '8px 10px', borderRadius: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ color: '#E2E2F0', fontWeight: 600 }}>{l.action}</span>
              <span style={{ color: '#555', whiteSpace: 'nowrap' }}>{new Date(l.createdAt).toLocaleString('tr-TR')}</span>
            </div>
            <div style={{ marginTop: 2 }}>{l.admin?.username || 'sistem'} — {l.detail}</div>
            {(l.before || l.after) && (
              <div style={{ marginTop: 4, display: 'flex', gap: 10, fontSize: 11, color: '#8A8A94', fontFamily: 'monospace' }}>
                {l.before && <span>önce: {l.before}</span>}
                {l.after && <span>sonra: {l.after}</span>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
