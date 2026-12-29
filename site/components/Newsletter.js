import { useRef, useState } from 'react'
import Link from 'next/link'
import { Mail, Check } from 'lucide-react'
import { clientPost } from '../lib/api'

// Haber bülteni (çift onay: e-postadaki bağlantıya tıklanınca abone olunur)
export default function Newsletter() {
  const [email, setEmail] = useState('')
  const [consent, setConsent] = useState(false)
  const [state, setState] = useState({ busy: false, ok: '', err: '' })
  const started = useRef(Date.now())
  const submit = async (e) => {
    e.preventDefault()
    if (!consent) { setState({ busy: false, ok: '', err: 'Onay kutusunu işaretleyin' }); return }
    setState({ busy: true, ok: '', err: '' })
    try {
      const r = await clientPost('/newsletter', { email, consent: true, elapsed: Date.now() - started.current, website2: e.target.website2?.value || '' })
      setState({ busy: false, ok: r.message || 'Onay e-postası gönderildi', err: '' })
      setEmail('')
    } catch (x) { setState({ busy: false, ok: '', err: x.message }) }
  }
  if (state.ok) return <div className="newsletter-ok"><Check size={18} /> {state.ok}</div>
  return (
    <form className="newsletter" onSubmit={submit} noValidate>
      <div className="newsletter-title"><Mail size={17} /> Bülten: turnuva duyuruları ve sonuçlar</div>
      <div className="newsletter-row">
        <input className="input" type="email" required placeholder="E-posta adresiniz" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-posta adresiniz" autoComplete="email" />
        <button className="btn btn-gold btn-sm" disabled={state.busy}>{state.busy ? 'Gönderiliyor' : 'Abone ol'}</button>
      </div>
      <input type="text" name="website2" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
      <label className="newsletter-consent">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Duyuru ve haber e-postaları almayı kabul ediyorum. İstediğim zaman her e-postadaki bağlantıyla ayrılabilirim. <Link href="/gizlilik">Gizlilik</Link></span>
      </label>
      {state.err ? <span className="err">{state.err}</span> : null}
    </form>
  )
}
