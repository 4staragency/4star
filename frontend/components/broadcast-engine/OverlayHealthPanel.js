import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, section, h2 } from './styles'

// İkinci tur Faz D (yayın motoru v2 şartnamesi bölüm 24 — Overlay Sağlık Merkezi).
// HealthPanel.js'in toplu/özet görünümünden farklı: burada OTURUM bazlı liste
// var (her bağlı OBS Browser Source ayrı bir satır) — hangi sahne, ne zaman
// bağlandı, FPS/çözünürlük ne, gerekirse tek tek yeniden yükle/cache temizle.
export default function OverlayHealthPanel({ tournamentId }) {
  const [sessions, setSessions] = useState([])
  const [busyId, setBusyId] = useState(null)

  const fetchSessions = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/overlay-sessions`)
      setSessions(r.data.sessions)
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => {
    fetchSessions()
    if (!tournamentId) return
    const interval = setInterval(fetchSessions, 10000)
    return () => clearInterval(interval)
  }, [tournamentId, fetchSessions])

  const sendCommand = async (sessionId, command) => {
    setBusyId(sessionId)
    try {
      await api.post(`/broadcast/overlay-sessions/${sessionId}/command`, { command })
      toast.success(command === 'RELOAD' ? 'Yeniden yükleme komutu gönderildi' : 'Cache temizleme komutu gönderildi')
    } catch (e) {
      toast.error(e.response?.data?.message || 'Overlay yanıt vermedi')
    }
    setBusyId(null)
  }

  if (!tournamentId) return null

  const active = sessions.filter((s) => !s.disconnectedAt)
  const recentlyDisconnected = sessions.filter((s) => s.disconnectedAt)

  return (
    <div className="card" style={section}>
      <p style={h2}>Bağlı ekranlar</p>
      {sessions.length === 0 ? (
        <p style={{ fontSize: 12, color: '#5C5C66' }}>Bağlı overlay yok</p>
      ) : (
        <div style={{ display: 'grid', gap: 6 }}>
          {active.map((s) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, background: '#0D0D14', padding: '8px 10px', borderRadius: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#00C776', flexShrink: 0 }} />
              <span style={{ color: '#E2E2F0', width: 130 }}>{s.scene || '(sahne bilinmiyor)'}</span>
              <span style={{ color: '#9999BB' }}>{s.fps != null ? `${s.fps} FPS` : '— FPS'}</span>
              <span style={{ color: '#9999BB' }}>{s.resolutionW && s.resolutionH ? `${s.resolutionW}×${s.resolutionH}` : '—'}</span>
              <span style={{ color: '#8A8A94' }}>bağlandı: {new Date(s.connectedAt).toLocaleTimeString('tr-TR')}</span>
              <span style={{ color: '#8A8A94' }}>{s.ip || ''}</span>
              <button className="btn-secondary" style={btnSm} disabled={busyId === s.id} onClick={() => sendCommand(s.id, 'RELOAD')}>Yeniden Yükle</button>
              <button className="btn-secondary" style={btnSm} disabled={busyId === s.id} onClick={() => sendCommand(s.id, 'CLEAR_CACHE')}>Cache Temizle</button>
            </div>
          ))}
          {recentlyDisconnected.map((s) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, background: '#0D0D14', padding: '8px 10px', borderRadius: 6, opacity: 0.6 }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#FF3B6B', flexShrink: 0 }} />
              <span style={{ color: '#9999BB', width: 130 }}>{s.scene || '(sahne bilinmiyor)'}</span>
              <span style={{ color: '#8A8A94' }}>koptu: {new Date(s.disconnectedAt).toLocaleTimeString('tr-TR')}</span>
            </div>
          ))}
        </div>
      )}
      <p style={{ fontSize: 10, color: '#5C5C66', marginTop: 8 }}>FPS gerçek ölçümdür (requestAnimationFrame sayacı, 10sn&apos;lik pencere) · 10sn&apos;de bir otomatik yenilenir</p>
    </div>
  )
}
