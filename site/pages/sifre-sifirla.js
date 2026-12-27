import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Eye, EyeOff } from 'lucide-react'
import AuthShell from '../components/AuthShell'
import { Field } from '../components/ui'
import { clientGet, clientPost } from '../lib/api'
import { useAuth } from '../lib/auth'

export default function Reset() {
  const router = useRouter()
  const { setMember } = useAuth()
  const token = typeof router.query.t === 'string' ? router.query.t : ''
  const [valid, setValid] = useState(null)
  const [pw, setPw] = useState({ a: '', b: '' })
  const [show, setShow] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!router.isReady) return
    if (!token) { setValid(false); return }
    clientGet(`/hesap/reset/${encodeURIComponent(token)}`).then((r) => setValid(!!r.valid)).catch(() => setValid(false))
  }, [router.isReady, token])

  const submit = async (e) => {
    e.preventDefault()
    setMsg('')
    if (pw.a !== pw.b) { setMsg('Şifreler aynı değil'); return }
    setBusy(true)
    try {
      const r = await clientPost('/hesap/reset', { token, password: pw.a })
      setMember(r.member)
      router.replace('/hesabim')
    } catch (x) { setMsg(x.message); setBusy(false) }
  }

  return (
    <AuthShell title="Yeni şifre" heading="Yeni şifre belirle" lead="Şifre en az 8 karakter olmalı; en az bir harf ve bir rakam içermeli.">
      {valid === null ? <p className="muted">Bağlantı kontrol ediliyor</p> : !valid ? (
        <div className="form" style={{ gap: 16 }}>
          <div className="alert" role="alert">Bağlantı geçersiz ya da süresi dolmuş. Yeni bir bağlantı isteyin.</div>
          <Link href="/sifremi-unuttum" className="btn btn-gold">Yeni bağlantı iste</Link>
        </div>
      ) : (
        <form className="form" onSubmit={submit} noValidate style={{ gap: 16 }}>
          <Field label="Yeni şifre">
            <div className="pw-wrap">
              <input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
              <button type="button" className="pw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </div>
          </Field>
          <Field label="Yeni şifre (tekrar)"><input className="input" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
          {msg ? <div className="alert" role="alert">{msg}</div> : null}
          <button className="btn btn-gold" type="submit" disabled={busy}>{busy ? 'Kaydediliyor' : 'Şifreyi kaydet'}</button>
          <p className="dim" style={{ margin: 0, fontSize: '0.82rem' }}>Kaydedince diğer cihazlardaki oturumların kapanır.</p>
        </form>
      )}
    </AuthShell>
  )
}
