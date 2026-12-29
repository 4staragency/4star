import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Eye, EyeOff } from 'lucide-react'
import AuthShell from '../components/AuthShell'
import CodeInput, { useCountdown } from '../components/CodeInput'
import { Field } from '../components/ui'
import { clientPost } from '../lib/api'
import { useAuth, safeNext } from '../lib/auth'

// Giriş (2026-12-29): şifre doğruysa ve cihaz tanınmıyorsa e-postaya giriş kodu gider; ikinci adımda
// kod girilir. Doğrulanmamış hesap doğrulama sayfasına yönlenir.
export default function Login() {
  const router = useRouter()
  const { member, ready, setMember } = useAuth()
  const next = safeNext(router.query.next)
  const [f, setF] = useState({ email: '', password: '' })
  const [show, setShow] = useState(false)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState(null) // { challenge, email }
  const [code, setCode] = useState('')
  const [remember, setRemember] = useState(true)
  const [left, setLeft] = useCountdown(0)
  useEffect(() => { if (ready && member && !step) router.replace(member.emailVerified ? next : `/dogrula?next=${encodeURIComponent(next)}`) }, [ready, member, next, router, step])

  const submit = async (e) => {
    e.preventDefault()
    setMsg(null)
    if (!f.email.trim() || !f.password) { setMsg({ t: 'E-posta ve şifreni gir' }); return }
    setBusy(true)
    try {
      const r = await clientPost('/hesap/login', f)
      if (r.needCode) {
        setStep({ challenge: r.challenge, email: r.email, newDevice: r.newDevice })
        setCode(''); setLeft(60); setBusy(false)
        return
      }
      setMember(r.member)
      router.replace(r.needVerify ? `/dogrula?next=${encodeURIComponent(next)}${r.mailError ? '&hata=1' : ''}` : next)
    } catch (x) { setMsg({ t: x.message }); setBusy(false) }
  }

  const submitCode = async (e) => {
    e.preventDefault()
    if (code.length !== 6) { setMsg({ t: 'E-postadaki 6 haneli kodu yaz' }); return }
    setBusy(true); setMsg(null)
    try {
      const r = await clientPost('/hesap/login/code', { challenge: step.challenge, code, remember })
      setMember(r.member)
      router.replace(next)
    } catch (x) {
      if (x.data?.restart) { setStep(null); setF((s) => ({ ...s, password: '' })) }
      if (x.data?.expired) setCode('')
      setMsg({ t: x.message }); setBusy(false)
    }
  }
  const resend = async () => {
    setMsg(null)
    try {
      await clientPost('/hesap/login/resend', { challenge: step.challenge })
      setLeft(60); setCode('')
      setMsg({ ok: true, t: 'Yeni kod gönderildi. Gelen kutunu ve gereksiz klasörünü kontrol et.' })
    } catch (x) {
      if (x.data?.retryAfter) setLeft(x.data.retryAfter)
      if (x.data?.restart) { setStep(null); setF((s) => ({ ...s, password: '' })) }
      setMsg({ t: x.message })
    }
  }
  const back = () => { setStep(null); setCode(''); setMsg(null); setF((s) => ({ ...s, password: '' })) }
  const alertBox = msg ? <div className={`alert${msg.ok ? ' ok' : ''}`} role={msg.ok ? 'status' : 'alert'}>{msg.t}</div> : null

  if (step) {
    return (
      <AuthShell title="Giriş kodu" heading="Giriş kodunu yaz" lead={`${step.newDevice === false ? 'Güvenliğin için' : 'Bu cihazı ilk kez kullanıyorsun.'} ${step.email} adresine 6 haneli bir giriş kodu gönderdik.`}>
        <form className="form" onSubmit={submitCode} noValidate style={{ gap: 16 }}>
          <CodeInput value={code} onChange={setCode} autoFocus disabled={busy} />
          <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> <span>Bu cihazı hatırla (ortak kullanılan bilgisayarlarda işaretleme)</span></label>
          {alertBox}
          <button className="btn btn-gold" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Giriş yapılıyor' : 'Girişi tamamla'}</button>
          <div className="code-meta">
            <button type="button" className="link-btn" onClick={back}>Geri dön</button>
            <button type="button" className="link-btn" onClick={resend} disabled={left > 0}>{left > 0 ? `Kodu tekrar gönder (${left} sn)` : 'Kodu tekrar gönder'}</button>
          </div>
          <p className="dim" style={{ margin: 0, fontSize: '0.88rem' }}>Kod 15 dakika geçerli. E-posta gelmediyse gereksiz klasörünü kontrol et.</p>
        </form>
      </AuthShell>
    )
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
        {alertBox}
        <button className="btn btn-gold" type="submit" disabled={busy}>{busy ? 'Giriş yapılıyor' : 'Giriş yap'}</button>
        <p className="dim" style={{ margin: 0, fontSize: '0.9rem' }}>Hesabın yok mu? <Link href={`/kaydol${router.query.next ? `?next=${encodeURIComponent(next)}` : ''}`} className="gold-link">Kaydol</Link></p>
        <p className="dim" style={{ margin: 0, fontSize: '0.9rem' }}><Link href="/sifremi-unuttum" className="gold-link">Şifremi unuttum</Link></p>
      </form>
    </AuthShell>
  )
}
