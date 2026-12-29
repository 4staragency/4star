import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, CheckCircle2, MonitorPlay, Trophy, Globe, Megaphone } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, Field } from '../components/ui'
import { serverGet, clientPost, contentFor } from '../lib/api'
import { BUDGET_LABELS } from '../lib/labels'

const WHY = [
  { icon: MonitorPlay, title: 'Canlı yayın ekranları', text: 'Puan tablosu, maç arası, sonuç ve kazanan ekranlarında logonuz izleyicinin önünde.' },
  { icon: Trophy, title: 'Turnuva adı', text: 'Ana sponsorlukta turnuva sizin markanızla anılır.' },
  { icon: Globe, title: 'Site ve sosyal medya', text: 'Sponsor vitrini, duyurular ve paylaşımlarda markanız etiketlenir.' },
  { icon: Megaphone, title: 'Etkinlik sonrası özet', text: 'Turnuva bitince yayın kayıtları ve ekran görüntüleriyle markanızın yer aldığı anları paylaşırız.' },
]

export default function BecomeSponsor({ packages, options, content }) {
  const [startedAt, setStartedAt] = useState(0)
  const [f, setF] = useState({ company: '', role: '', sector: '', website: '', package: '', budget: 'BELIRSIZ', contactName: '', contactEmail: '', contactPhone: '', message: '', consent: false, website2: '' })
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => { setStartedAt(Date.now()) }, [])
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const pick = (name) => { setF((s) => ({ ...s, package: name })); document.getElementById('basvuru')?.scrollIntoView({ behavior: 'smooth' }) }

  const submit = async (ev) => {
    ev.preventDefault()
    const e = {}
    if (f.company.trim().length < 2) e.company = 'Firma adını yazın'
    if (f.contactName.trim().length < 3) e.contactName = 'Adınızı ve soyadınızı yazın'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.contactEmail.trim())) e.contactEmail = 'Geçerli bir e-posta girin'
    if (f.contactPhone.replace(/\D/g, '').length < 10) e.contactPhone = 'Geçerli bir telefon numarası girin'
    if (!f.consent) e.consent = 'KVKK aydınlatma metnini onaylayın'
    setErrors(e); setMsg('')
    if (Object.keys(e).length) { setMsg('Eksik alanları doldurun.'); return }
    setBusy(true)
    try { await clientPost('/applications', { ...f, type: 'SPONSOR', elapsed: Date.now() - startedAt }); setDone(true); document.getElementById('basvuru')?.scrollIntoView({ behavior: 'smooth' }) } catch (x) { setErrors(x.data?.errors || {}); setMsg(x.message) }
    setBusy(false)
  }

  return (
    <Layout pageKey="sponsorOl" title="Sponsor olun" description="4STAR sponsorluk paketleri ve başvuru formu." content={content}>
      <PageHead pageKey="sponsorOl" content={content} kicker="İş birliği" title={<>Markanız <span className="gold-text">sahnede</span></>} lead="4STAR turnuvaları ve canlı yayınlarıyla markanızı e-spor kitlesine taşıyın. Paketleri inceleyin; bütçenize ve hedefinize uygun teklifi birlikte hazırlayalım." />

      {content?.audienceStats?.length ? (
        <section className="section-tight">
          <div className="wrap">
            <div className="sec-head center"><div className="kicker">Rakamlarla</div><h2>Kitlemiz</h2></div>
            <div className="aud-stats reveal">
              {content.audienceStats.map((s) => (
                <div key={s.label} className="aud-stat">
                  <b className="gold-text">{s.value}</b>
                  <span>{s.label}</span>
                  {s.note ? <small className="dim">{s.note}</small> : null}
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section-tight">
        <div className="wrap grid grid-4">
          {WHY.map((w) => (
            <div key={w.title} className="card card-pad reveal" style={{ display: 'grid', gap: 10 }}>
              <w.icon size={26} color="var(--gold)" />
              <h3>{w.title}</h3>
              <p className="muted" style={{ margin: 0, fontSize: '0.93rem' }}>{w.text}</p>
            </div>
          ))}
        </div>
      </section>

      {packages?.length ? (
        <section className="section-tight">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">Paketler</div><h2>Sponsorluk paketleri</h2><p className="lead">Fiyatlar etkinliğin büyüklüğüne ve süresine göre değişir. Paketi seçin, size özel teklif gönderelim.</p></div>
            <div className="grid grid-4">
              {packages.map((p) => (
                <div key={p.key + p.name} className={`card card-pad pkg reveal${p.key === 'MAIN' ? ' main' : ''}`}>
                  {p.key === 'MAIN' ? <span className="badge" style={{ justifySelf: 'start', width: 'fit-content' }}>En kapsamlı</span> : null}
                  <h3 className={p.key === 'MAIN' ? 'gold-text' : ''} style={{ fontSize: '1.35rem' }}>{p.name}</h3>
                  <ul>{p.perks.map((x) => <li key={x}><CheckCircle2 size={16} />{x}</li>)}</ul>
                  <button type="button" className={`btn ${p.key === 'MAIN' ? 'btn-gold' : 'btn-ghost'} btn-sm`} style={{ marginTop: 'auto' }} onClick={() => pick(p.name)}>Teklif isteyin</button>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section-tight" id="basvuru">
        <div className="wrap" style={{ maxWidth: 900 }}>
          {done ? (
            <div className="card success">
              <span className="ico"><Check size={40} /></span>
              <h2>Teşekkürler</h2>
              <p className="lead" style={{ margin: 0 }}>Başvurunuz bize ulaştı. Ekibimiz en kısa sürede sizinle iletişime geçecek.</p>
              <Link href="/" className="btn btn-gold">Ana sayfa</Link>
            </div>
          ) : (
            <form className="card card-pad form" onSubmit={submit} noValidate>
              <div className="hp" aria-hidden="true"><label>Web<input tabIndex={-1} autoComplete="off" value={f.website2} onChange={set('website2')} /></label></div>
              <div><div className="kicker">Başvuru</div><h2>Teklif isteyin</h2></div>
              <div className="form-grid">
                <Field label="Firma adı" required error={errors.company}><input className={`input${errors.company ? ' bad' : ''}`} value={f.company} onChange={set('company')} maxLength={80} autoComplete="organization" /></Field>
                <Field label="Sektör">
                  <select className="select" value={f.sector} onChange={set('sector')}>
                    <option value="">Seçin</option>
                    {(options?.sectors || []).map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Web sitesi"><input className="input" value={f.website} onChange={set('website')} placeholder="ornek.com" /></Field>
              </div>
              <div className="form-grid">
                <Field label="İlgilendiğiniz paket">
                  <select className="select" value={f.package} onChange={set('package')}>
                    <option value="">Henüz karar vermedim</option>
                    {(packages || []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                  </select>
                </Field>
                <Field label="Tahmini bütçe">
                  <select className="select" value={f.budget} onChange={set('budget')}>
                    {(options?.budgets || Object.keys(BUDGET_LABELS)).map((b) => <option key={b} value={b}>{BUDGET_LABELS[b] || b}</option>)}
                  </select>
                </Field>
              </div>
              <div className="form-grid">
                <Field label="Ad soyad" required error={errors.contactName}><input className={`input${errors.contactName ? ' bad' : ''}`} value={f.contactName} onChange={set('contactName')} maxLength={60} autoComplete="name" /></Field>
                <Field label="Görev / unvan"><input className="input" value={f.role} onChange={set('role')} maxLength={60} placeholder="Pazarlama müdürü" /></Field>
                <Field label="E-posta" required error={errors.contactEmail}><input className={`input${errors.contactEmail ? ' bad' : ''}`} type="email" value={f.contactEmail} onChange={set('contactEmail')} autoComplete="email" /></Field>
                <Field label="Telefon" required error={errors.contactPhone}><input className={`input${errors.contactPhone ? ' bad' : ''}`} value={f.contactPhone} onChange={set('contactPhone')} inputMode="tel" autoComplete="tel" /></Field>
              </div>
              <Field label="Mesajınız" hint="Hedefleriniz, düşündüğünüz turnuva ya da dönem"><textarea className="textarea" value={f.message} onChange={set('message')} maxLength={2000} /></Field>
              <label className="check"><input type="checkbox" checked={f.consent} onChange={set('consent')} /> <span><Link href="/kvkk" target="_blank">KVKK aydınlatma metnini</Link> okudum, başvurum için iletişim bilgilerimin işlenmesini anladım.</span></label>
              {errors.consent ? <span style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.consent}</span> : null}
              {msg ? <div className="alert" role="alert">{msg}</div> : null}
              <button className="btn btn-gold" type="submit" disabled={busy} style={{ justifySelf: 'start' }}>{busy ? 'Gönderiliyor' : 'Başvuruyu gönder'}</button>
            </form>
          )}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [s, o, c] = await Promise.all([serverGet('/sponsors'), serverGet('/form-options'), contentFor(res)])
  return { props: { packages: s.data?.packages || [], options: o.ok ? o.data : null, content: c.data?.content || null } }
}
