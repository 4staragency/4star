import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import AuthShell from '../components/AuthShell'
import CodeInput, { useCountdown } from '../components/CodeInput'
import { clientPost } from '../lib/api'
import { useAuth, safeNext } from '../lib/auth'

// 2026-12-29 — Hesap doğrulama: kayıttan (ya da doğrulanmamış hesapla girişten) sonra e-postaya giden
// 6 haneli kod burada girilir. Doğrulanınca bu cihaz güvenilen cihaz olur.
export default function Verify() {
  const router = useRouter()
  const { member, ready, setMember, logout } = useAuth()
  const next = safeNext(router.query.next)
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useCountdown(60)

  useEffect(() => {
    if (!ready) return
    if (!member) router.replace(`/giris?next=${encodeURIComponent(next)}`)
    else if (member.emailVerified) router.replace(next)
  }, [ready, member, next, router])
  useEffect(() => {
    if (router.query.hata) setMsg({ ok: false, t: 'Doğrulama kodu gönderilemedi. Birazdan Kodu tekrar gönder düğmesine bas.' })
  }, [router.query.hata])

  const submit = async (e) => {
    e.preventDefault()
    if (code.length !== 6) { setMsg({ ok: false, t: 'E-postadaki 6 haneli kodu yaz' }); return }
    setBusy(true); setMsg(null)
    try {
      const r = await clientPost('/hesap/verify', { code })
      setMember(r.member)
      router.replace(next)
    } catch (x) {
      setMsg({ ok: false, t: x.message })
      if (x.data?.expired) setCode('')
      setBusy(false)
    }
  }
  const resend = async () => {
    setMsg(null)
    try {
      await clientPost('/hesap/verify/resend', {})
      setLeft(60); setCode('')
      setMsg({ ok: true, t: 'Yeni kod gönderildi. Gelen kutunu ve gereksiz klasörünü kontrol et.' })
    } catch (x) {
      if (x.data?.retryAfter) setLeft(x.data.retryAfter)
      setMsg({ ok: false, t: x.message })
    }
  }
  const out = async () => { await logout(); router.replace('/kaydol') }

  if (!ready || !member || member.emailVerified) {
    return <AuthShell title="E-posta doğrulama" heading="E-posta doğrulama"><p className="dim">Yükleniyor</p></AuthShell>
  }
  return (
    <AuthShell title="E-posta doğrulama" heading="E-postanı doğrula" lead={`${member.email} adresine 6 haneli bir kod gönderdik. Kodu aşağıya yaz.`}>
      <form className="form" onSubmit={submit} noValidate style={{ gap: 16 }}>
        <CodeInput value={code} onChange={setCode} autoFocus disabled={busy} />
        {msg ? <div className={`alert${msg.ok ? ' ok' : ''}`} role={msg.ok ? 'status' : 'alert'}>{msg.t}</div> : null}
        <button className="btn btn-gold" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Doğrulanıyor' : 'Doğrula'}</button>
        <div className="code-meta">
          <span className="dim">Kod 15 dakika geçerli.</span>
          <button type="button" className="link-btn" onClick={resend} disabled={left > 0}>{left > 0 ? `Kodu tekrar gönder (${left} sn)` : 'Kodu tekrar gönder'}</button>
        </div>
        <p className="dim" style={{ margin: 0, fontSize: '0.88rem' }}>E-posta gelmediyse gereksiz klasörünü kontrol et. Adresi yanlış yazdıysan <button type="button" className="link-btn" onClick={out}>çıkış yapıp yeniden kaydol</button>; doğrulanmayan hesap 48 saatte kendiliğinden silinir.</p>
      </form>
    </AuthShell>
  )
}
