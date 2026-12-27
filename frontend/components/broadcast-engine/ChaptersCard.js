import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2 } from './styles'

// 2026-12-21 (B7) — YouTube bölüm listesi: seçilen günün sahne geçişlerinden "00:12:30 Maç 1 · Erangel"
// metni. Video açıklamasına yapıştırılır. Sunucu lib/broadcastChapters.js; sahne geçmişi bu özellikle
// birlikte tutulmaya başladı (önceki günlerin listesi boş çıkar).
const todayIst = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)

export default function ChaptersCard({ tournamentId }) {
  const [date, setDate] = useState(todayIst())
  const [start, setStart] = useState('')
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const q = new URLSearchParams({ date })
      if (start) q.set('start', start)
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/chapters?${q}`)
      setData(r.data)
    } catch (e) { toast.error(e.response?.data?.message || 'Liste alınamadı') }
    setBusy(false)
  }, [tournamentId, date, start])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  const copy = () => {
    if (!data?.text) return
    navigator.clipboard?.writeText(data.text).then(() => toast.success('Kopyalandı — YouTube video açıklamasına yapıştırın')).catch(() => toast.error('Kopyalanamadı'))
  }

  return (
    <div className="card" style={section}>
      <p style={h2}>YouTube bölüm listesi</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
        Yayındaki sahne her değiştiğinde zamanı kaydedilir. Yayın bitince günü seçin, OBS’te “Yayını başlat”a bastığınız saati girin ve metni kopyalayıp video açıklamasına yapıştırın. YouTube en az 3 bölüm ister; 10 saniyeden kısa sahneler atlanır.
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={label}>Gün</span>
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 160 }} />
        <span style={label}>Yayın başlangıcı</span>
        <input className="input" type="time" step="1" value={start} onChange={(e) => setStart(e.target.value)} style={{ width: 130 }} />
        <button className="btn-secondary" style={btnSm} disabled={busy} onClick={load}>Yenile</button>
        <button className="btn-primary" style={btnSm} disabled={!data?.text} onClick={copy}>Kopyala</button>
      </div>
      {data?.warnings?.length ? (
        <ul style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 12, color: '#F6C400' }}>{data.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      ) : null}
      <textarea className="input" readOnly value={data?.text || (data ? 'Bu gün için sahne kaydı yok.' : 'Yükleniyor…')}
        style={{ width: '100%', minHeight: 160, fontFamily: 'monospace', fontSize: 13, whiteSpace: 'pre' }} />
    </div>
  )
}
