import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import toast from 'react-hot-toast'
import api from '../../lib/api'
import { btnSm, section, h2 } from './styles'

// 2026-12-21 (B9) — prova modu. mode="band": prova turnuvasındayken panelin en üstünde uyarı şeridi.
// mode="full": Yönetim → Test araçları içinde prova aç / listele / sil. Sunucu lib/broadcastRehearsal.js.
// Prova ayrı, gizli bir turnuvadır: gerçek turnuvaya, maçlarına ve sponsor raporuna yazmaz.
export default function RehearsalCard({ tournamentId, matchId, mode = 'full' }) {
  const router = useRouter()
  const [info, setInfo] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { const r = await api.get(`/broadcast/tournaments/${tournamentId}/rehearsal`); setInfo(r.data) } catch { setInfo(null) }
  }, [tournamentId])
  useEffect(() => { if (tournamentId) load() }, [tournamentId, load])

  const go = (tid) => {
    const path = router.asPath.split('?')[0].replace(tournamentId, tid)
    router.push(path)
  }

  const create = async () => {
    setBusy(true)
    try {
      const r = await api.post(`/broadcast/tournaments/${tournamentId}/rehearsal`, { matchId: matchId || null })
      toast.success(`Prova açıldı (${r.data.teams} takım kopyalandı)`)
      go(r.data.tournament.id)
    } catch (e) { toast.error(e.response?.data?.message || 'Prova açılamadı') }
    setBusy(false)
  }

  const remove = async (tid) => {
    if (!window.confirm('Bu prova ve içindeki maç, kadro ve sahne kayıtları silinsin mi? Gerçek turnuva etkilenmez.')) return
    setBusy(true)
    try {
      const r = await api.delete(`/broadcast/tournaments/${tid}/rehearsal`)
      toast.success('Prova silindi')
      if (tid === tournamentId) go(r.data.sourceTournamentId)
      else load()
    } catch (e) { toast.error(e.response?.data?.message || 'Silinemedi') }
    setBusy(false)
  }

  if (mode === 'band') {
    if (!info?.isRehearsal) return null
    return (
      <div style={{ background: '#1A2445', border: '1px solid #F6C400', borderRadius: 10, padding: '10px 14px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <b style={{ color: '#F6C400', letterSpacing: 1 }}>PROVA</b>
        <span style={{ color: '#F3E6B0', fontSize: 13, flex: 1, minWidth: 240 }}>
          Bu bir prova turnuvası. Yaptığınız her şey yalnız burada kalır; gerçek turnuva ({info.source?.name || '—'}) ve sponsor raporu etkilenmez. Yayın ekranlarında üstte “PROVA” yazar.
        </span>
        {info.source && <button className="btn-secondary" style={btnSm} onClick={() => go(info.source.id)}>Gerçek turnuvaya dön</button>}
        <button className="btn-secondary" style={{ ...btnSm, color: '#FCA5A5' }} disabled={busy} onClick={() => remove(tournamentId)}>Provayı sil</button>
      </div>
    )
  }

  if (info?.isRehearsal) return null
  const list = info?.rehearsals || []
  return (
    <div className="card" style={section}>
      <p style={h2}>Prova modu</p>
      <p style={{ fontSize: 12, color: '#9999BB', marginTop: -6, marginBottom: 12, lineHeight: 1.5 }}>
        Yayından önce her şeyi gerçek maça dokunmadan denemek için. Turnuvanın ayrı, gizli bir kopyası açılır: tema, puan kuralı ve seçili maçın kadrosu kopyalanır.
        Provada maçı başlatabilir, sahneleri değiştirebilir, “Sahte maç” ile örnek veri oynatabilirsiniz (bu veri gerçek değildir). Provanın OBS linkleri ayrıdır; ekranlarda “PROVA” yazar.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn-primary" style={btnSm} disabled={busy || list.length >= (info?.max || 3)} onClick={create}>
          {matchId ? 'Seçili maçla prova aç' : 'Boş prova aç'}
        </button>
        {list.length >= (info?.max || 3) && <span style={{ fontSize: 12, color: '#F6C400' }}>En fazla {info?.max || 3} prova açık olabilir.</span>}
      </div>
      {list.length > 0 && (
        <div style={{ display: 'grid', gap: 6, marginTop: 12 }}>
          {list.map((r) => (
            <div key={r.tournamentId} style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#0A0A12', border: '1px solid #242322', borderRadius: 8, padding: '8px 10px' }}>
              <span style={{ flex: 1, fontSize: 13, color: '#E2E2F0' }}>{r.name}</span>
              <span style={{ fontSize: 12, color: '#8E8EA8' }}>{new Date(r.createdAt).toLocaleString('tr-TR')}</span>
              <button className="btn-secondary" style={btnSm} onClick={() => go(r.tournamentId)}>Aç</button>
              <button className="btn-secondary" style={{ ...btnSm, color: '#FCA5A5' }} disabled={busy} onClick={() => remove(r.tournamentId)}>Sil</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
