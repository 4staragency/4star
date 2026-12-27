import { useState } from 'react'
import { useRouter } from 'next/router'
import toast from 'react-hot-toast'
import PanelLayout from '../../components/layout/PanelLayout'
import usePanelGuard from '../../hooks/usePanelGuard'
import api, { logout, ROLE_LABELS } from '../../lib/api'
import { Field, errMsg } from '../../components/panel/ui'

const MIN_PASSWORD = 10

export default function Hesap() {
  const user = usePanelGuard()
  const router = useRouter()
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', repeat: '' })
  const [busy, setBusy] = useState(false)

  if (!user) return null

  const change = async (e) => {
    e.preventDefault()
    if (form.newPassword.length < MIN_PASSWORD) return toast.error(`Yeni şifre en az ${MIN_PASSWORD} karakter olmalı`)
    if (form.newPassword !== form.repeat) return toast.error('Yeni şifreler aynı değil')
    setBusy(true)
    try {
      await api.post('/auth/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword })
      toast.success('Şifre değişti. Diğer cihazlardaki oturumlar kapandı.')
      setForm({ currentPassword: '', newPassword: '', repeat: '' })
    } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }

  const logoutAll = async () => {
    await logout(true)
    router.replace('/giris')
  }

  return (
    <PanelLayout user={user} title="Hesabım">
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
        <div className="card" style={{ padding: 20 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: '#F2F3F6', marginBottom: 12 }}>Bilgiler</h2>
          <p className="wos-muted">Kullanıcı adı</p><p style={{ marginBottom: 10, color: '#E8EAF0' }}>{user.username}</p>
          <p className="wos-muted">E-posta</p><p style={{ marginBottom: 10, color: '#E8EAF0' }}>{user.email}</p>
          <p className="wos-muted">Rol</p><p style={{ marginBottom: 16, color: '#E8EAF0' }}>{ROLE_LABELS[user.role] || user.role}</p>
          <button className="btn-secondary" onClick={logoutAll}>Tüm cihazlardan çıkış yap</button>
        </div>
        <form className="card" style={{ padding: 20 }} onSubmit={change}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: '#F2F3F6', marginBottom: 12 }}>Şifre değiştir</h2>
          <Field label="Mevcut şifre"><input type="password" className="input" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} /></Field>
          <Field label="Yeni şifre" hint={`En az ${MIN_PASSWORD} karakter`}><input type="password" className="input" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} /></Field>
          <Field label="Yeni şifre (tekrar)"><input type="password" className="input" autoComplete="new-password" value={form.repeat} onChange={(e) => setForm({ ...form, repeat: e.target.value })} /></Field>
          <button className="btn-primary" type="submit" disabled={busy || !form.currentPassword || !form.newPassword}>{busy ? 'Kaydediliyor…' : 'Şifreyi değiştir'}</button>
        </form>
      </div>
    </PanelLayout>
  )
}
