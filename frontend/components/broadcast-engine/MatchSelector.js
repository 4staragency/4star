import { useState } from 'react'
import { btnSm, label } from './styles'
import { STATUS_LABELS, STATUS_COLORS } from './sceneMeta'

// 2026-12-14 — sade maç seçici: bir açılır liste + "Yeni maç" düğmesi. Yeni maç
// formu yalnız düğmeye basınca açılır (önceden 5 alan sürekli ekrandaydı).
export default function MatchSelector({ matches, selectedMatchId, setSelectedMatchId, newMatchForm, setNewMatchForm, createMatch }) {
  const [open, setOpen] = useState(false)
  const selected = matches.find(m => m.id === selectedMatchId)
  return (
    <div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ ...label, marginBottom: 0, fontSize: 13, color: '#E2E2F0', fontWeight: 600 }} htmlFor="be-match">Maç</label>
        <select id="be-match" className="input" value={selectedMatchId || ''} onChange={e => setSelectedMatchId(e.target.value || null)} style={{ minWidth: 240 }}>
          <option value="">— maç seçin —</option>
          {matches.map(m => (
            <option key={m.id} value={m.id}>Maç {m.matchNo}{m.mapName ? ` · ${m.mapName}` : ''} — {STATUS_LABELS[m.status] || m.status}</option>
          ))}
        </select>
        {selected && (
          <span style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px', borderRadius: 20, background: '#181716', color: STATUS_COLORS[selected.status] || '#E2E2F0', border: '1px solid #2C2B2A' }}>
            {STATUS_LABELS[selected.status] || selected.status}
          </span>
        )}
        <button className="btn-secondary" style={btnSm} onClick={() => setOpen(o => !o)}>{open ? 'Vazgeç' : '+ Yeni maç'}</button>
      </div>

      {open && (
        <div style={{ marginTop: 12, background: '#0A0A12', border: '1px solid #2C2B2A', borderRadius: 10, padding: 12 }}>
          <p style={{ fontSize: 12, color: '#9999BB', marginBottom: 10 }}>Turnuvanın yeni maçını açar. Takımları sonra &quot;Maç ve Takımlar&quot; bölümünden eklersiniz (ya da önceki maçtan kopyalarsınız).</p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div><label style={label}>Maç no</label><input className="input" type="number" style={{ width: 80 }} value={newMatchForm.matchNo} onChange={e => setNewMatchForm(f => ({ ...f, matchNo: parseInt(e.target.value) || 1 }))} /></div>
            <div><label style={label}>Toplam maç</label><input className="input" type="number" style={{ width: 90 }} value={newMatchForm.totalMatches} onChange={e => setNewMatchForm(f => ({ ...f, totalMatches: parseInt(e.target.value) || 1 }))} /></div>
            <div><label style={label}>Aşama</label><input className="input" style={{ width: 140 }} placeholder="ör. Grand Finals" value={newMatchForm.stageName} onChange={e => setNewMatchForm(f => ({ ...f, stageName: e.target.value }))} /></div>
            <div><label style={label}>Harita</label><input className="input" style={{ width: 120 }} placeholder="ör. Erangel" value={newMatchForm.mapName} onChange={e => setNewMatchForm(f => ({ ...f, mapName: e.target.value }))} /></div>
            <div><label style={label}>Grup (isteğe bağlı)</label><input className="input" placeholder="ör. Grup A" style={{ width: 120 }} value={newMatchForm.groupId} onChange={e => setNewMatchForm(f => ({ ...f, groupId: e.target.value }))} /></div>
            <button className="btn-primary" style={btnSm} onClick={async () => { await createMatch(); setOpen(false) }}>Maçı oluştur</button>
          </div>
        </div>
      )}
    </div>
  )
}
