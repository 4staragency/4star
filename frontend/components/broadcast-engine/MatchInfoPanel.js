import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, label, section, h2 } from './styles'
import { STATUS_LABELS } from './sceneMeta'

// 2026-12-15 (kullanıcı seçimi g11/g8/g7/d3) — "Maç ve Takımlar → Maç bilgileri".
// Harita, gün etiketi, aşama, grup, toplam maç, planlanan saat.
// Sunucu: PATCH /broadcast/matches/:id/info (AdminLog; puana dokunmaz, kesinleşmiş maçta
// da düzeltilebilir). Kaydedince tüm OBS ekranları (maç programı dahil) yenilenir.
const MAPS = ['Erangel', 'Miramar', 'Sanhok', 'Vikendi', 'Livik', 'Karakin', 'Nusa', 'Rondo']

const toLocalInput = (d) => {
  if (!d) return ''
  const x = new Date(d)
  const pad = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`
}

export default function MatchInfoPanel({ matchId, matchState, reloadMatch }) {
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!matchState) return
    setForm({
      mapName: matchState.mapName || '',
      dayLabel: matchState.dayLabel || '',
      stageName: matchState.stageName || '',
      groupId: matchState.groupId || '',
      totalMatches: matchState.totalMatches || 1,
      scheduledAt: toLocalInput(matchState.scheduledAt),
    })
  }, [matchState?.matchId, matchState?.mapName, matchState?.dayLabel, matchState?.stageName, matchState?.groupId, matchState?.totalMatches, matchState?.scheduledAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch) => {
    setBusy(true)
    try {
      await api.patch(`/broadcast/matches/${matchId}/info`, patch)
      toast.success('Maç bilgileri kaydedildi')
      reloadMatch?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
    setBusy(false)
  }

  if (!matchState || !form) return null

  const saveForm = () => save({
    mapName: form.mapName, dayLabel: form.dayLabel, stageName: form.stageName, groupId: form.groupId,
    totalMatches: Number(form.totalMatches) || 1,
    scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
  })

  return (
    <div className="card" style={section}>
      <p style={h2}>Maç bilgileri — Maç {matchState.matchNo}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 12 }}>
        <div>
          <label style={label}>Harita</label>
          <input className="input" list="wos-map-names" data-info="mapName" value={form.mapName} maxLength={40} onChange={(e) => setForm((f) => ({ ...f, mapName: e.target.value }))} style={{ width: '100%' }} />
          <datalist id="wos-map-names">{MAPS.map((m) => <option key={m} value={m} />)}</datalist>
        </div>
        <div>
          <label style={label}>Gün etiketi (ör. 3. GÜN)</label>
          <input className="input" data-info="dayLabel" value={form.dayLabel} maxLength={30} onChange={(e) => setForm((f) => ({ ...f, dayLabel: e.target.value }))} style={{ width: '100%' }} />
        </div>
        <div>
          <label style={label}>Aşama (ör. Grup Aşaması, Final)</label>
          <input className="input" data-info="stageName" value={form.stageName} maxLength={60} onChange={(e) => setForm((f) => ({ ...f, stageName: e.target.value }))} style={{ width: '100%' }} />
        </div>
        <div>
          <label style={label}>Grup (boş = grupsuz)</label>
          <input className="input" data-info="groupId" value={form.groupId} maxLength={30} onChange={(e) => setForm((f) => ({ ...f, groupId: e.target.value }))} style={{ width: '100%' }} />
        </div>
        <div>
          <label style={label}>Toplam maç</label>
          <input className="input" type="number" min={1} max={100} data-info="totalMatches" value={form.totalMatches} onChange={(e) => setForm((f) => ({ ...f, totalMatches: e.target.value }))} style={{ width: '100%' }} />
        </div>
        <div>
          <label style={label}>Planlanan saat</label>
          <input className="input" type="datetime-local" data-info="scheduledAt" value={form.scheduledAt} onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))} style={{ width: '100%' }} />
        </div>
      </div>
      <button type="button" className="btn-primary" data-save-info style={btnSm} disabled={busy} onClick={saveForm}>Kaydet</button>
      <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 6 }}>Bu bilgiler başlıklarda, &quot;Yayın başlıyor&quot; maç programında ve genel sıralamanın aşama/grup ayrımında kullanılır. Puanlara dokunmaz.</p>

      {(matchState.schedule || []).length > 0 && (
        <div style={{ marginTop: 18 }}>
          <span style={label}>Turnuvanın maç programı</span>
          <div style={{ display: 'grid', gap: 4 }}>
            {matchState.schedule.map((m) => (
              <div key={m.id} style={{ display: 'flex', gap: 10, fontSize: 12, color: m.id === matchId ? 'var(--brand)' : '#C8C8DC', background: '#0D0D14', padding: '6px 10px', borderRadius: 6 }}>
                <b style={{ width: 60 }}>Maç {m.matchNo}</b>
                <span style={{ width: 100 }}>{m.mapName || '—'}</span>
                <span style={{ width: 90 }}>{m.dayLabel || ''}</span>
                <span style={{ width: 130 }}>{m.scheduledAt ? new Date(m.scheduledAt).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : ''}</span>
                <span>{STATUS_LABELS[m.status] || m.status}</span>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 11, color: '#8E8EA8', marginTop: 4 }}>Diğer maçları düzenlemek için üstteki listeden o maçı seçin. Günün 6 maçının haritalarını, sırasını ve harita fotoğraflarını &quot;Günün maç programı&quot; sekmesinden ayarlayın.</p>
        </div>
      )}
    </div>
  )
}
