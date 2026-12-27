import { useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { login, logout, MANAGER_ROLES } from '../lib/api'

const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)/.test(n) && !n.startsWith('/giris') ? n : '/')

export default function Giris() {
  const router = useRouter()
  const [form, setForm] = useState({ login: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const u = await login(form.login.trim(), form.password)
      if (!MANAGER_ROLES.includes(u?.role)) {
        await logout()
        setError('Site paneline yalnız şirket sahibi ve yönetici hesapları girebilir.')
        setBusy(false)
        return
      }
      router.replace(safeNext(router.query.next))
    } catch (err) {
      const s = err.response?.status
      setError(err.response?.data?.message || (s === 429 ? 'Çok fazla deneme. Biraz sonra tekrar deneyin.' : 'Sunucuya ulaşılamadı.'))
      setBusy(false)
    }
  }

  return (
    <div className="wos-login">
      <Head><title>Giriş — 4STAR Site Paneli</title></Head>
      <div className="wos-login-inner">
        <img className="wos-login-logo" src="/brand/logo-512.png" alt="4STAR" />
        <form onSubmit={submit} className="card">
          <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 4, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Site paneli</h1>
          <p className="wos-muted" style={{ marginBottom: 24, textAlign: 'center' }}>Başvurular, takımlar, sponsorlar ve site içerikleri.</p>

          <label className="wos-label" htmlFor="login">Kullanıcı adı ya da e-posta</label>
          <input id="login" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus value={form.login}
            onChange={(e) => setForm({ ...form, login: e.target.value })} style={{ marginBottom: 14 }} />

          <label className="wos-label" htmlFor="password">Şifre</label>
          <input id="password" type="password" className="input" autoComplete="current-password" value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} style={{ marginBottom: 18 }} />

          {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 14 }}>{error}</p>}

          <button className="btn-primary" type="submit" disabled={busy || !form.login || !form.password} style={{ width: '100%', minHeight: 44, fontSize: 15, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            {busy ? 'Giriş yapılıyor…' : 'Giriş yap'}
          </button>
        </form>
      </div>
    </div>
  )
}
