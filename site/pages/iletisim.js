import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Mail, Phone, MapPin, Check } from 'lucide-react'
import Layout, { SocialLink } from '../components/Layout'
import { PageHead, Empty, Field } from '../components/ui'
import { contentFor, clientPost } from '../lib/api'

// 2026-12-29 — İletişim formu: mesaj yönetime e-postayla gider, gönderene "mesajınız alındı" e-postası gelir.
function ContactForm() {
  const [startedAt, setStartedAt] = useState(0)
  const [f, setF] = useState({ name: '', email: '', subject: '', message: '', consent: false, website2: '' })
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => { setStartedAt(Date.now()) }, [])
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const submit = async (ev) => {
    ev.preventDefault()
    const e = {}
    if (f.name.trim().length < 2) e.name = 'Adınızı yazın'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'Geçerli bir e-posta girin'
    if (f.subject.trim().length < 3) e.subject = 'Konu yazın'
    if (f.message.trim().length < 10) e.message = 'Mesajınız en az 10 karakter olmalı'
    if (!f.consent) e.consent = 'Devam etmek için aydınlatma metnini onaylayın'
    setErrors(e); setMsg('')
    if (Object.keys(e).length) { setMsg('Eksik alanları doldurun.'); return }
    setBusy(true)
    try { await clientPost('/contact', { ...f, elapsed: Date.now() - startedAt }); setDone(true) } catch (x) { setErrors(x.data?.errors || {}); setMsg(x.message) }
    setBusy(false)
  }
  if (done) {
    return (
      <div className="card success">
        <span className="ico"><Check size={40} /></span>
        <h2>Mesajınız alındı</h2>
        <p className="lead" style={{ margin: 0 }}>Teşekkürler. E-posta adresinize bir onay gönderdik; en kısa sürede size dönüş yapacağız.</p>
      </div>
    )
  }
  return (
    <form className="card card-pad form" onSubmit={submit} noValidate>
      <div className="hp" aria-hidden="true"><label>Web<input tabIndex={-1} autoComplete="off" value={f.website2} onChange={set('website2')} /></label></div>
      <div><div className="kicker">Mesaj gönderin</div><h2>Bize yazın</h2></div>
      <div className="form-grid">
        <Field label="Ad soyad" required error={errors.name}><input className={`input${errors.name ? ' bad' : ''}`} value={f.name} onChange={set('name')} maxLength={80} autoComplete="name" /></Field>
        <Field label="E-posta" required error={errors.email}><input className={`input${errors.email ? ' bad' : ''}`} type="email" value={f.email} onChange={set('email')} maxLength={160} autoComplete="email" /></Field>
      </div>
      <Field label="Konu" required error={errors.subject}><input className={`input${errors.subject ? ' bad' : ''}`} value={f.subject} onChange={set('subject')} maxLength={120} /></Field>
      <Field label="Mesajınız" required error={errors.message}><textarea className={`textarea${errors.message ? ' bad' : ''}`} value={f.message} onChange={set('message')} maxLength={3000} /></Field>
      <label className="check"><input type="checkbox" checked={f.consent} onChange={set('consent')} /> <span><Link href="/kvkk" target="_blank">KVKK aydınlatma metnini</Link> okudum; mesajıma yanıt verilmesi için adımın ve e-postamın işlenmesini anladım.</span></label>
      {errors.consent ? <span style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.consent}</span> : null}
      {msg ? <div className="alert" role="alert">{msg}</div> : null}
      <button className="btn btn-gold" type="submit" disabled={busy} style={{ justifySelf: 'start' }}>{busy ? 'Gönderiliyor' : 'Mesajı gönder'}</button>
    </form>
  )
}

export default function Contact({ content }) {
  const c = content || {}
  const socials = Object.entries(c.socials || {}).filter(([, v]) => v)
  const hasContact = c.contactEmail || c.contactPhone || c.contactAddress
  return (
    <Layout pageKey="iletisim" title="İletişim" content={c}>
      <PageHead pageKey="iletisim" content={c} kicker="Bize ulaşın" title="İletişim" lead="Takım kaydı, sponsorluk ve turnuva düzenletme için ilgili sayfalardaki formları kullanın. Diğer her konuda bize buradan yazın." />
      <section className="section-tight">
        <div className="wrap">
          {(hasContact || socials.length) ? (
            <div className="card card-pad" style={{ display: 'grid', gap: 18, maxWidth: 720 }}>
              {c.contactEmail ? <a href={`mailto:${c.contactEmail}`} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Mail color="var(--gold)" /> {c.contactEmail}</a> : null}
              {c.contactPhone ? <a href={`tel:${c.contactPhone.replace(/[^\d+]/g, '')}`} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Phone color="var(--gold)" /> {c.contactPhone}</a> : null}
              {c.contactAddress ? <p style={{ display: 'flex', gap: 12, margin: 0, whiteSpace: 'pre-line' }}><MapPin color="var(--gold)" style={{ flexShrink: 0 }} /> {c.contactAddress}</p> : null}
              {socials.length ? <div className="socials">{socials.map(([k, v]) => <SocialLink key={k} k={k} v={v} />)}</div> : null}
            </div>
          ) : <Empty>İletişim bilgilerimiz yakında burada olacak.</Empty>}
          <div style={{ maxWidth: 720, marginTop: 18 }}><ContactForm /></div>
          {c.companyName ? (
            <div className="card card-pad" style={{ display: 'grid', gap: 8, maxWidth: 720, marginTop: 18 }}>
              <div className="kicker" style={{ marginBottom: 4 }}>Şirket bilgileri</div>
              <b>{c.companyName}</b>
              {c.companyTaxOffice && c.companyTaxNo ? <span className="muted">Vergi dairesi ve no: {c.companyTaxOffice} · {c.companyTaxNo}</span> : null}
              {c.mersisNo ? <span className="muted">MERSİS no: {c.mersisNo}</span> : null}
            </div>
          ) : null}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const c = await contentFor(res)
  return { props: { content: c.data?.content || null } }
}
