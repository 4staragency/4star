import { useState, useEffect, useCallback } from 'react'
import api, { getUser } from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'

// yayın motoru şartnamesi madde 1 — "PUBG MOBILE Veri Merkezi". Gerçek PCOB bağlantı
// bilgisi verilmediği için OFFICIAL_PCOB seçilirse backend her zaman
// NOT_CONFIGURED/501 döner (bkz. backend/lib/pubgAdapters/officialPcobAdapter.js)
// — sadece MOCK/MANUAL/REPLAY_FILE gerçekten çalışır.
// 2026-11-22 Paket 4 — OFFICIAL_PCOB elle seçilebilir listeden çıkarıldı: bağlantı
// bilgisi olmadığı için her zaman başarısız oluyordu. Gerçek PCOB verisi
// tools/wos-data-collector üzerinden gelir ve bu tip otomatik atanır.
const ADAPTER_TYPES = ['MOCK', 'MANUAL', 'REPLAY_FILE']

const STATUS_COLORS = {
  CONNECTED: '#00C776',
  CONNECTING: 'var(--brand)',
  RECONNECTING: 'var(--brand)',
  DEGRADED: '#F5A623',
  DISCONNECTED: '#8A8A94',
  FAILED: '#FF3B6B',
  MANUAL_MODE: '#9999BB',
  NOT_CONFIGURED: '#8A8A94',
}

