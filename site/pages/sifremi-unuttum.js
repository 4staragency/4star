import { useRef, useState } from 'react'
import Link from 'next/link'
import AuthShell from '../components/AuthShell'
import { Field } from '../components/ui'
import { clientPost } from '../lib/api'

export default function Forgot() {
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState({ ok: '', err: '' })
  const [busy, setBusy] = useState(false)
  const started = useRef(Date.now())
  const submit = async (e) => {
    e.preventDefault()
    if (!email.trim()) { setMsg({ ok: '', err: 'E-posta adresini yaz' }); return }
    setBusy(true); setMsg({ ok: '', err: '' })
    try {
      const r = await clientPost('/hesap/forgot', { email, startedAt: started.current })
      setMsg({ ok: r.message || 'Bağlantı gönderildi', err: '' })
    } catch (x) { setMsg({ ok: '', err: x.message }) }
    setBusy(false)
  }
  return (
    <AuthShell title="Şifremi unuttum" heading="Şifremi unuttum" lead="Hesabının e-posta adresini yaz, şifre sıfırlama bağlantısı gönderelim.">
      {msg.ok ? (
        <div className="form" style={{ gap: 16 }}>
          <div className="alert ok" role="status">{msg.ok}</div>
          <Link href="/giris" className="btn btn-ghost">Girişe dön</Link>
        </div>
      ) : (
        <form className="form" onSubmit={submit} noValidate style={{ gap: 16 }}>
          <Field label="E-posta"><input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {msg.err ? <div className="alert" role="alert">{msg.err}</div> : null}
          <button className="btn btn-gold" type="submit" disabled={busy}>{busy ? 'Gönderiliyor' : 'Bağlantı gönder'}</button>
          <p className="dim" style={{ margin: 0, fontSize: '0.9rem' }}><Link href="/giris" className="gold-link">Girişe dön</Link></p>
        </form>
      )}
    </AuthShell>
  )
}
