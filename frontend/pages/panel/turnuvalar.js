import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import toast from 'react-hot-toast'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'
import api, { MANAGER_ROLES } from '../../lib/api'
import { Modal, Field, ImageUpload, StatusBadge, STATUS_LABELS, Empty, errMsg, fmtDate, toLocalInput } from '../../components/panel/ui'

const EMPTY = { name: '', description: '', startDate: '', endDate: '', status: 'UPCOMING', maxSlots: 16, maxTeamSize: 4, banner: null, gameId: '' }
const FILTERS = [['ACTIVE', 'Aktif'], ['ALL', 'Tümü'], ['COMPLETED', 'Tamamlanan'], ['CANCELLED', 'İptal edilen']]

export default function Turnuvalar() {
  const user = usePanelGuard()
  const canEdit = MANAGER_ROLES.includes(user?.role)
  const [list, setList] = useState(null)
  const [games, setGames] = useState([])
  const [filter, setFilter] = useState('ACTIVE')
  const [editing, setEditing] = useState(null) // null | 'new' | tournament
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [cancelling, setCancelling] = useState(null)
  const [cancelReason, setCancelReason] = useState('')

  const load = useCallback(() => {
    api.get('/manage/tournaments').then((r) => setList(r.data.tournaments || [])).catch((e) => { toast.error(errMsg(e, 'Turnuvalar yüklenemedi')); setList([]) })
  }, [])

  useEffect(() => {
    if (!user) return
    load()
    api.get('/manage/games').then((r) => setGames(r.data.games || [])).catch(() => {})
  }, [user, load])

  const openNew = () => { setForm({ ...EMPTY, startDate: toLocalInput(new Date(Date.now() + 86400000)), gameId: games[0]?.id || '' }); setEditing('new') }
  const openEdit = (t) => {
    setForm({ name: t.name, description: t.description || '', startDate: toLocalInput(t.startDate), endDate: toLocalInput(t.endDate), status: t.status, maxSlots: t.maxSlots || 16, maxTeamSize: t.maxTeamSize || 4, banner: t.banner || null, gameId: t.gameId })
    setEditing(t)
  }

  const save = async () => {
    if (form.name.trim().length < 3) return toast.error('Turnuva adı en az 3 karakter olmalı')
    if (!form.startDate) return toast.error('Başlangıç tarihi seçin')
    setSaving(true)
    const body = {
      name: form.name, description: form.description, status: form.status,
      startDate: new Date(form.startDate).toISOString(), endDate: form.endDate ? new Date(form.endDate).toISOString() : null,
      maxSlots: Number(form.maxSlots), maxTeamSize: Number(form.maxTeamSize), banner: form.banner,
    }
    try {
      if (editing === 'new') {
        await api.post('/manage/tournaments', { ...body, gameId: form.gameId || undefined })
        toast.success('Turnuva oluşturuldu')
      } else {
        await api.patch(`/manage/tournaments/${editing.id}`, body)
        toast.success('Kaydedildi')
      }
      setEditing(null)
      load()
    } catch (e) { toast.error(errMsg(e)) }
    setSaving(false)
  }

  const doCancel = async () => {
    try {
      await api.post(`/manage/tournaments/${cancelling.id}/cancel`, { reason: cancelReason })
      toast.success('Turnuva iptal edildi')
      setCancelling(null); setCancelReason('')
      load()
    } catch (e) { toast.error(errMsg(e)) }
  }

  if (!user) return null
  const shown = (list || []).filter((t) => (filter === 'ALL' ? true : filter === 'ACTIVE' ? ['UPCOMING', 'ONGOING'].includes(t.status) : t.status === filter))

  return (
    <PanelLayout user={user} title="Turnuvalar ve yayın" actions={canEdit && <button className="btn-primary" onClick={openNew}>+ Yeni turnuva</button>}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className="btn-secondary"
            style={filter === k ? { borderColor: 'var(--brand)', background: 'color-mix(in srgb, var(--brand) 16%, #222120)' } : undefined}>{l}</button>
        ))}
      </div>

      {list === null ? <p className="wos-muted">Yükleniyor…</p> : shown.length === 0 ? (
        <Empty>{canEdit ? 'Bu görünümde turnuva yok. “+ Yeni turnuva” ile başlayın.' : 'Bu görünümde turnuva yok.'}</Empty>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {shown.map((t) => (
            <div key={t.id} className="card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ width: 96, height: 54, borderRadius: 8, background: '#1E1D1C', overflow: 'hidden', flexShrink: 0 }}>
                {t.banner && <img src={t.banner} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </div>
              <div style={{ flex: 1, minWidth: 200 }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: '#F2F3F6' }}>{t.name}</p>
                <p className="wos-muted" style={{ fontSize: 12.5, marginTop: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <StatusBadge status={t.status} /> {t.game?.name} · {fmtDate(t.startDate, true)} · {t.maxSlots} takım · {t._count?.broadcastMatches || 0} maç
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {canEdit && t.status !== 'CANCELLED' && <button className="btn-secondary" onClick={() => openEdit(t)}>Düzenle</button>}
                {canEdit && !['CANCELLED', 'COMPLETED'].includes(t.status) && <button className="btn-danger" onClick={() => setCancelling(t)}>İptal et</button>}
                {t.status !== 'CANCELLED' && <Link href={`/panel/yayin/${t.id}`} className="btn-primary" style={{ textDecoration: 'none' }}>Yayın paneli</Link>}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <Modal title={editing === 'new' ? 'Yeni turnuva' : 'Turnuvayı düzenle'} onClose={() => setEditing(null)} width={600}
          footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Vazgeç</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button></>}>
          <Field label="Turnuva adı"><input className="input" value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          {editing === 'new' && games.length > 1 && (
            <Field label="Oyun">
              <select className="input" value={form.gameId} onChange={(e) => setForm({ ...form, gameId: e.target.value })}>
                {games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Başlangıç"><input type="datetime-local" className="input" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></Field>
            <Field label="Bitiş (isteğe bağlı)"><input type="datetime-local" className="input" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} /></Field>
            <Field label="Takım sayısı" hint="2-100"><input type="number" min={2} max={100} className="input" value={form.maxSlots} onChange={(e) => setForm({ ...form, maxSlots: e.target.value })} /></Field>
            <Field label="Kadro (kişi)" hint="1-8"><input type="number" min={1} max={8} className="input" value={form.maxTeamSize} onChange={(e) => setForm({ ...form, maxTeamSize: e.target.value })} /></Field>
          </div>
          {editing !== 'new' && (
            <Field label="Durum">
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {['UPCOMING', 'ONGOING', 'COMPLETED'].map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </Field>
          )}
          <Field label="Açıklama (isteğe bağlı)"><textarea className="input" rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Afiş" hint="PNG, JPG ya da WEBP · en fazla 5 MB"><ImageUpload value={form.banner} onChange={(v) => setForm({ ...form, banner: v })} label="Afiş" /></Field>
        </Modal>
      )}

      {cancelling && (
        <Modal title="Turnuvayı iptal et" onClose={() => setCancelling(null)}
          footer={<><button className="btn-secondary" onClick={() => setCancelling(null)}>Vazgeç</button><button className="btn-danger" onClick={doCancel}>İptal et</button></>}>
          <p style={{ fontSize: 14, color: '#C9CDD6', marginBottom: 14 }}><strong>{cancelling.name}</strong> iptal edilecek. Maçlar ve yayın kayıtları silinmez; turnuva listede “İptal edildi” olarak kalır.</p>
          <Field label="Sebep (isteğe bağlı)"><input className="input" maxLength={300} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} /></Field>
        </Modal>
      )}
    </PanelLayout>
  )
}
