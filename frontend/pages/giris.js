import { useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import { login } from '../lib/api'
import { BRAND } from '../lib/brand'
import { BrandMark } from '../components/layout/PanelLayout'

// Yalnız iç adres (/panel...) kabul edilir; dış adrese yönlendirme yapılmaz.
const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)/.test(n) && !n.startsWith('/giris') ? n : '/panel')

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
      await login(form.login.trim(), form.password)
      router.replace(safeNext(router.query.next))
    } catch (err) {
      const s = err.response?.status
      setError(err.response?.data?.message || (s === 429 ? 'Çok fazla deneme. Biraz sonra tekrar deneyin.' : 'Sunucuya ulaşılamadı.'))
      setBusy(false)
    }
  }

  return (
    <div className="wos-login">
      <Head><title>Giriş — {BRAND.name}</title></Head>
      <div className="wos-login-inner">
        {BRAND.logo && <img className="wos-login-logo" src="/brand/logo-512.png" alt={BRAND.name} />}
      <form onSubmit={submit} className="card">
        {!BRAND.logo && <div style={{ marginBottom: 22 }}><BrandMark size={20} /></div>}
        <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 4, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Yayın paneli</h1>
        <p className="wos-muted" style={{ marginBottom: 24, textAlign: 'center' }}>Hesabınızı şirket yöneticiniz açar.</p>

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
