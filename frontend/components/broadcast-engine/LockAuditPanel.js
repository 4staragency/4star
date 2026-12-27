import { useState, useEffect, useCallback } from 'react'
import api, { getUser } from '../../lib/api'
import toast from 'react-hot-toast'
import { btnSm, label, section, h2 } from './styles'
import { incidentType } from '../broadcast/incident'

// Faz C (yayın motoru v2 şartnamesi bölüm 37) — 4 yeni kaynak kilidi (SCORE_EDITING/
// FINALIZATION/LOBBY_MAPPING/THEME_PUBLISHING) + kalıcı Incident geçmişi +
// Snapshot listesi/karşılaştırma. PROGRAM_CONTROL kilidi (BroadcastEngineControlPanel
// üzerindeki lockedByOther) AYRI ve dokunulmadı — bu panel sadece yeni 4 tipi yönetir.
const MATCH_LOCK_TYPES = [
  { type: 'SCORE_EDITING', label: 'Skor Düzenleme', scope: 'match' },
  { type: 'FINALIZATION', label: 'Finalize', scope: 'match' },
  { type: 'LOBBY_MAPPING', label: 'Lobby Eşleştirme', scope: 'match' },
]
const TOURNAMENT_LOCK_TYPES = [
  { type: 'THEME_PUBLISHING', label: 'Tema Yayınlama', scope: 'tournament' },
]
const ALL_LOCK_TYPES = [...MATCH_LOCK_TYPES, ...TOURNAMENT_LOCK_TYPES]

