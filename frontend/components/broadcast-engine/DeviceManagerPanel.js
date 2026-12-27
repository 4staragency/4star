import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { Smartphone } from 'lucide-react'
import { btnSm, label, section, h2 } from './styles'

// Masaüstü uygulaması Uygulaması — Faz M-A. `ObsBridgePanel.js` ile AYNI desen
// (token/secret üretme + liste + iptal + komut gönderme) — farkı, burada
// üretilen TEK secret masaüstü uygulamasının kurulum sihirbazına yapıştırılır
// ve hem OBS uzaktan kontrolünü hem PUBG veri toplamayı birden etkinleştirir.
// Mevcut ObsBridgePanel.js/collector token akışı BİLİNÇLİ OLARAK dokunulmadı —
// bağımsız tools/wos-obs-bridge veya tools/wos-data-collector kullanan biri
// için o panel AYNEN çalışmaya devam ediyor.
const STATUS_COLORS = { PENDING: '#F5A623', PAIRED: '#00C776', REVOKED: '#8A8A94' }

export default function DeviceManagerPanel({ tournamentId }) {
  const [devices, setDevices] = useState([])
  const [deviceLabel, setDeviceLabel] = useState('')
  const [lastSecret, setLastSecret] = useState(null)
  const [busy, setBusy] = useState(null)

  const fetchDevices = useCallback(async () => {
    if (!tournamentId) return
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/devices`)
      setDevices(r.data.devices || [])
    } catch (e) {}
  }, [tournamentId])

  useEffect(() => {
    fetchDevices()
    if (!tournamentId) return
    const interval = setInterval(fetchDevices, 8000)
    return () => clearInterval(interval)
  }, [tournamentId, fetchDevices])

  const issueDevice = async () => {
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/devices`, { label: deviceLabel })
      setLastSecret(r.data)
      setDeviceLabel('')
      fetchDevices()
      toast.success('Cihaz eşleştirme kodu üretildi — masaüstü istemcisinin kurulumuna yapıştırın (bir daha gösterilmeyecek)')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  const revokeDevice = async (deviceId) => {
    try {
      await api.delete(`/broadcast/tournaments/${tournamentId}/devices/${deviceId}`)
      toast.success('Cihaz iptal edildi')
      fetchDevices()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  if (!tournamentId) return null

  return (
    <>
      <div className="card" style={section}>
      <p style={h2}>Masaüstü cihazları</p>
      <p style={{ fontSize: 11, color: '#8A8A94', marginBottom: 10 }}>
        Yayın masaüstü istemcisi — yayın bilgisayarına kurulur, OBS&apos;e ve PUBG veri kaynağına yerelden bağlanır. Tek bir eşleştirme koduyla hem OBS uzaktan kontrolü hem veri toplama etkinleşir.
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <input className="input" placeholder="etiket (ör. Stüdyo-1 PC)" style={{ width: 200 }} value={deviceLabel} onChange={(e) => setDeviceLabel(e.target.value)} />
        <button className="btn-primary" style={btnSm} onClick={issueDevice}>+ Eşleştirme Kodu Üret</button>
      </div>
      {lastSecret && (
        <p style={{ fontSize: 12, color: '#00C776', marginBottom: 12, wordBreak: 'break-all' }}>
          Kod: <code>{lastSecret.secret}</code> — bir daha gösterilmeyecek.
        </p>
      )}

      {devices.some(d => d.status === 'PAIRED') && (
        <Link href={`/broadcast-quick/${tournamentId}`} target="_blank" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--brand)', textDecoration: 'none', marginBottom: 12 }}>
          <Smartphone size={14} /> Mobil Hızlı Kumanda (kayıt/yayın başlat-durdur) — telefonunuzda açın
        </Link>
      )}

      <div style={{ display: 'grid', gap: 10 }}>
        {devices.length === 0 && <span style={{ fontSize: 12, color: '#8A8A94' }}>Henüz eşleştirilmiş cihaz yok</span>}
        {devices.map((d) => (
          <div key={d.id} style={{ background: '#0D0D14', borderRadius: 8, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 13, color: '#E2E2F0' }}>
              {d.label || 'etiketsiz'} {d.hostname ? `· ${d.hostname}` : ''} {d.deviceVersion ? `· v${d.deviceVersion}` : ''}
            </span>
            <span style={{ fontSize: 12, color: STATUS_COLORS[d.status] || '#8A8A94' }}>
              {d.status}{d.status === 'PAIRED' ? ` — OBS: ${d.obsConnected ? 'bağlı' : 'kopuk'} · Veri: ${d.collectorConnected ? 'bağlı' : 'kopuk'}` : ''}
            </span>
            {d.status !== 'REVOKED' && (
              <button className="btn-secondary" style={{ ...btnSm, padding: '2px 8px' }} disabled={busy === d.id} onClick={() => revokeDevice(d.id)}>İptal Et</button>
            )}
          </div>
        ))}
      </div>
      </div>
    </>
  )
}
