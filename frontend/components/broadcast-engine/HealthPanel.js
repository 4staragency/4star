import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import { section, h2 } from './styles'

// 4WOS yayın motoru — Faz 5 (Sistem Sağlık Paneli, yayın motoru şartnamesi madde 21).
// Yeni bir izleme altyapısı İCAT EDİLMEDİ — Faz 1-3'te zaten yazılan
// BroadcastDataSource/BroadcastObsBridge/BroadcastOverlayToken satırlarından
// tek ekranda özet çıkarır. Yeşil/sarı/turuncu/kırmızı renk kuralı.
const DOT = { OK: '#00C776', WARN: '#F5A623', BAD: '#FF3B6B', OFF: '#8A8A94' }

function StatusDot({ level }) {
  return <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: DOT[level] || DOT.OFF, marginRight: 6 }} />
}

function dataSourceLevel(ds) {
  if (!ds) return 'OFF'
  if (['CONNECTED', 'MANUAL_MODE'].includes(ds.connectionStatus)) return 'OK'
  if (['CONNECTING', 'RECONNECTING', 'DEGRADED'].includes(ds.connectionStatus)) return 'WARN'
  return 'BAD' // FAILED | NOT_CONFIGURED | DISCONNECTED
}

export default function HealthPanel({ matchId }) {
  const [health, setHealth] = useState(null)

  const fetchHealth = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/health`)
      setHealth(r.data.health)
    } catch (e) {}
  }, [matchId])

  useEffect(() => {
    fetchHealth()
    if (!matchId) return
    const interval = setInterval(fetchHealth, 10000)
    return () => clearInterval(interval)
  }, [matchId, fetchHealth])

  if (!matchId || !health) return null

  const dbLevel = health.database === 'OK' ? 'OK' : 'BAD'
  const wsLevel = health.websocketClients == null ? 'OFF' : health.websocketClients > 0 ? 'OK' : 'WARN'
  const dsLevel = dataSourceLevel(health.dataSource)
  const collectorActive = !!health.dataSource?.collectorVersion
  const collectorLevel = !collectorActive ? 'OFF' : health.dataSource?.errorPacketCount > 0 ? 'WARN' : 'OK'
  const connectedBridges = (health.obsBridges || []).filter((b) => b.connectionStatus === 'CONNECTED').length
  const bridgeLevel = health.obsBridges?.length ? (connectedBridges > 0 ? 'OK' : 'BAD') : 'OFF'

  const rows = [
    { label: 'Backend', level: 'OK', detail: health.backend },
    { label: 'Veritabanı', level: dbLevel, detail: health.database },
    { label: 'WebSocket (bağlı istemci)', level: wsLevel, detail: health.websocketClients ?? '—' },
    { label: 'PUBG Adapter', level: dsLevel, detail: health.dataSource ? `${health.dataSource.adapterType} · ${health.dataSource.connectionStatus}` : 'Bağlı değil' },
    { label: 'Veri toplayıcı', level: collectorLevel, detail: collectorActive ? `v${health.dataSource.collectorVersion} · bekleyen ${health.dataSource.collectorPendingCount ?? 0}` : 'Kullanılmıyor' },
    { label: 'OBS Bridge', level: bridgeLevel, detail: health.obsBridges?.length ? `${connectedBridges}/${health.obsBridges.length} bağlı` : 'Hiç bridge yok' },
    { label: 'Overlay Token', level: health.overlayTokens.active > 0 ? 'OK' : 'OFF', detail: `${health.overlayTokens.active} aktif · ${health.overlayTokens.expired} süresi dolmuş · ${health.overlayTokens.revoked} iptal` },
  ]

  return (
    <div className="card" style={section}>
      <p style={h2}>Sistem Sağlık Paneli</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(240px,1fr))', gap: 8 }}>
        {rows.map((r) => (
          <div key={r.label} style={{ display: 'flex', alignItems: 'center', fontSize: 12, color: '#9999BB', background: '#0D0D14', padding: '8px 10px', borderRadius: 6 }}>
            <StatusDot level={r.level} />
            <span style={{ color: '#E2E2F0', marginRight: 6 }}>{r.label}:</span>
            <span>{r.detail}</span>
          </div>
        ))}
      </div>
      <p style={{ fontSize: 10, color: '#5C5C66', marginTop: 8 }}>
        Son kontrol: {new Date(health.checkedAt).toLocaleTimeString('tr-TR')} · 10sn&apos;de bir otomatik yenilenir
      </p>
    </div>
  )
}