export default function LockAuditPanel({ matchId, tournamentId }) {
  const me = getUser()
  const [locks, setLocks] = useState({}) // lockType -> holder|null (sadece bilgi amaçlı, 409'dan öğrenilir)
  const [incidents, setIncidents] = useState([])
  const [snapshots, setSnapshots] = useState([])
  const [compareData, setCompareData] = useState(null)
  const [busy, setBusy] = useState(false)

  const scopeIdFor = (lockType) => (TOURNAMENT_LOCK_TYPES.some((l) => l.type === lockType) ? tournamentId : matchId)

  const fetchIncidents = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/incidents`)
      setIncidents(r.data.incidents)
    } catch (e) {}
  }, [matchId])

  const fetchSnapshots = useCallback(async () => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/snapshots`)
      setSnapshots(r.data.snapshots)
    } catch (e) {}
  }, [matchId])

  useEffect(() => { fetchIncidents(); fetchSnapshots() }, [fetchIncidents, fetchSnapshots])

  const acquire = async (lockType) => {
    const scopeId = scopeIdFor(lockType)
    if (!scopeId) return
    setBusy(true)
    try {
      await api.post(`/broadcast/locks/${lockType}/${scopeId}`)
      setLocks((s) => ({ ...s, [lockType]: { userId: me?.id, userName: me?.username } }))
      toast.success('Kilit alındı')
    } catch (e) {
      const holder = e.response?.data?.holder
      setLocks((s) => ({ ...s, [lockType]: holder || null }))
      toast.error(e.response?.data?.message || 'Kilit alınamadı')
    }
    setBusy(false)
  }

  const release = async (lockType) => {
    const scopeId = scopeIdFor(lockType)
    if (!scopeId) return
    setBusy(true)
    try {
      await api.delete(`/broadcast/locks/${lockType}/${scopeId}`)
      setLocks((s) => ({ ...s, [lockType]: null }))
      toast.success('Kilit bırakıldı')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }

  const forceTake = async (lockType) => {
    const scopeId = scopeIdFor(lockType)
    if (!scopeId) return
    if (!confirm('Bu kilidi zorla devralmak istediğinize emin misiniz? Diğer operatörün oturumu geçersiz kalabilir.')) return
    setBusy(true)
    try {
      await api.post(`/broadcast/locks/${lockType}/${scopeId}/force`)
      setLocks((s) => ({ ...s, [lockType]: { userId: me?.id, userName: me?.username } }))
      toast.success('Kilit zorla devralındı')
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
    setBusy(false)
  }

  const viewCompare = async (snapshotId) => {
    if (!matchId) return
    try {
      const r = await api.get(`/broadcast/matches/${matchId}/snapshots/${snapshotId}/compare`)
      setCompareData(r.data)
    } catch (e) { toast.error(e.response?.data?.message || 'Hata') }
  }

  if (!matchId) return null

  return (
    <div className="card" style={section}>
      <p style={h2}>Teknik geçmiş: kilitler, geçmiş teknik aralar ve anlık görüntüler</p>

      <div style={{ marginBottom: 18 }}>
        <label style={label}>Kaynak Kilitleri</label>
        <div style={{ display: 'grid', gap: 8 }}>
          {ALL_LOCK_TYPES.map(({ type, label: l }) => {
            const holder = locks[type]
            const heldByMe = holder && holder.userId === me?.id
            return (
              <div key={type} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                <span style={{ width: 140, color: '#9999BB' }}>{l}</span>
                <span style={{ color: holder ? (heldByMe ? '#00C776' : '#FF3B6B') : '#5C5C66' }}>
                  {holder ? `${heldByMe ? 'Sizde' : (holder.userName || 'başka bir admin') + ' tutuyor'}` : 'Boş'}
                </span>
                <button className="btn-secondary" style={btnSm} disabled={busy} onClick={() => acquire(type)}>Al</button>
                <button className="btn-secondary" style={btnSm} disabled={busy} onClick={() => release(type)}>Bırak</button>
                <button className="btn-secondary" style={{ ...btnSm, color: '#FF3B6B' }} disabled={busy} onClick={() => forceTake(type)}>Zorla Devral</button>
              </div>
            )
          })}
        </div>
      </div>

      <div style={{ marginBottom: 18 }}>
        <label style={label}>Teknik ara geçmişi</label>
        {incidents.length === 0 ? (
          <p style={{ fontSize: 12, color: '#5C5C66' }}>Kayıt yok</p>
        ) : (
          <div style={{ display: 'grid', gap: 4 }}>
            {incidents.map((i) => (
              <div key={i.id} style={{ fontSize: 12, color: '#9999BB' }}>
                <span style={{ color: i.endedAt ? '#00C776' : '#F6C400' }}>{i.endedAt ? '✓' : '● devam ediyor'}</span>{' '}
                {incidentType(i.incidentType) && i.incidentType !== 'OTHER' ? `${incidentType(i.incidentType).label}: ` : ''}{i.reason} — {new Date(i.startedAt).toLocaleString('tr-TR')}
                {i.endedAt && ` → ${new Date(i.endedAt).toLocaleTimeString('tr-TR')} (${Math.max(1, Math.round((new Date(i.endedAt) - new Date(i.startedAt)) / 60000))} dk)`}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <label style={label}>Snapshot Geçmişi (maç durumu anlık görüntüleri)</label>
        <p style={{ fontSize: 11, color: '#5C5C66', marginBottom: 8 }}>
          Otomatik restore YOKTUR — sadece o andaki durumu şu anki durumla karşılaştırıp görsel olarak inceleyebilirsiniz.
        </p>
        {snapshots.length === 0 ? (
          <p style={{ fontSize: 12, color: '#5C5C66' }}>Kayıt yok</p>
        ) : (
          <div style={{ display: 'grid', gap: 4 }}>
            {snapshots.map((s) => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                <span style={{ color: '#9999BB', width: 140 }}>{s.reason}</span>
                <span style={{ color: '#8A8A94' }}>{new Date(s.createdAt).toLocaleString('tr-TR')}</span>
                <button className="btn-secondary" style={btnSm} onClick={() => viewCompare(s.id)}>Karşılaştır</button>
              </div>
            ))}
          </div>
        )}

        {compareData && (
          <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <p style={{ fontSize: 12, fontWeight: 700, color: '#F6C400', marginBottom: 6 }}>Snapshot ({compareData.snapshot.reason})</p>
              <pre style={{ fontSize: 10, color: '#9999BB', maxHeight: 240, overflow: 'auto', background: '#0A0A12', padding: 8, borderRadius: 6 }}>
                {JSON.stringify(compareData.snapshot.state, null, 2)}
              </pre>
            </div>
            <div>
              <p style={{ fontSize: 12, fontWeight: 700, color: '#00C776', marginBottom: 6 }}>Şu An</p>
              <pre style={{ fontSize: 10, color: '#9999BB', maxHeight: 240, overflow: 'auto', background: '#0A0A12', padding: 8, borderRadius: 6 }}>
                {JSON.stringify(compareData.current, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
