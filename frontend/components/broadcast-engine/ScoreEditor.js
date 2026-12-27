import { useState } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom' // 2026-11-29 — çevrilmeyecek değerler

// 2026-12-15 (g12) — oyuncunun düşürme (knock) ve alınan hasarını elle düzeltme.
// Gerekçe zorunlu; sunucu denetim kaydı + "Geri al" kaydı yazar; kesinleşmiş maçta da açık (2026-12-16).
function PlayerStatRow({ matchId, p, onDone }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ knocks: p.knocks ?? 0, damageTaken: p.damageTaken ?? 0, reason: '' })
  const save = async () => {
    try {
      await api.patch(`/broadcast/matches/${matchId}/players/${p.id}/stats`, { knocks: Number(f.knocks), damageTaken: Number(f.damageTaken), reason: f.reason })
      toast.success(`${p.nickname}: kaydedildi`); setOpen(false); onDone?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Kaydedilemedi') }
  }
  return (
    <div style={{ fontSize: 12, color: '#9999BB', padding: '2px 0' }}>
      <span>{keepText(p.nickname)} — kill:{p.kills} hasar:{p.damage} düşürme:{p.knocks ?? 0} alınan hasar:{p.damageTaken ?? 0} {p.aliveStatus}</span>{' '}
      {!open && <button type="button" onClick={() => { setF({ knocks: p.knocks ?? 0, damageTaken: p.damageTaken ?? 0, reason: '' }); setOpen(true) }} style={{ background: 'none', border: 'none', color: '#38BDF8', cursor: 'pointer', fontSize: 11 }}>düzelt</button>}
      {open && (
        <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginLeft: 6 }}>
          <label style={{ fontSize: 11 }}>düşürme <input className="input" type="number" min={0} max={99} value={f.knocks} onChange={(e) => setF({ ...f, knocks: e.target.value })} style={{ width: 60, padding: '3px 6px' }} /></label>
          <label style={{ fontSize: 11 }}>alınan hasar <input className="input" type="number" min={0} max={99999} value={f.damageTaken} onChange={(e) => setF({ ...f, damageTaken: e.target.value })} style={{ width: 80, padding: '3px 6px' }} /></label>
          <input className="input" placeholder="gerekçe (zorunlu)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} style={{ width: 170, padding: '3px 6px' }} />
          <button className="btn-primary" style={btnSm} onClick={save}>Kaydet</button>
          <button className="btn-secondary" style={btnSm} onClick={() => setOpen(false)}>Vazgeç</button>
        </span>
      )}
    </div>
  )
}

