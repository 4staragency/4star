import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, section, h2 } from './styles'

// İkinci tur Faz H (yayın motoru v2 şartnamesi bölüm 40 — raporlama). Yeni bir veri
// kaynağı YOK — backend mevcut BroadcastMatchPlayer/BroadcastMatchEvent/
// AdminLog satırlarından türetiyor (bkz. routes/broadcast.js reports.*).
// CSV indirme, axios blob response ile yapılır (JSON API client'ının
// varsayılan response type'ını GEÇİCİ olarak override eder).
const REPORTS = [
  { key: 'kills', label: 'Kill/Hasar Raporu' },
  { key: 'penalties', label: 'Ceza/DQ/WO Raporu' },
  { key: 'audit', label: 'Audit Raporu' },
]

export default function ReportsPanel({ tournamentId }) {
  const downloadCsv = async (reportKey, label) => {
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/reports/${reportKey}`, {
        params: { format: 'csv' }, responseType: 'blob',
      })
      const url = window.URL.createObjectURL(new Blob([r.data]))
      const a = document.createElement('a')
      a.href = url
      a.download = `${reportKey}-${tournamentId}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.URL.revokeObjectURL(url)
      toast.success(`${label} indirildi`)
    } catch (e) { toast.error('Rapor indirilemedi') }
  }

  if (!tournamentId) return null

  return (
    <div className="card" style={section}>
      <p style={h2}>Raporlama</p>
      <p style={{ fontSize: 11, color: '#5C5C66', marginBottom: 12 }}>
        Turnuvanın TÜM maçları için — CSV olarak indirir.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {REPORTS.map((r) => (
          <button key={r.key} className="btn-secondary" style={btnSm} onClick={() => downloadCsv(r.key, r.label)}>
            ⬇ {r.label}
          </button>
        ))}
      </div>
    </div>
  )
}
