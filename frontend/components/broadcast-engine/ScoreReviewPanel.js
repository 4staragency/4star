import { useState, useEffect, useCallback } from 'react'
import api from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, section, h2 } from './styles'
import { keepText } from '../../lib/autoTranslateDom'

// 2026-12-14 (engine.txt bölüm 14/17/42) — üç bölüm:
//  1) Kesinleştirme kontrolü: sırasız takım, aynı sıra, takım sayısını aşan sıra, açık çakışma.
//  2) Kill çakışmaları: manuel düzeltmeden sonra kaynaktan (API/adapter) kill geldiyse
//     operatör hangisinin doğru olduğunu seçer. Kaynak değer hiçbir zaman kendiliğinden ezilmez.
//  3) Skor geçmişi: DQ/WO/ceza/manuel düzeltme sebep yazılarak geri alınır (olay silinmez).
const EVENT_LABELS = {
  KILL: 'Kill', PLACEMENT: 'Sıra', MANUAL_ADJUSTMENT: 'Manuel düzeltme', DISQUALIFICATION: 'Diskalifiye',
  WALKOVER: 'WO', PENALTY: 'Ceza', CONFLICT_RESOLVED: 'Çakışma kararı', REPLAY_MARKER: 'Replay işareti',
}

export default function ScoreReviewPanel({ matchId, matchStatus, teams, onChanged, disabled }) {
  const [review, setReview] = useState(null)
  const [events, setEvents] = useState([])
  const [reasons, setReasons] = useState({})
  const [busy, setBusy] = useState(false)

  const teamName = useCallback((id) => (teams || []).find(t => t.id === id)?.teamName || '—', [teams])

  const load = useCallback(async () => {
    if (!matchId) return
    try {
      const [r, e] = await Promise.all([
        api.get(`/broadcast/matches/${matchId}/review`),
        api.get(`/broadcast/matches/${matchId}/score-events`),
      ])
      setReview(r.data.review)
      setEvents(e.data.events || [])
    } catch { /* panel yalnızca bilgi gösterir; hata ana akışı bozmasın */ }
  }, [matchId])

  // Maç durumu ya da takım puanları değişince yeniden yükle.
  const teamsKey = (teams || []).map(t => `${t.id}:${t.kills}:${t.placement}:${t.totalPoints}:${t.manualKillDelta}`).join('|')
  useEffect(() => { load() }, [load, matchStatus, teamsKey])

  const reasonOf = (key) => (reasons[key] || '').trim()

  const resolve = async (c, choice) => {
    const reason = reasonOf(`c:${c.matchTeamId}`)
    if (!reason) return toast.error('Karar için sebep yazın')
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/score-conflicts/${c.matchTeamId}/resolve`, { choice, reason })
      toast.success(choice === 'SOURCE' ? 'Kaynak değer seçildi' : 'Manuel değer korundu')
      setReasons(f => ({ ...f, [`c:${c.matchTeamId}`]: '' }))
      await load(); onChanged?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') } finally { setBusy(false) }
  }

  const revert = async (ev) => {
    const reason = reasonOf(`e:${ev.id}`)
    if (!reason) return toast.error('Geri alma sebebi zorunlu')
    if (!window.confirm(`${EVENT_LABELS[ev.eventType] || ev.eventType} (${teamName(ev.teamId)}) geri alınacak. Emin misiniz?`)) return
    setBusy(true)
    try {
      await api.post(`/broadcast/matches/${matchId}/score-events/${ev.id}/revert`, { reason })
      toast.success('İşlem geri alındı')
      setReasons(f => ({ ...f, [`e:${ev.id}`]: '' }))
      await load(); onChanged?.()
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') } finally { setBusy(false) }
  }

  if (!matchId) return null
  const checks = review?.checks
  // 2026-12-16: skor hiç kilitlenmez (kullanıcı); yalnız kesinleştirme yazılırken birkaç saniye beklenir
  const locked = matchStatus === 'FINALIZING'
  const finalized = matchStatus === 'FINALIZED'
  const revertible = events.filter(e => e.canRevert)
  const history = events.filter(e => e.eventType !== 'KILL').slice(0, 30)

  return (
    <div className="card" style={section}>
      <p style={h2}>İnceleme ve Skor Geçmişi</p>

      {review && (
        <div style={{ marginBottom: 14 }}>
          <p style={{ fontSize: 13, color: review.canFinalize ? '#22C55E' : '#F6C400', marginBottom: 6 }}>
            {review.canFinalize ? '✓ Kesinleştirmeye hazır' : locked ? 'Sonuç şu an kesinleştiriliyor…' : finalized ? 'Sonuç kesinleşti — yine de düzeltebilirsiniz; genel sıralama ve site toplamları kendiliğinden güncellenir.' : 'Kesinleştirmeden önce düzeltilmesi gerekenler:'}
          </p>
          {!review.canFinalize && !locked && checks && (
            <ul style={{ fontSize: 12, color: '#C9C9DC', margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
              {checks.unresolvedTeams.length > 0 && <li>Sırası girilmemiş takımlar: {checks.unresolvedTeams.map(keepText).join(', ')}</li>}
              {checks.duplicates.map(d => <li key={d.placement}>{d.placement}. sırayı alan birden fazla takım: {d.teams.map(keepText).join(', ')}</li>)}
              {checks.outOfRange.map(o => <li key={o.team}>{keepText(o.team)}: {o.placement}. sıra takım sayısından büyük</li>)}
              {!['ENDED', 'REVIEW', 'FAILED', 'ROLLED_BACK'].includes(review.status) && <li>Maç önce bitirilmeli (şu an: {review.status})</li>}
            </ul>
          )}
          {checks?.openConflicts > 0 && (
            <p style={{ fontSize: 12, color: '#FF3B6B', marginTop: 6 }}>{checks.openConflicts} takımda kaynak/manuel kill çakışması var (aşağıda).</p>
          )}
        </div>
      )}

      {(review?.conflicts || []).length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <p style={{ fontSize: 13, color: '#E2E2F0', fontWeight: 600, marginBottom: 6 }}>Kaynak / Manuel Kill</p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse', minWidth: 640 }}>
              <thead>
                <tr style={{ color: '#8E8EA8', textAlign: 'left' }}>
                  <th style={{ padding: 6 }}>Takım</th><th style={{ padding: 6 }}>Kaynak</th><th style={{ padding: 6 }}>Manuel fark</th>
                  <th style={{ padding: 6 }}>Kesin</th><th style={{ padding: 6 }}>Durum</th><th style={{ padding: 6 }}>Karar</th>
                </tr>
              </thead>
              <tbody>
                {review.conflicts.map(c => (
                  <tr key={c.matchTeamId} style={{ borderTop: '1px solid #242322', color: '#E2E2F0' }}>
                    <td style={{ padding: 6 }}>{keepText(c.teamName)}</td>
                    <td style={{ padding: 6 }}>{c.sourceKills}</td>
                    <td style={{ padding: 6 }}>{c.manualKillDelta > 0 ? '+' : ''}{c.manualKillDelta}</td>
                    <td style={{ padding: 6, fontWeight: 700 }}>{c.finalKills}</td>
                    <td style={{ padding: 6, color: c.isConflict ? '#FF3B6B' : '#8E8EA8' }}>
                      {c.isConflict ? 'Çakışma: düzeltmeden sonra kaynaktan kill geldi' : 'Manuel düzeltme var'}
                    </td>
                    <td style={{ padding: 6 }}>
                      {!locked && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <input className="input" aria-label="Karar sebebi" placeholder="sebep" style={{ width: 130 }} value={reasons[`c:${c.matchTeamId}`] || ''} onChange={e => setReasons(f => ({ ...f, [`c:${c.matchTeamId}`]: e.target.value }))} />
                          <button className="btn-secondary" style={btnSm} disabled={busy || disabled} title="Manuel düzeltmeyi kaldır, kaynaktaki sayıyı kullan" onClick={() => resolve(c, 'SOURCE')}>Kaynağı seç ({c.sourceKills})</button>
                          <button className="btn-secondary" style={btnSm} disabled={busy || disabled} title="Manuel düzeltmeyi koru" onClick={() => resolve(c, 'MANUAL')}>Manueli koru ({c.finalKills})</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p style={{ fontSize: 13, color: '#E2E2F0', fontWeight: 600, marginBottom: 6 }}>
        Skor geçmişi <span style={{ color: '#8E8EA8', fontWeight: 400 }}>(son 30, kill hariç · geri alınabilir: {revertible.length})</span>
      </p>
      {history.length === 0 ? (
        <p style={{ fontSize: 12, color: '#8E8EA8' }}>Henüz sıra, düzeltme ya da ceza kaydı yok.</p>
      ) : (
        <div style={{ display: 'grid', gap: 6 }}>
          {history.map(ev => (
            <div key={ev.id} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, padding: '6px 8px', background: '#0D0D14', borderRadius: 6, opacity: ev.revertedAt ? 0.55 : 1 }}>
              <span style={{ color: '#8E8EA8', minWidth: 64 }}>{new Date(ev.createdAt).toLocaleTimeString('tr-TR')}</span>
              <b style={{ color: '#E2E2F0' }}>{EVENT_LABELS[ev.eventType] || ev.eventType}</b>
              <span style={{ color: '#C9C9DC' }}>{keepText(teamName(ev.teamId))}</span>
              <span style={{ color: '#8E8EA8' }}>
                {ev.eventType === 'PLACEMENT' && `${ev.payload.placement}. sıra`}
                {ev.eventType === 'PENALTY' && `-${ev.payload.penaltyPoints} puan`}
                {(ev.eventType === 'DISQUALIFICATION' || ev.eventType === 'WALKOVER') && ev.payload.placement && `${ev.payload.placement}. sıraya kondu`}
                {ev.eventType === 'MANUAL_ADJUSTMENT' && [
                  ev.payload.killsDelta ? `kill ${ev.payload.killsDelta > 0 ? '+' : ''}${ev.payload.killsDelta}` : null,
                  ev.payload.bonusPointsDelta ? `bonus ${ev.payload.bonusPointsDelta > 0 ? '+' : ''}${ev.payload.bonusPointsDelta}` : null,
                  ev.payload.placement ? `sıra ${ev.payload.placement}` : null,
                ].filter(Boolean).join(' · ')}
                {ev.eventType === 'CONFLICT_RESOLVED' && (ev.payload.choice === 'SOURCE' ? 'kaynak seçildi' : 'manuel korundu')}
              </span>
              {ev.reason && <span style={{ color: '#8E8EA8' }}>— {ev.reason}</span>}
              {ev.revertedAt && <span style={{ color: '#F6C400' }}>Geri alındı: {ev.revertReason}</span>}
              {ev.canRevert && !locked && (
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                  <input className="input" aria-label="Geri alma sebebi" placeholder="geri alma sebebi" style={{ width: 150 }} value={reasons[`e:${ev.id}`] || ''} onChange={e => setReasons(f => ({ ...f, [`e:${ev.id}`]: e.target.value }))} />
                  <button className="btn-secondary" style={btnSm} disabled={busy || disabled} onClick={() => revert(ev)}>Geri Al</button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
