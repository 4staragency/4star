// 2026-12-28 — 4STAR turnuvaları (site vitrini) + R7 Broadcast Engine bağlantısı.
// Turnuvanın bilgileri (ad, tarih, ödül, açıklama) 4STAR'da durur. Sıralama, maçlar ve canlı tablo
// R7'nin yayın motorundan Partner API ile okunur: turnuva R7'deki yayın turnuvasına bağlanır.
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../lib/api'
import { Modal, Field, ImageUpload, Empty, StatusBadge, STATUS_LABELS, errMsg, fmtDate } from './ui'

const toInput = (d) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const EMPTY = { name: '', description: '', prizePool: '', status: 'UPCOMING', startDate: '', endDate: '', streamUrl: '', banner: null, r7TournamentId: '' }

export function R7StatusCard({ status }) {
  if (!status) return null
  const ok = status.connected
  return (
    <div className="card" style={{ padding: 14, marginBottom: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', borderColor: ok ? 'rgba(34,197,94,.35)' : 'rgba(212,162,46,.35)' }}>
      <span className={`badge ${ok ? 'badge-open' : 'badge-closed'}`}>{ok ? 'R7 yayın motoru bağlı' : 'R7 yayın motoru bağlı değil'}</span>
      <span className="wos-muted" style={{ fontSize: 13 }}>
        {ok
          ? `Kurum: ${status.organization || '—'} · veri kaynağı: ${(status.dataSources || []).join(', ') || '—'}`
          : status.configured
            ? `Ayarlı ama ulaşılamıyor: ${status.message || 'bilinmeyen hata'}`
            : 'Sunucuda R7_API_URL ve R7_API_KEY ayarlanınca sıralama, maçlar ve canlı tablo R7’den gelir. O zamana kadar turnuva sayfaları sonuçsuz görünür.'}
      </span>
    </div>
  )
}

export function TournamentsTab() {
  const [list, setList] = useState(null)
  const [r7, setR7] = useState(null)
  const [r7List, setR7List] = useState([])
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    api.get('/manage/tournaments').then((r) => setList(r.data.tournaments)).catch((e) => { toast.error(errMsg(e)); setList([]) })
  }, [])
  useEffect(() => {
    load()
    api.get('/site-admin/r7/status').then((r) => setR7(r.data.r7)).catch(() => setR7({ connected: false, configured: false }))
    api.get('/site-admin/r7/tournaments').then((r) => setR7List(r.data.tournaments || [])).catch(() => setR7List([]))
  }, [load])
  const r7Name = (id) => r7List.find((t) => t.id === id)?.name

  const save = async () => {
    if (!edit.startDate) return toast.error('Başlangıç tarihini seçin')
    const body = {
      name: edit.name, description: edit.description, prizePool: edit.prizePool, status: edit.status,
      startDate: new Date(edit.startDate).toISOString(), endDate: edit.endDate ? new Date(edit.endDate).toISOString() : null,
      streamUrl: edit.streamUrl, banner: edit.banner, r7TournamentId: edit.r7TournamentId || null,
    }
    setBusy(true)
    try {
      if (edit.id) await api.patch(`/manage/tournaments/${edit.id}`, body)
      else await api.post('/manage/tournaments', body)
      toast.success('Kaydedildi'); setEdit(null); load()
    } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }
  const cancel = async (t) => {
    const reason = window.prompt(`${t.name} iptal edilsin mi? İsterseniz sebebini yazın.`, '')
    if (reason === null) return
    try { await api.post(`/manage/tournaments/${t.id}/cancel`, { reason }); toast.success('İptal edildi'); load() } catch (e) { toast.error(errMsg(e)) }
  }

  return (
    <div>
      <R7StatusCard status={r7} />
      <div className="card" style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
          <p className="wos-muted" style={{ margin: 0 }}>Sitede gösterilecek turnuvaları seçmek için: Site içerikleri → Ana sayfa → Turnuvalar.</p>
          <button className="btn-primary" onClick={() => setEdit({ ...EMPTY })}>+ Turnuva ekle</button>
        </div>
        {!list ? <p className="wos-muted">Yükleniyor…</p> : !list.length ? <Empty>Henüz turnuva yok.</Empty> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="wos-table">
              <thead><tr><th>Turnuva</th><th>Durum</th><th>Başlangıç</th><th>R7 yayın turnuvası</th><th /></tr></thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}{t.prizePool ? <div className="wos-muted" style={{ fontSize: 12 }}>{t.prizePool}</div> : null}</td>
                    <td><StatusBadge status={t.status} /></td>
                    <td>{fmtDate(t.startDate, true)}</td>
                    <td>{t.r7TournamentId ? (r7Name(t.r7TournamentId) || <span className="wos-muted">Bağlı ({t.r7TournamentId.slice(0, 8)}…)</span>) : <span className="wos-muted">Bağlı değil</span>}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn-secondary" onClick={() => setEdit({ ...EMPTY, ...t, description: t.description || '', prizePool: t.prizePool || '', streamUrl: t.streamUrl || '', r7TournamentId: t.r7TournamentId || '', startDate: toInput(t.startDate), endDate: toInput(t.endDate) })}>Düzenle</button>
                      {t.status !== 'CANCELLED' ? <> <button className="btn-danger" onClick={() => cancel(t)}>İptal et</button></> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {edit && (
        <Modal title={edit.id ? `Düzenle: ${edit.name}` : 'Turnuva ekle'} onClose={() => setEdit(null)} width={600}
          footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Vazgeç</button><button className="btn-primary" disabled={busy} onClick={save}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button></>}>
          <Field label="Ad"><input className="input" value={edit.name} maxLength={100} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
            <Field label="Başlangıç"><input className="input" type="datetime-local" value={edit.startDate} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} /></Field>
            <Field label="Bitiş (isteğe bağlı)"><input className="input" type="datetime-local" value={edit.endDate} onChange={(e) => setEdit({ ...edit, endDate: e.target.value })} /></Field>
            <Field label="Durum"><select className="input" value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{Object.entries(STATUS_LABELS).filter(([k]) => k !== 'CANCELLED').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
            <Field label="Ödül (yazı)" hint="Ör. 50.000 TL"><input className="input" value={edit.prizePool} maxLength={80} onChange={(e) => setEdit({ ...edit, prizePool: e.target.value })} /></Field>
          </div>
          <Field label="Açıklama"><textarea className="input" rows={4} value={edit.description} maxLength={2000} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Yayın adresi (isteğe bağlı)" hint="YouTube/Twitch/Kick bağlantısı, https:// ile"><input className="input" value={edit.streamUrl} onChange={(e) => setEdit({ ...edit, streamUrl: e.target.value })} /></Field>
          <Field label="Afiş"><ImageUpload value={edit.banner} onChange={(v) => setEdit({ ...edit, banner: v })} /></Field>
          <Field label="R7 yayın turnuvası" hint={r7?.connected ? 'Sıralama, maçlar ve canlı tablo bu turnuvadan okunur. R7 panelinde açılan yalnız-yayın turnuvaları listelenir.' : 'R7 bağlantısı yokken liste boştur; R7’den aldığınız turnuva kimliğini elle yazabilirsiniz.'}>
            {r7List.length ? (
              <select className="input" value={edit.r7TournamentId} onChange={(e) => setEdit({ ...edit, r7TournamentId: e.target.value })}>
                <option value="">Bağlı değil</option>
                {r7List.map((t) => <option key={t.id} value={t.id}>{t.name}{t.matchCount != null ? ` · ${t.matchCount} maç` : ''}</option>)}
                {edit.r7TournamentId && !r7Name(edit.r7TournamentId) ? <option value={edit.r7TournamentId}>Listede yok: {edit.r7TournamentId}</option> : null}
              </select>
            ) : (
              <input className="input" value={edit.r7TournamentId} placeholder="R7 turnuva kimliği" onChange={(e) => setEdit({ ...edit, r7TournamentId: e.target.value.trim() })} />
            )}
          </Field>
        </Modal>
      )}
    </div>
  )
}
