import { useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'

// 2026-12-21 (B8) — telefon kumandası: QR'ı telefon kamerasıyla okutun, açılan sayfadan sahne değiştirin,
// Canlı maç katmanlarını açıp kapatın, teknik ara başlatıp bitirin. Sayfa pages/broadcast/kumanda/[token].js.
export default function PhoneRemoteCard({ tournamentId }) {
  const [hours, setHours] = useState(12)
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const local = /\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin)

  const make = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/phone-remote`, { origin, expiresInHours: Number(hours) })
      setRes(r.data)
    } catch (e) { toast.error(e.response?.data?.message || 'Üretilemedi') }
    setBusy(false)
  }

  return (
    <div className="card" style={section}>
      <p style={h2}>Telefon kumandası</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
        Yayını telefondan yönetin: sahne seçme ve yayına alma, Canlı maç katmanlarını açıp kapatma, teknik ara. Skor ve maç durumu telefondan değişmez.
        QR’ı telefonun kamerasıyla okutun. Link bir anahtar içerir, kimseyle paylaşmayın; “OBS linkleri” listesinden iptal edilebilir, en fazla 2 cihazda çalışır.
      </p>
      {local && (
        <p style={{ fontSize: 12, color: '#B8B8C0', marginBottom: 10, lineHeight: 1.5 }}>
          QR, bu bilgisayarın yerel ağ adresiyle üretilir. Telefon bilgisayarla aynı Wi-Fi ağında olmalı.
        </p>
      )}
      {res?.lanAddress && (
        <p style={{ fontSize: 12, color: '#B8B8C0', marginBottom: 10 }}>Telefonun açacağı adres: {res.url.replace(/\/broadcast\/kumanda\/.*/, '')}</p>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="input" type="number" min={1} max={168} value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 80 }} />
        <span style={{ fontSize: 12, color: '#8E8EA8' }}>saat geçerli</span>
        <button className="btn-primary" style={btnSm} disabled={busy} onClick={make}>{res ? 'Yeni QR üret' : 'QR üret'}</button>
      </div>
      {res && (
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
          <img src={res.qr} alt="Telefon kumandası QR" width={180} height={180} style={{ background: '#fff', borderRadius: 8, padding: 6 }} />
          <div style={{ flex: 1, minWidth: 220 }}>
            <p style={{ fontSize: 12, color: '#8E8EA8', marginBottom: 6 }}>Geçerlilik: {res.expiresAt ? new Date(res.expiresAt).toLocaleString('tr-TR') : 'süresiz'}</p>
            <button className="btn-secondary" style={btnSm} onClick={() => navigator.clipboard?.writeText(res.url).then(() => toast.success('Link kopyalandı'))}>Linki kopyala</button>
          </div>
        </div>
      )}
    </div>
  )
}
