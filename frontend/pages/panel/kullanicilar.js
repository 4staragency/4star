import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'
import api, { MANAGER_ROLES, ROLE_LABELS } from '../../lib/api'
import { Modal, Field, Empty, errMsg, fmtDate } from '../../components/panel/ui'

const MIN_PASSWORD = 10
const ROLE_HELP = {
  SUPER_ADMIN: 'Her şeye erişir; yönetici hesabı açabilir.',
  ADMIN: 'Turnuva ve ekip hesaplarını yönetir (yönetici açamaz).',
  BROADCAST_OPERATOR: 'Tüm turnuvalarda yayın panelini kullanır.',
  SCORE_MANAGER: 'Tüm turnuvalarda yayın panelini kullanır (skor odaklı).',
  USER: 'Yalnız kendisine izin verilen turnuvalarda, verilen işleri yapar.',
}

// Tarayıcıda güçlü rastgele şifre üretir (kullanıcıya bir kez gösterilir, saklanmaz).
function randomPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
  const a = new Uint32Array(14)
  crypto.getRandomValues(a)
  return Array.from(a, (n) => chars[n % chars.length]).join('')
}

export default function Kullanicilar() {
  const user = usePanelGuard(MANAGER_ROLES)
  const [list, setList] = useState(null)
  const [roles, setRoles] = useState([])
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ username: '', email: '', password: '', role: 'BROADCAST_OPERATOR' })
  const [editing, setEditing] = useState(null)
  const [editRole, setEditRole] = useState('')
  const [shownPassword, setShownPassword] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api.get('/manage/users').then((r) => { setList(r.data.users || []); setRoles(r.data.roles || []) }).catch((e) => { toast.error(errMsg(e)); setList([]) })
  }, [])
  useEffect(() => { if (user) load() }, [user, load])

  if (!user) return null
  const isOwner = user.role === 'SUPER_ADMIN'
  const assignable = roles.filter((r) => isOwner || !['SUPER_ADMIN', 'ADMIN'].includes(r))
  const canTouch = (u) => isOwner || !['SUPER_ADMIN', 'ADMIN'].includes(u.role)

  const create = async () => {
    if (form.password.length < MIN_PASSWORD) return toast.error(`Şifre en az ${MIN_PASSWORD} karakter olmalı`)
    setBusy(true)
    try {
      await api.post('/manage/users', form)
      setShownPassword({ username: form.username, password: form.password })
      setCreating(false)
      setForm({ username: '', email: '', password: '', role: 'BROADCAST_OPERATOR' })
      load()
    } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }

  const patch = async (u, body, okMsg) => {
    setBusy(true)
    try {
      await api.patch(`/manage/users/${u.id}`, body)
      toast.success(okMsg)
      load()
      return true
    } catch (e) { toast.error(errMsg(e)); return false } finally { setBusy(false) }
  }

  const resetPassword = async (u) => {
    const pw = randomPassword()
    if (await patch(u, { password: pw }, 'Şifre sıfırlandı; açık oturumları kapandı')) setShownPassword({ username: u.username, password: pw })
  }

  return (
    <PanelLayout user={user} title="Ekip hesapları" actions={<button className="btn-primary" onClick={() => { setForm((f) => ({ ...f, password: randomPassword() })); setCreating(true) }}>+ Hesap aç</button>}>
      <p className="wos-muted" style={{ marginBottom: 14 }}>Herkese açık kayıt yoktur; panel hesaplarını buradan açarsınız. Pasif yapılan hesabın açık oturumları hemen kapanır.</p>
      {list === null ? <p className="wos-muted">Yükleniyor…</p> : list.length === 0 ? <Empty>Hesap yok.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="wos-table">
            <thead><tr><th>Kullanıcı</th><th>E-posta</th><th>Rol</th><th>Durum</th><th>Açılış</th><th /></tr></thead>
            <tbody>
              {list.map((u) => (
                <tr key={u.id}>
                  <td style={{ fontWeight: 600, color: '#F2F3F6' }}>{u.username}{u.id === user.id && <span className="wos-muted" style={{ fontWeight: 400 }}> (siz)</span>}</td>
                  <td>{u.email}</td>
                  <td>{ROLE_LABELS[u.role] || u.role}</td>
                  <td>{u.isBanned ? <span className="badge badge-rejected">Pasif</span> : <span className="badge badge-open">Aktif</span>}</td>
                  <td>{fmtDate(u.createdAt)}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {u.id !== user.id && canTouch(u) && (
                      <span style={{ display: 'inline-flex', gap: 6 }}>
                        <button className="btn-secondary" disabled={busy} onClick={() => { setEditing(u); setEditRole(u.role) }}>Rol</button>
                        <button className="btn-secondary" disabled={busy} onClick={() => resetPassword(u)}>Şifre sıfırla</button>
                        <button className={u.isBanned ? 'btn-secondary' : 'btn-danger'} disabled={busy} onClick={() => patch(u, { isBanned: !u.isBanned }, u.isBanned ? 'Hesap aktif' : 'Hesap pasif; oturumları kapandı')}>{u.isBanned ? 'Aktif yap' : 'Pasif yap'}</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <Modal title="Yeni ekip hesabı" onClose={() => setCreating(false)}
          footer={<><button className="btn-secondary" onClick={() => setCreating(false)}>Vazgeç</button><button className="btn-primary" disabled={busy} onClick={create}>{busy ? 'Açılıyor…' : 'Hesabı aç'}</button></>}>
          <Field label="Kullanıcı adı" hint="3-32 karakter: harf, rakam, _ . -"><input className="input" maxLength={32} autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="E-posta"><input className="input" type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="İlk şifre" hint={`En az ${MIN_PASSWORD} karakter. Kişi ilk girişten sonra Hesabım’dan değiştirebilir.`}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} style={{ fontFamily: 'monospace' }} />
              <button type="button" className="btn-secondary" onClick={() => setForm({ ...form, password: randomPassword() })}>Yeni üret</button>
            </div>
          </Field>
          <Field label="Rol" hint={ROLE_HELP[form.role]}>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}
            </select>
          </Field>
        </Modal>
      )}

      {editing && (
        <Modal title={`Rol: ${editing.username}`} onClose={() => setEditing(null)}
          footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Vazgeç</button><button className="btn-primary" disabled={busy || editRole === editing.role} onClick={async () => { if (await patch(editing, { role: editRole }, 'Rol değişti')) setEditing(null) }}>Kaydet</button></>}>
          <Field label="Rol" hint={ROLE_HELP[editRole]}>
            <select className="input" value={editRole} onChange={(e) => setEditRole(e.target.value)}>
              {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r] || r}</option>)}
            </select>
          </Field>
        </Modal>
      )}

      {shownPassword && (
        <Modal title="Şifreyi şimdi kaydedin" onClose={() => setShownPassword(null)}
          footer={<button className="btn-primary" onClick={() => setShownPassword(null)}>Kaydettim</button>}>
          <p style={{ fontSize: 14, color: '#C9CDD6', marginBottom: 12 }}><strong>{shownPassword.username}</strong> hesabının şifresi aşağıda. Bu pencere kapanınca bir daha gösterilmez; kişiye güvenli bir yoldan iletin.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" readOnly value={shownPassword.password} style={{ fontFamily: 'monospace', fontSize: 15 }} onFocus={(e) => e.target.select()} />
            <button className="btn-secondary" onClick={() => navigator.clipboard?.writeText(shownPassword.password).then(() => toast.success('Kopyalandı'))}>Kopyala</button>
          </div>
        </Modal>
      )}
    </PanelLayout>
  )
}
