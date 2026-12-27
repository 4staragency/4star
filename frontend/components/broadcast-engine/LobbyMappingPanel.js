import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom' // 2026-11-29 — çevrilmeyecek değerler

// Faz B (yayın motoru v2 şartnamesi bölüm 9 — Lobby Mapping). Mevcut takım/oyuncu CRUD
// uçlarının (ScoreEditor.js) ÜZERİNE eklenen yeni yetenekler: maç öncesi
// doğrulama listesi, önceki maçtan kopyalama. (CSV içe aktarma 2026-12-15'te Kadro'nun toplu girişine taşındı.) Kendi başına
// çalışan (self-contained) bir panel — PubgDataCenterPanel/HealthPanel ile
// aynı desen.
export default function LobbyMappingPanel({ matchId, tournamentId, matches, reloadMatch }) {
  const [validation, setValidation] = useState(null)
  const [copySourceId, setCopySourceId] = useState('')
  const [busy, setBusy] = useState(false)

  const fetchValidation = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/lobby-validation`)
      setValidation(r.data.validation)
    } catch (e) {}
  }, [matchId])

  useEffect(() => { fetchValidation() }, [fetchValidation])

  const copyFromMatch = async () => {
    if (!copySourceId) return toast.error('Kaynak maç seçin')
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/matches/${matchId}/copy-lobby-from/${copySourceId}`)
      toast.success(`${r.data.copiedTeams} takım kopyalandı`)
      setCopySourceId('')
      reloadMatch?.()
      fetchValidation()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }

  if (!matchId) return null

  const otherMatches = (matches || []).filter((m) => m.id !== matchId)

  return (
    <div className="card" style={section}>
      <p style={h2}>Lobi kontrolü</p>

      {validation && (
        <div style={{ marginBottom: 14 }}>
          {validation.isValid ? (
            <p style={{ fontSize: 12, color: '#00C776' }}>✓ Eşleştirme sorunsuz — eksik/çakışan bir şey yok.</p>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              {validation.teamsWithoutPlayers.map((t) => (
                <p key={t.matchTeamId} style={{ fontSize: 12, color: '#F6C400' }}>⚠ &quot;{keepText(t.teamName)}&quot; takımında hiç oyuncu yok</p>
              ))}
              {validation.duplicateSlots.map((d) => (
                <p key={d.slotNo} style={{ fontSize: 12, color: '#FF3B6B' }}>⚠ Slot {d.slotNo}: birden fazla takım — {d.teamNames.join(', ')}</p>
              ))}
              {validation.duplicateUserAssignment.map((d) => (
                <p key={d.userId} style={{ fontSize: 12, color: '#FF3B6B' }}>⚠ Aynı kullanıcı iki takımda: {d.entries.map((e) => `${e.nickname} (${e.teamName})`).join(', ')}</p>
              ))}
              {validation.teamsWithoutLogo.length > 0 && (
                <p style={{ fontSize: 11, color: '#8A8A94' }}>Logosuz takımlar: {validation.teamsWithoutLogo.map((t) => t.teamName).join(', ')}</p>
              )}
            </div>
          )}
          <p style={{ fontSize: 11, color: '#5C5C66', marginTop: 6 }}>Bu kontroller maçı BAŞLATMAYI engellemez, sadece uyarır.</p>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
        <div>
          <label style={label}>Önceki Maçtan Kopyala (sadece boş bir maça)</label>
          <select className="input" style={{ width: 220 }} value={copySourceId} onChange={(e) => setCopySourceId(e.target.value)}>
            <option value="">— kaynak maç seç —</option>
            {otherMatches.map((m) => <option key={m.id} value={m.id}>Maç {m.matchNo}</option>)}
          </select>
        </div>
        <button className="btn-secondary" style={btnSm} disabled={busy} onClick={copyFromMatch}>Kopyala</button>
      </div>

      <p style={{ fontSize: 12, color: '#9999BB' }}>Takım ve oyuncu eklemek (tek tek ya da toplu): Maç ve Takımlar → Kadro.</p>
    </div>
  )
}
