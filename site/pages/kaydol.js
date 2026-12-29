import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Eye, EyeOff } from 'lucide-react'
import AuthShell from '../components/AuthShell'
import { Field } from '../components/ui'
import { clientPost } from '../lib/api'
import { useAuth, safeNext } from '../lib/auth'

export default function SignUp() {
  const router = useRouter()
  const { member, ready, setMember } = useAuth()
  const next = safeNext(router.query.next)
  const [f, setF] = useState({ displayName: '', email: '', password: '', consent: false, adult: false, website2: '' })
  const [startedAt, setStartedAt] = useState(0)
  const [show, setShow] = useState(false)
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setStartedAt(Date.now()) }, [])
  useEffect(() => { if (ready && member && !busy) router.replace(member.emailVerified ? next : `/dogrula?next=${encodeURIComponent(next)}`) }, [ready, member, next, router, busy])
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setMsg('')
    const er = {}
    if (f.displayName.trim().length < 3) er.displayName = 'En az 3 karakter'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) er.email = 'Geçerli bir e-posta girin'
    if (f.password.length < 8 || !/\d/.test(f.password) || !/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(f.password)) er.password = 'En az 8 karakter, bir harf ve bir rakam'
    if (!f.consent) er.consent = 'KVKK aydınlatma metnini onaylayın'
    if (!f.adult) er.adult = '18 yaş onayı gerekli'
    setErrors(er)
    if (Object.keys(er).length) return
    setBusy(true)
    try {
      const r = await clientPost('/hesap/register', { ...f, elapsed: Date.now() - startedAt })
      router.replace(`/dogrula?next=${encodeURIComponent(next)}${r.mailError ? '&hata=1' : ''}`)
      setMember(r.member)
    } catch (x) { setErrors(x.data?.errors || {}); setMsg(x.message); setBusy(false) }
  }

  return (
    <AuthShell title="Kaydol" heading="Kaydol" lead="Hesabınla takımını kaydet ve başvurunun durumunu takip et. Kayıttan sonra e-postana bir doğrulama kodu göndereceğiz.">
      <form className="form" onSubmit={submit} noValidate style={{ gap: 14 }}>
        <div className="hp" aria-hidden="true"><label>Web sitesi<input tabIndex={-1} autoComplete="off" value={f.website2} onChange={set('website2')} /></label></div>
        <Field label="Görünen ad" required error={errors.displayName} hint="Oyun içi adın olabilir"><input className={`input${errors.displayName ? ' bad' : ''}`} value={f.displayName} onChange={set('displayName')} maxLength={30} autoComplete="nickname" /></Field>
        <Field label="E-posta" required error={errors.email}><input className={`input${errors.email ? ' bad' : ''}`} type="email" autoComplete="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Şifre" required error={errors.password} hint="En az 8 karakter; en az bir harf ve bir rakam">
          <div className="pw-wrap">
            <input className={`input${errors.password ? ' bad' : ''}`} type={show ? 'text' : 'password'} autoComplete="new-password" value={f.password} onChange={set('password')} maxLength={72} />
            <button type="button" className="pw-eye" onClick={() => setShow((v) => !v)} aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
        </Field>
        <label className="check"><input type="checkbox" checked={f.consent} onChange={set('consent')} /> <span><Link href="/kvkk" target="_blank">KVKK aydınlatma metnini</Link> okudum, hesap bilgilerimin işlenmesini anladım.</span></label>
        {errors.consent ? <span style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.consent}</span> : null}
        <label className="check"><input type="checkbox" checked={f.adult} onChange={set('adult')} /> <span>18 yaşından büyüğüm.</span></label>
        {errors.adult ? <span style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.adult}</span> : null}
        {msg ? <div className="alert" role="alert">{msg}</div> : null}
        <button className="btn btn-gold" type="submit" disabled={busy}>{busy ? 'Hesap açılıyor' : 'Hesap aç'}</button>
        <p className="dim" style={{ margin: 0, fontSize: '0.9rem' }}>Zaten hesabın var mı? <Link href={`/giris${router.query.next ? `?next=${encodeURIComponent(next)}` : ''}`} className="gold-link">Giriş yap</Link></p>
      </form>
    </AuthShell>
  )
}