export default function PubgDataCenterPanel({ matchId, tournamentId }) {
  const [dataSource, setDataSource] = useState(null)
  const [loading, setLoading] = useState(false)
  const [adapterType, setAdapterType] = useState('MOCK')
  const [tickMs, setTickMs] = useState(4000)
  const [sourceMatchId, setSourceMatchId] = useState('')
  const [rawEvents, setRawEvents] = useState([])
  const [showRaw, setShowRaw] = useState(false)

  // Faz 2 — Data Collector token yönetimi (overlay token paneliyle aynı desen)
  const [collectorTokens, setCollectorTokens] = useState([])
  const [collectorTokenLabel, setCollectorTokenLabel] = useState('')
  const [lastCollectorToken, setLastCollectorToken] = useState(null)

  const fetchStatus = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/data-source`)
      setDataSource(r.data.dataSource)
    } catch (e) {}
  }, [matchId])

  useEffect(() => {
    fetchStatus()
    if (!matchId) return
    const interval = setInterval(fetchStatus, 5000)
    return () => clearInterval(interval)
  }, [matchId, fetchStatus])

  const fetchRawEvents = async () => {
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/data-source/raw-events?limit=30`)
      setRawEvents(r.data.events || [])
    } catch (e) { toast.error('Ham olaylar yüklenemedi') }
  }

  const toggleRaw = () => {
    const next = !showRaw
    setShowRaw(next)
    if (next) fetchRawEvents()
  }

  const fetchCollectorTokens = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/collector-tokens`)
      setCollectorTokens(r.data.tokens || [])
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => { fetchCollectorTokens() }, [fetchCollectorTokens])

  const generateCollectorToken = async () => {
    if (!tournamentId) return
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/collector-token`, { label: collectorTokenLabel })
      setLastCollectorToken(r.data)
      setCollectorTokenLabel('')
      fetchCollectorTokens()
      toast.success('Collector token üretildi — wos-data-collector .env dosyasına kopyalayın (bir daha gösterilmeyecek)')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const revokeCollectorToken = async (tokenId) => {
    try {
      await api.delete(`/broadcast/tournaments/${tournamentId}/collector-tokens/${tokenId}`)
      toast.success('Collector token iptal edildi')
      fetchCollectorTokens()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  // Yol haritası Faz 6, #36 "Admin: Kaynak onaylama" — strictAdminOnly
  // (backend'deki AYNI kısıt, moderatör yetersiz) — org OWNER'ı kendi
  // kaynağının onayını değiştiremez, sadece admin/süper admin.
  const isStrictAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(getUser()?.role)
  const setTokenApproval = async (tokenId, approved) => {
    try {
      await api.patch(`/broadcast/admin/collector-tokens/${tokenId}/approval`, { approved })
      toast.success(approved ? 'Kaynak onaylandı' : 'Kaynak onayı geri alındı')
      fetchCollectorTokens()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const runAction = async (path, body, successMsg) => {
    if (!matchId) return
    setLoading(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/data-source/${path}`, body || {})
      if (successMsg) toast.success(successMsg)
      await fetchStatus()
      if (showRaw) fetchRawEvents()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setLoading(false)
  }

  const connect = () => runAction('connect', {
    adapterType,
    config: adapterType === 'MOCK' ? { tickMs } : adapterType === 'REPLAY_FILE' ? { sourceMatchId: sourceMatchId.trim() } : {},
  }, 'Veri kaynağına bağlanıldı')
  const mockStart = () => runAction('mock-start', { tickMs }, 'Mock maç başlatıldı')
  const startReplay = () => {
    if (!sourceMatchId.trim()) return toast.error('Kaynak maç ID girin')
    runAction('replay', { sourceMatchId: sourceMatchId.trim() }, 'Replay başlatıldı')
  }
  const disconnect = () => runAction('disconnect', {}, 'Bağlantı kesildi')
  const reconnect = () => runAction('reconnect', {}, 'Yeniden bağlanıldı')
  const pauseSource = () => runAction('pause', {}, 'Veri akışı duraklatıldı')
  const resumeSource = () => runAction('resume', {}, 'Veri akışı devam ediyor')

  if (!matchId) return null

  const status = dataSource?.connectionStatus || 'DISCONNECTED'

  return (
    <div className="card" style={section}>
      <p style={h2}>Test verisi (sahte maç, elle giriş, eski maçı tekrar oynatma)</p>
      <p style={{ fontSize: 12, color: '#F6C400', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>Gerçek PUBG Mobile (PCOB) bağlantısı yok. Gerçek maçta veri Yapay zekâ gözlemciden gelir. Buradaki sahte maç seçili maça yazar: yalnız deneme maçında kullanın.</p>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14, fontSize: 12, color: '#9999BB' }}>
        <span>Durum: <b style={{ color: STATUS_COLORS[status] || '#9999BB' }}>{status}</b></span>
        <span>Adapter: {dataSource?.adapterType || '—'}</span>
        <span>Paket: {dataSource?.packetCount ?? 0}</span>
        <span>Hatalı paket: {dataSource?.errorPacketCount ?? 0}</span>
        <span>Yeniden bağlanma: {dataSource?.reconnectCount ?? 0}</span>
        <span>Son veri: {dataSource?.lastEventAt ? new Date(dataSource.lastEventAt).toLocaleTimeString('tr-TR') : '—'}</span>
        <span>Oyuncu/Takım: {dataSource?.playerCount ?? '—'} / {dataSource?.teamCount ?? '—'}</span>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
        <div>
          <label style={label}>Veri Kaynağı</label>
          <select className="input" style={{ width: 150 }} value={adapterType} onChange={e => setAdapterType(e.target.value)}>
            {ADAPTER_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        {adapterType === 'MOCK' && (
          <div>
            <label style={label}>Tick (ms)</label>
            <input className="input" type="number" style={{ width: 100 }} value={tickMs} onChange={e => setTickMs(parseInt(e.target.value) || 4000)} />
          </div>
        )}
        {adapterType === 'REPLAY_FILE' && (
          <div>
            <label style={label}>Kaynak Maç ID</label>
            <input className="input" style={{ width: 220 }} value={sourceMatchId} onChange={e => setSourceMatchId(e.target.value)} placeholder="replay edilecek maçın ID'si" />
          </div>
        )}
        <button className="btn-primary" style={btnSm} disabled={loading} onClick={connect}>Bağlan</button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="btn-secondary" style={btnSm} disabled={loading} onClick={mockStart}>▶ Mock Maç Başlat</button>
        <button className="btn-secondary" style={btnSm} disabled={loading || !sourceMatchId.trim()} onClick={startReplay}>⏵ Replay Oynat</button>
        <button className="btn-secondary" style={btnSm} disabled={loading} onClick={pauseSource}>⏸ Duraklat</button>
        <button className="btn-secondary" style={btnSm} disabled={loading} onClick={resumeSource}>▶ Devam Ettir</button>
        <button className="btn-secondary" style={btnSm} disabled={loading} onClick={reconnect}>↻ Yeniden Bağlan</button>
        <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} disabled={loading} onClick={disconnect}>✕ Bağlantıyı Kes</button>
        <button className="btn-secondary" style={btnSm} onClick={toggleRaw}>{showRaw ? 'Ham Akışı Kapat' : 'Ham Olay Akışını Aç'}</button>
      </div>

      {showRaw && (
        <div style={{ display: 'grid', gap: 4, maxHeight: 220, overflowY: 'auto', background: '#0D0D14', padding: 10, borderRadius: 6 }}>
          {rawEvents.length === 0 && <span style={{ fontSize: 12, color: '#8A8A94' }}>Henüz ham olay yok</span>}
          {rawEvents.map(e => (
            <div key={e.id} style={{ fontSize: 11, color: '#9999BB', display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{e.eventType} {e.processingError ? '⚠' : e.processed ? '✓' : '…'}</span>
              <span>{new Date(e.receivedAt).toLocaleTimeString('tr-TR')}</span>
            </div>
          ))}
        </div>
      )}

      {dataSource?.collectorVersion !== undefined && (dataSource?.collectorVersion || dataSource?.collectorPendingCount != null) && (
        <p style={{ fontSize: 12, color: '#9999BB', marginTop: 12 }}>
          Veri toplayıcı: v{dataSource?.collectorVersion || '—'} · Bekleyen paket: {dataSource?.collectorPendingCount ?? '—'}
        </p>
      )}

      {tournamentId && (
        <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #242322' }}>
          <p style={{ ...label, fontSize: 13, fontWeight: 700, color: '#E2E2F0', marginBottom: 8 }}>Canlı Veri Girişi Webhook&apos;u (Genel)</p>
          <p style={{ fontSize: 11, color: '#8A8A94', marginBottom: 10 }}>
            Kendi <code>tools/wos-data-collector</code> aracı İÇİN olduğu kadar, HERHANGİ bir oyunun üçüncü parti veri toplama aracı için de kullanılabilir — sadece <code>eventType</code>/<code>sourceEventId</code> alanlarıyla <code>POST /api/broadcast/matches/:matchId/collector/events</code>&apos;e Bearer token ile veri gönderin, PUBG&apos;ye özel bir şema zorunlu değil. Turnuva bazlı, çerez/oturum gerektirmez.
          </p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <input className="input" placeholder="token etiketi (ör. Stüdyo-1)" style={{ width: 200 }} value={collectorTokenLabel} onChange={e => setCollectorTokenLabel(e.target.value)} />
            <button className="btn-primary" style={btnSm} onClick={generateCollectorToken}>+ Collector Token Üret</button>
          </div>
          {lastCollectorToken && (
            <p style={{ fontSize: 12, color: '#00C776', marginBottom: 10, wordBreak: 'break-all' }}>
              Token: <code>{lastCollectorToken.token}</code> — bir daha gösterilmeyecek, <code>tools/wos-data-collector/.env</code>&apos;e kopyalayın.
            </p>
          )}
          <div style={{ display: 'grid', gap: 4 }}>
            {collectorTokens.map(t => (
              <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: t.revokedAt ? '#555' : '#9999BB' }}>
                <span>
                  {t.label || 'etiketsiz'} — {t.revokedAt ? 'İPTAL EDİLDİ' : 'aktif'} {t.lastUsedAt ? `· son kullanım ${new Date(t.lastUsedAt).toLocaleString('tr-TR')}` : ''}
                  {!t.isApproved && <span style={{ color: '#FF3B6B', fontWeight: 700 }}> · ONAY GERİ ALINDI (veri gönderemez)</span>}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {isStrictAdmin && !t.revokedAt && (
                    <button className="btn-secondary" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => setTokenApproval(t.id, !t.isApproved)}>
                      {t.isApproved ? 'Onayı Geri Al' : 'Onayla'}
                    </button>
                  )}
                  {!t.revokedAt && <button className="btn-secondary" style={{ ...btnSm, padding: '2px 8px' }} onClick={() => revokeCollectorToken(t.id)}>İptal Et</button>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
