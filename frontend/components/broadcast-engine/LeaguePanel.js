import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom'

// 2026-12-22 (F1) — lig / sezon: bu turnuvayı bir lige bağla (ya da yeni lig aç), birden fazla turnuvanın
// toplam sıralamasını gör. Yayın ekranı: "Lig sıralaması" (lig). Yalnız kesinleşmiş maçlar sayılır.
export default function LeaguePanel({ tournamentId }) {
  const [data, setData] = useState(null)
  const [mode, setMode] = useState('points')
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    if (!tournamentId) return
    api.get(`/broadcast/tournaments/${tournamentId}/league`, { params: { mode } })
      .then((r) => setData(r.data))
      .catch((e) => { setData({ error: e.response?.data?.message || 'Yüklenemedi', code: e.response?.data?.code }) })
  }, [tournamentId, mode])
  useEffect(() => { load() }, [load])

  const assign = async (body, okMsg) => {
    setBusy(true)
    try {
      await api.put(`/broadcast/tournaments/${tournamentId}/league`, body)
      toast.success(okMsg); setNewName(''); load()
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') } finally { setBusy(false) }
  }

  if (data?.error) {
    return (
      <div style={section}>
        <h2 style={h2}>Lig / sezon</h2>
        <div style={{ color: '#C8C8DC', fontSize: 13 }}>{data.error}</div>
      </div>
    )
  }
  const table = data?.table

  return (
    <div style={section}>
      <h2 style={h2}>Lig / sezon</h2>
      <div style={{ fontSize: 12, color: '#9A9AB0', marginBottom: 10 }}>
        Birden fazla turnuvayı aynı lige bağla; puanlar turnuvalar boyunca toplanır. Yalnız kesinleşmiş maçlar sayılır.
        Misafir (siteye kayıtsız) takımlar adlarıyla eşlenir. Yayın ekranı: Sonuç ekranları içinde “Lig sıralaması”.
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <label style={{ fontSize: 13 }}>Bu turnuvanın ligi:</label>
        <select value={data?.circuitId || ''} disabled={busy || !data} onChange={(e) => assign({ circuitId: e.target.value || null }, e.target.value ? 'Lige bağlandı' : 'Ligden çıkarıldı')} style={{ padding: '6px 8px', background: '#0A0A12', color: '#fff', border: '1px solid #302F2E', borderRadius: 6 }}>
          <option value="">Lig yok</option>
          {(data?.options || []).map((o) => <option key={o.id} value={o.id}>{o.name} ({o._count?.tournaments || 0} turnuva)</option>)}
        </select>
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Yeni lig adı (ör. Kış Ligi 2027)" maxLength={80} style={{ padding: '6px 8px', background: '#0A0A12', color: '#fff', border: '1px solid #302F2E', borderRadius: 6, minWidth: 220 }} />
        <button type="button" className="btn-secondary" style={btnSm} disabled={busy || newName.trim().length < 3} onClick={() => assign({ newName: newName.trim() }, 'Lig açıldı ve turnuva bağlandı')}>Yeni lig aç ve bağla</button>
      </div>

      {table && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
            <b>{keepText(table.circuit.name)}</b>
            <span style={{ fontSize: 12, color: '#9A9AB0' }}>{table.tournaments.length} turnuva</span>
            <span style={{ flex: 1 }} />
            <button type="button" className={mode === 'points' ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => setMode('points')}>Puan toplamı</button>
            <button type="button" className={mode === 'rank' ? 'btn-primary' : 'btn-secondary'} style={btnSm} onClick={() => setMode('rank')} title="Her turnuvadaki sıraya göre: 1. 100, 2. 60, 3. 40, 4. 30, 5. 20, 6. 15, 7. 10, 8. 5">Sıra puanı</button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ color: '#9A9AB0', textAlign: 'left' }}>
                  <th style={{ padding: 6 }}>#</th><th style={{ padding: 6 }}>Takım</th>
                  {table.tournaments.map((t) => <th key={t.id} style={{ padding: 6, whiteSpace: 'nowrap' }} title={t.name}>{t.name.length > 14 ? t.name.slice(0, 13) + '…' : t.name}</th>)}
                  <th style={{ padding: 6 }}>Kill</th><th style={{ padding: 6 }}>WWCD</th><th style={{ padding: 6 }}>Puan</th>
                </tr>
              </thead>
              <tbody>
                {table.ranking.map((r) => (
                  <tr key={r.rank} style={{ borderTop: '1px solid #282726' }}>
                    <td style={{ padding: 6, fontWeight: 800 }}>{r.rank}</td>
                    <td style={{ padding: 6 }}>{keepText(r.teamName)}</td>
                    {table.tournaments.map((t) => <td key={t.id} style={{ padding: 6, color: r.per[t.id] ? '#fff' : '#555' }}>{r.per[t.id] ? `${r.per[t.id].points} (${r.per[t.id].rank}.)` : '—'}</td>)}
                    <td style={{ padding: 6 }}>{r.kills}</td><td style={{ padding: 6 }}>{r.wins}</td>
                    <td style={{ padding: 6, fontWeight: 800, color: 'var(--brand)' }}>{r.points}</td>
                  </tr>
                ))}
                {!table.ranking.length && <tr><td colSpan={5 + table.tournaments.length} style={{ padding: 10, color: '#9A9AB0' }}>Ligdeki turnuvalarda henüz kesinleşmiş maç yok.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