// Aşama 4 — DQ/WO/Penalty kritik işlemler için window.confirm(...) guard'ı
// eklendi (kod tabanının var olan deseni, bkz. MatchControlPanel.js).
export default function ScoreEditor({
  matchId, matchState, reloadMatch,
  applyKill, placementInput, setPlacementInput, applyPlacement,
  manualAdjust, setManualAdjust, applyManualAdjustment,
  dqForm, setDqForm, applyDq,
}) {
  return (
    <div className="card" style={section}>
      <p style={h2}>Takımlar &amp; Skor Editörü</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12 }}>Takım ve oyuncu eklemek, adını/logosunu değiştirmek için: Maç ve Takımlar → Kadro.</p>

      <div style={{ display: 'grid', gap: 10 }}>
        {(matchState?.teams || []).map(t => (
          <div key={t.id} style={{ background: '#0D0D14', border: '1px solid #242322', borderRadius: 8, padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <b style={{ color: '#E2E2F0' }}>{keepText(t.teamName)}</b>{' '}
                <span style={{ color: '#8A8A94', fontSize: 12 }}>
                  kills:{t.kills}
                  {t.manualKillDelta ? (
                    <span style={{ color: '#F6C400' }} title="Kaynaktan gelen kill + manuel düzeltme = kesin kill">
                      {' '}(kaynak {t.kills - t.manualKillDelta} {t.manualKillDelta > 0 ? '+' : '−'} manuel {Math.abs(t.manualKillDelta)})
                    </span>
                  ) : null}
                  {' '}· yer:{t.placement ?? '—'} · puan:{t.totalPoints}
                  {(t.bonusPoints > 0 || t.assistPoints > 0 || t.damagePoints > 0) && (
                    <span title="yer+kill+assist+hasar+bonus-ceza"> (yer:{t.placePoints} kill:{t.killPoints} assist:{t.assistPoints} hasar:{t.damagePoints} bonus:{t.bonusPoints})</span>
                  )}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button className="btn-secondary" style={btnSm} onClick={() => applyKill(t.id)}>+1 Kill</button>
                <input className="input" type="number" placeholder="yer" style={{ width: 60 }} value={placementInput[t.id] || ''} onChange={e => setPlacementInput(f => ({ ...f, [t.id]: e.target.value }))} />
                <button className="btn-secondary" style={btnSm} onClick={() => applyPlacement(t.id)}>Yerleştir</button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input className="input" placeholder="killsDelta" type="number" style={{ width: 90 }} value={manualAdjust[t.id]?.killsDelta || ''} onChange={e => setManualAdjust(f => ({ ...f, [t.id]: { ...f[t.id], killsDelta: e.target.value } }))} />
              <input className="input" placeholder="bonus puanı ±" type="number" style={{ width: 100 }} value={manualAdjust[t.id]?.bonusPointsDelta || ''} onChange={e => setManualAdjust(f => ({ ...f, [t.id]: { ...f[t.id], bonusPointsDelta: e.target.value } }))} />
              <input className="input" placeholder="sebep (zorunlu)" style={{ width: 200 }} value={manualAdjust[t.id]?.reason || ''} onChange={e => setManualAdjust(f => ({ ...f, [t.id]: { ...f[t.id], reason: e.target.value } }))} />
              <button className="btn-secondary" style={btnSm} onClick={() => applyManualAdjustment(t.id)}>Manuel Düzelt</button>
            </div>

            {(t.placement === null || t.placement === undefined) ? (
              <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input className="input" placeholder="DQ/WO/ceza sebebi (zorunlu)" style={{ width: 200 }} value={dqForm[t.id]?.reason || ''} onChange={e => setDqForm(f => ({ ...f, [t.id]: { ...f[t.id], reason: e.target.value } }))} />
                <input className="input" type="number" placeholder="ceza puanı" style={{ width: 90 }} value={dqForm[t.id]?.penaltyPoints || ''} onChange={e => setDqForm(f => ({ ...f, [t.id]: { ...f[t.id], penaltyPoints: e.target.value } }))} />
                <button className="btn-secondary" style={{ ...btnSm, color: '#F6C400' }} onClick={() => { if (window.confirm(`${t.teamName} takımına ceza puanı uygulanacak. Emin misiniz?`)) applyDq(t.id, 'PENALTY') }}>Ceza Uygula</button>
                <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} onClick={() => { if (window.confirm(`${t.teamName} takımı WO ile elenecek ve en kötü boş sıraya yerleşecek. Gerekirse Skor Geçmişi'nden sebep yazarak geri alınabilir. Emin misiniz?`)) applyDq(t.id, 'WALKOVER') }}>WO</button>
                <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} onClick={() => { if (window.confirm(`${t.teamName} takımı diskalifiye edilecek ve en kötü boş sıraya yerleşecek. Gerekirse Skor Geçmişi'nden sebep yazarak geri alınabilir. Emin misiniz?`)) applyDq(t.id, 'DISQUALIFICATION') }}>Diskalifiye Et</button>
              </div>
            ) : (
              <p style={{ fontSize: 11, color: '#8A8A94', marginTop: 8 }}>
                Bu takım {t.placement}. sıraya yerleşti — DQ/WO/Ceza uygulanamaz.
                {t.penaltyPoints > 0 && <span style={{ color: '#FF3B6B' }}> (-{t.penaltyPoints} ceza puanı önceden uygulanmış)</span>}
              </p>
            )}

            <div style={{ marginTop: 8, paddingLeft: 8, borderLeft: '2px solid #242322' }}>
              {(matchState?.players || []).filter(p => p.teamId === t.id).map(p => (
                <PlayerStatRow key={p.id} matchId={matchId} p={p} onDone={reloadMatch} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
