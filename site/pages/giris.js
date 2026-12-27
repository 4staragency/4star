import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Eye, EyeOff } from 'lucide-react'
import AuthShell from '../components/AuthShell'
import { Field } from '../components/ui'
import { clientPost } from '../lib/api'
import { useAuth, safeNext } from '../lib/auth'

export default function Login() {
  const router = useRouter()
  const { member, ready, setMember } = useAuth()
  const next = safeNext(router.query.next)
  const [f, setF] = useState({ email: '', password: '' })
  const [show, setShow] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (ready && member) router.replace(next) }, [ready, member, next, router])

  const submit = async (e) => {
    e.preventDefault()
    setMsg('')
    if (!f.email.trim() || !f.password) { setMsg('E-posta ve şifreni gir'); return }
    setBusy(true)
    try {
      const r = await clientPost('/hesap/login', f)
      setMember(r.member)
      router.replace(next)
    } catch (x) { setMsg(x.message); setBusy(false) }
  }

  return (
    <AuthShell title="Giriş yap" heading="Giriş yap" lead="Takım başvurularını hesabından takip et.">
      <form className="form" onSubmit={submit} noValidate style={{ gap: 16 }}>
        <Field label="E-posta"><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Şifre">
          <div className="pw-wrap">
            <input className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            <button type="button" className="pw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
        </Field>
        {msg ? <div className="alert" role="alert">{msg}</div> : null}
        <button className="btn btn-gold" type="submit" disabled={busy}>{busy ? 'Giriş yapılıyor' : 'Giriş yap'}</button>
        <p className="dim" style={{ margin: 0, fontSize: '0.9rem' }}>Hesabın yok mu? <Link href={`/kaydol${router.query.next ? `?next=${encodeURIComponent(next)}` : ''}`} className="gold-link">Kaydol</Link></p>
        <p className="dim" style={{ margin: 0, fontSize: '0.9rem' }}><Link href="/sifremi-unuttum" className="gold-link">Şifremi unuttum</Link></p>
      </form>
    </AuthShell>
  )
}
