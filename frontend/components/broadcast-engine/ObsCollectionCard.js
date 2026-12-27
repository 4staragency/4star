import { useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'

// 2026-12-22 (A5) — hazır OBS sahne koleksiyonu indir. Dosya; siyah zeminli tam ekran,
// oyun + yayın katmanı ve yalnız oyun sahnelerini ve yapay zekâ katmanlarını içerir.
// İçindeki linkler maç kimliği taşımaz (izlenen maçı sunucu seçer) → turnuva boyunca bir kez kurulur.
export default function ObsCollectionCard({ tournamentId, compact = false, onDone }) {
  const [lite, setLite] = useState(false)
  const [busy, setBusy] = useState(false)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const local = /\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin)

  const download = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/obs-collection`, { origin, lite }, { responseType: 'blob' })
      const cd = r.headers?.['content-disposition'] || ''
      const m = cd.match(/filename="([^"]+)"/)
      const name = m ? decodeURIComponent(m[1]) : '4STAR-Yayin-OBS.json'
      const url = URL.createObjectURL(r.data)
      const a = document.createElement('a')
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast.success('OBS dosyası indirildi')
      onDone?.()
    } catch (e) {
      let msg = 'İndirilemedi'
      try { msg = JSON.parse(await e.response?.data?.text?.())?.message || msg } catch { /* blob değil */ }
      toast.error(msg)
    }
    setBusy(false)
  }

  return (
    <div className={compact ? undefined : 'card'} style={compact ? undefined : section}>
      {!compact && <p style={h2}>Hazır OBS dosyası</p>}
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: compact ? 0 : -6, marginBottom: 10, lineHeight: 1.5 }}>
        OBS’te: <b>Sahne Koleksiyonu → İçe Aktar</b> → indirdiğiniz dosyayı seçin → koleksiyonu açın. Üç sahne hazır gelir:
        tam ekran (başlıyor, sonuçlar, ara), canlı maç (oyun penceresi + yayın katmanı) ve yalnız oyun. Oyun penceresini
        “Oyun Görüntüsü” kaynağında bir kez seçmeniz yeterli. Dosya bir anahtar içerir (30 gün, en fazla 2 cihaz), kimseyle paylaşmayın.
      </p>
      {local && (
        <p style={{ fontSize: 12, color: '#F6C400', marginBottom: 10 }}>
          Paneli “localhost” adresinden açtınız; OBS başka bilgisayardaysa bu adrese ulaşamaz. OBS aynı bilgisayardaysa sorun yok.
        </p>
      )}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, color: '#C8C8DC', display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={lite} onChange={(e) => setLite(e.target.checked)} />
          Hafif mod (zayıf bilgisayar / TV: video arka plan ve ağır efektler kapalı)
        </label>
        <button className="btn-primary" style={btnSm} disabled={busy} onClick={download}>{busy ? 'Hazırlanıyor…' : 'OBS dosyasını indir'}</button>
      </div>
    </div>
  )
}
