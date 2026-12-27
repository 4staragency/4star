import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom'

// 2026-12-22 (F2/F3) — oyuncu arşivi (yalnız kesinleşmiş maçlar) + Excel indirme.
// Kapsam: bu turnuva ya da organizasyonun bütün turnuvaları (prova kopyaları hariç).
export default function PlayerArchivePanel({ tournamentId }) {
  const [scope, setScope] = useState('tournament')
  const [q, setQ] = useState('')
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!tournamentId) return undefined
    let dead = false
    const t = setTimeout(() => {
      api.get(`/broadcast/tournaments/${tournamentId}/player-archive`, { params: { scope, q: q || undefined } })
        .then((r) => { if (!dead) setData(r.data) }).catch((e) => toast.error(e.response?.data?.message || 'Yüklenemedi'))
    }, 300)
    return () => { dead = true; clearTimeout(t) }
  }, [tournamentId, scope, q])

  const download = async () => {
    setBusy(true)
    try {
      const r = await api.get(`/broadcast/tournaments/${tournamentId}/export.xlsx`, { responseType: 'blob' })
      const cd = r.headers?.['content-disposition'] || ''
      const m = cd.match(/filename\*=UTF-8''([^;]+)/)
      const name = m ? decodeURIComponent(m[1]) : 'sonuclar.xlsx'
      const url = URL.createObjectURL(r.data)
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch { toast.error('Excel dosyası hazırlanamadı') }
    setBusy(false)
  }

  const th = { padding: '6px 8px', textAlign: 'left', whiteSpace: 'nowrap', color: '#8E8EA8', fontWeight: 600 }
  const td = { padding: '6px 8px', color: '#E2E2F0', whiteSpace: 'nowrap' }
  return (
    <>
      <div className="card" style={section}>
        <p style={h2}>Excel’e aktar</p>
        <p style={{ fontSize: 12, color: '#9999BB', lineHeight: 1.6, marginBottom: 10 }}>Genel sıralama (maç maç puanlarla), her maçın takım sonuçları ve oyuncu istatistikleri — üç sayfalık .xlsx. Yalnız kesinleşmiş maçlar.</p>
        <button className="btn-primary" style={btnSm} disabled={busy} onClick={download}>{busy ? 'Hazırlanıyor…' : 'Excel dosyasını indir'}</button>
      </div>
      <div className="card" style={section}>
        <p style={h2}>Oyuncu arşivi</p>
        <p style={{ fontSize: 12, color: '#9999BB', lineHeight: 1.6, marginBottom: 10 }}>Kesinleşmiş maçlardaki toplamlar. Site hesabı olmayan oyuncular adına göre birleşir: aynı adı kullanan iki misafir tek satır görünür.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: 230 }}>
            <option value="tournament">Bu turnuva</option>
            <option value="org">Organizasyonun bütün turnuvaları</option>
          </select>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Oyuncu ya da takım ara" style={{ flex: 1, minWidth: 180 }} />
        </div>
        {data && <p style={{ fontSize: 11, color: '#8E8EA8', marginBottom: 6 }}>{data.tournaments} turnuva · {data.players.length} oyuncu{data.players.length >= 200 ? ' (ilk 200)' : ''}</p>}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr>{['#', 'Oyuncu', 'Takım', 'Maç', 'Kill', 'Hasar', 'Düşürme', 'Maç başı kill', 'Tek maçta en çok', 'Kazanılan'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {(data?.players || []).map((p, i) => (
                <tr key={`${p.nickname}-${i}`} style={{ borderTop: '1px solid #242322' }}>
                  <td style={td}>{i + 1}</td>
                  <td style={td}><span data-username="1">{keepText(p.nickname)}</span>{p.username && p.username !== p.nickname ? <span style={{ color: '#8E8EA8' }}> · <span data-username="1">{keepText(p.username)}</span></span> : null}</td>
                  <td style={{ ...td, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>{keepText(p.teams.join(', '))}</td>
                  <td style={td}>{p.matches}</td><td style={td}>{p.kills}</td><td style={td}>{p.damage}</td><td style={td}>{p.knocks}</td>
                  <td style={td}>{p.avgKills}</td><td style={td}>{p.bestKills}</td><td style={td}>{p.wins}</td>
                </tr>
              ))}
              {data && !data.players.length && <tr><td colSpan={10} style={{ ...td, color: '#8E8EA8' }}>Kesinleşmiş maç yok.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
