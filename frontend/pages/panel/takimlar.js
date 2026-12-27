import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'
import api, { PANEL_ROLES } from '../../lib/api'
import { Modal, Field, ImageUpload, Empty, errMsg } from '../../components/panel/ui'

const EMPTY = { name: '', tag: '', country: 'TR', logo: null, isActive: true }

export default function Takimlar() {
  const user = usePanelGuard()
  const canEdit = PANEL_ROLES.includes(user?.role)
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [showPassive, setShowPassive] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)

  const load = useCallback(() => {
    api.get('/manage/teams', { params: { all: showPassive ? '1' : undefined } })
      .then((r) => setList(r.data.teams || [])).catch((e) => { toast.error(errMsg(e, 'Takımlar yüklenemedi')); setList([]) })
  }, [showPassive])
  useEffect(() => { if (user) load() }, [user, load])

  const openNew = () => { setForm(EMPTY); setEditing('new') }
  const openEdit = (t) => { setForm({ name: t.name, tag: t.tag || '', country: t.country || '', logo: t.logo || null, isActive: t.isActive }); setEditing(t) }

  const save = async () => {
    if (form.name.trim().length < 2) return toast.error('Takım adı en az 2 karakter olmalı')
    setSaving(true)
    try {
      if (editing === 'new') await api.post('/manage/teams', form)
      else await api.patch(`/manage/teams/${editing.id}`, form)
      toast.success('Kaydedildi')
      setEditing(null)
      load()
    } catch (e) { toast.error(errMsg(e)) }
    setSaving(false)
  }

  if (!user) return null
  const needle = q.trim().toLocaleLowerCase('tr')
  const shown = (list || []).filter((t) => !needle || t.name.toLocaleLowerCase('tr').includes(needle) || (t.tag || '').toLocaleLowerCase('tr').includes(needle))

  return (
    <PanelLayout user={user} title="Takımlar" actions={canEdit && <button className="btn-primary" onClick={openNew}>+ Yeni takım</button>}>
      <p className="wos-muted" style={{ marginBottom: 14 }}>Şirketin kalıcı takım kayıtları (ad, kısaltma, logo). Oyuncular her turnuvada yayın panelindeki “Kadro ve lobi” bölümünde girilir.</p>
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="input" placeholder="Takım ara" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 280 }} />
        <label style={{ fontSize: 13, color: '#A4ABBA', display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
          <input type="checkbox" checked={showPassive} onChange={(e) => setShowPassive(e.target.checked)} /> Pasif takımları da göster
        </label>
      </div>

      {list === null ? <p className="wos-muted">Yükleniyor…</p> : shown.length === 0 ? <Empty>Takım bulunamadı.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="wos-table">
            <thead><tr><th style={{ width: 56 }}>Logo</th><th>Takım</th><th>Kısaltma</th><th>Ülke</th><th>Durum</th>{canEdit && <th />}</tr></thead>
            <tbody>
              {shown.map((t) => (
                <tr key={t.id}>
                  <td>{t.logo ? <img src={t.logo} alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} /> : <span style={{ display: 'inline-grid', placeItems: 'center', width: 34, height: 34, borderRadius: 6, background: '#222120', fontSize: 11, color: '#8A91A0' }}>{(t.tag || t.name).slice(0, 3).toUpperCase()}</span>}</td>
                  <td style={{ fontWeight: 600, color: '#F2F3F6' }}>{t.name}</td>
                  <td>{t.tag || '—'}</td>
                  <td>{t.country || '—'}</td>
                  <td>{t.isActive ? <span className="badge badge-open">Aktif</span> : <span className="badge badge-closed">Pasif</span>}</td>
                  {canEdit && <td style={{ textAlign: 'right' }}><button className="btn-secondary" onClick={() => openEdit(t)}>Düzenle</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal title={editing === 'new' ? 'Yeni takım' : 'Takımı düzenle'} onClose={() => setEditing(null)}
          footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Vazgeç</button><button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</button></>}>
          <Field label="Takım adı"><input className="input" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Kısaltma" hint="En fazla 12 karakter, boşluksuz"><input className="input" maxLength={12} value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value })} /></Field>
            <Field label="Ülke kodu" hint="İki harf: TR, DE, AZ…"><input className="input" maxLength={2} value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })} /></Field>
          </div>
          <Field label="Logo" hint="Şeffaf arka planlı PNG önerilir · en fazla 5 MB"><ImageUpload square value={form.logo} onChange={(v) => setForm({ ...form, logo: v })} label="Logo" /></Field>
          {editing !== 'new' && (
            <label style={{ fontSize: 13, color: '#C9CDD6', display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Aktif (pasif takımlar slot seçiminde görünmez)
            </label>
          )}
        </Modal>
      )}
    </PanelLayout>
  )
}
