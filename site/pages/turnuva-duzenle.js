import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, ClipboardList, Radio, Mic2, Award } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, Field } from '../components/ui'
import { serverGet, clientPost, contentFor } from '../lib/api'
import { BUDGET_LABELS } from '../lib/labels'

const STEPS = [
  { icon: ClipboardList, title: 'Planlama', text: 'Format, takım sayısı, puanlama ve takvimi birlikte belirleriz.' },
  { icon: Radio, title: 'Canlı yayın', text: 'Canlı puan tablosu, eleme akışı ve sonuç ekranlarıyla profesyonel yayın.' },
  { icon: Mic2, title: 'Yorumcu ve hakem', text: 'Maçları yöneten hakemler ve yayını anlatan yorumcular.' },
  { icon: Award, title: 'Sonuç ve ödül', text: 'Kesinleşen sonuçlar, şampiyon ekranı ve ödül dağıtımı.' },
]

export default function OrganizeTournament({ options, content }) {
  const [startedAt, setStartedAt] = useState(0)
  const [f, setF] = useState({ organizer: '', tournamentName: '', game: 'PUBG Mobile', format: '', teamCount: '', startDate: '', prizePool: '', needs: [], budget: 'BELIRSIZ', contactName: '', contactEmail: '', contactPhone: '', message: '', consent: false, website2: '' })
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => { setStartedAt(Date.now()) }, [])
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const toggleNeed = (n) => setF((s) => ({ ...s, needs: s.needs.includes(n) ? s.needs.filter((x) => x !== n) : [...s.needs, n] }))

  const submit = async (ev) => {
    ev.preventDefault()
    const e = {}
    if (f.organizer.trim().length < 2) e.organizer = 'Kişi ya da kurum adını yazın'
    if (!(Number(f.teamCount) > 0)) e.teamCount = 'Yaklaşık takım sayısını yazın'
    if (f.contactName.trim().length < 3) e.contactName = 'Adınızı ve soyadınızı yazın'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.contactEmail.trim())) e.contactEmail = 'Geçerli bir e-posta girin'
    if (f.contactPhone.replace(/\D/g, '').length < 10) e.contactPhone = 'Geçerli bir telefon numarası girin'
    if (!f.consent) e.consent = 'KVKK aydınlatma metnini onaylayın'
    setErrors(e); setMsg('')
    if (Object.keys(e).length) { setMsg('Eksik alanları doldurun.'); return }
    setBusy(true)
    try { await clientPost('/applications', { ...f, type: 'TOURNAMENT', elapsed: Date.now() - startedAt }); setDone(true); window.scrollTo({ top: 0, behavior: 'smooth' }) } catch (x) { setErrors(x.data?.errors || {}); setMsg(x.message) }
    setBusy(false)
  }

  if (done) {
    return (
      <Layout pageKey="turnuvaDuzenle" title="Başvurunuz alındı" content={content}>
        <section className="section"><div className="wrap"><div className="card success">
          <span className="ico"><Check size={40} /></span>
          <h2>Başvurunuz alındı</h2>
          <p className="lead" style={{ margin: 0 }}>Turnuva fikriniz bize ulaştı. Ekibimiz ayrıntıları konuşmak için sizinle iletişime geçecek.</p>
          <Link href="/" className="btn btn-gold">Ana sayfa</Link>
        </div></div></section>
      </Layout>
    )
  }

  return (
    <Layout pageKey="turnuvaDuzenle" title="Turnuva düzenletin" description="Kulübünüz, okulunuz ya da markanız için PUBG Mobile turnuvasını 4STAR düzenlesin." content={content}>
      <PageHead pageKey="turnuvaDuzenle" content={content} kicker="Organizasyon" title={<>Turnuvanızı <span className="gold-text">biz düzenleyelim</span></>} lead="Kulüp, okul, kafe ya da marka; hangi ölçekte olursa olsun turnuvanızı planlıyor, yönetiyor ve canlı yayınlıyoruz." />
      <section className="section-tight">
        <div className="wrap grid grid-4">
          {STEPS.map((s, i) => (
            <div key={s.title} className="card card-pad reveal" style={{ display: 'grid', gap: 10 }}>
              <span className="badge badge-navy" style={{ width: 'fit-content' }}>{i + 1}. adım</span>
              <s.icon size={26} color="var(--gold)" />
              <h3>{s.title}</h3>
              <p className="muted" style={{ margin: 0, fontSize: '0.93rem' }}>{s.text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="section-tight">
        <div className="wrap" style={{ maxWidth: 900 }}>
          <form className="card card-pad form" onSubmit={submit} noValidate>
            <div className="hp" aria-hidden="true"><label>Web<input tabIndex={-1} autoComplete="off" value={f.website2} onChange={set('website2')} /></label></div>
            <div><div className="kicker">Başvuru</div><h2>Turnuva bilgileri</h2></div>
            <div className="form-grid">
              <Field label="Kişi ya da kurum adı" required error={errors.organizer}><input className={`input${errors.organizer ? ' bad' : ''}`} value={f.organizer} onChange={set('organizer')} maxLength={80} /></Field>
              <Field label="Turnuva adı" hint="Belli değilse boş bırakın"><input className="input" value={f.tournamentName} onChange={set('tournamentName')} maxLength={80} /></Field>
              <Field label="Oyun"><input className="input" value={f.game} onChange={set('game')} maxLength={40} /></Field>
            </div>
            <div className="form-grid">
              <Field label="Format">
                <select className="select" value={f.format} onChange={set('format')}>
                  <option value="">Seçin</option>
                  {(options?.formats || []).map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </Field>
              <Field label="Yaklaşık takım sayısı" required error={errors.teamCount}><input className={`input${errors.teamCount ? ' bad' : ''}`} inputMode="numeric" value={f.teamCount} onChange={(e) => setF((s) => ({ ...s, teamCount: e.target.value.replace(/\D/g, '').slice(0, 4) }))} placeholder="16" /></Field>
              <Field label="Planlanan tarih"><input className="input" type="date" value={f.startDate} onChange={set('startDate')} /></Field>
              <Field label="Ödül havuzu"><input className="input" value={f.prizePool} onChange={set('prizePool')} maxLength={60} placeholder="Örn. 10.000 TL" /></Field>
            </div>
            <Field label="İhtiyaçlarınız">
              <div className="chips">{(options?.needs || []).map((n) => <button type="button" key={n} className={`chip${f.needs.includes(n) ? ' on' : ''}`} onClick={() => toggleNeed(n)} aria-pressed={f.needs.includes(n)}>{n}</button>)}</div>
            </Field>
            <Field label="Tahmini bütçe">
              <select className="select" value={f.budget} onChange={set('budget')} style={{ maxWidth: 360 }}>
                {(options?.budgets || Object.keys(BUDGET_LABELS)).map((b) => <option key={b} value={b}>{BUDGET_LABELS[b] || b}</option>)}
              </select>
            </Field>
            <h3 style={{ marginTop: 8 }}>İletişim</h3>
            <div className="form-grid">
              <Field label="Ad soyad" required error={errors.contactName}><input className={`input${errors.contactName ? ' bad' : ''}`} value={f.contactName} onChange={set('contactName')} maxLength={60} autoComplete="name" /></Field>
              <Field label="E-posta" required error={errors.contactEmail}><input className={`input${errors.contactEmail ? ' bad' : ''}`} type="email" value={f.contactEmail} onChange={set('contactEmail')} autoComplete="email" /></Field>
              <Field label="Telefon" required error={errors.contactPhone}><input className={`input${errors.contactPhone ? ' bad' : ''}`} value={f.contactPhone} onChange={set('contactPhone')} inputMode="tel" autoComplete="tel" /></Field>
            </div>
            <Field label="Açıklama" hint="Hedef kitle, mekân, özel istekler"><textarea className="textarea" value={f.message} onChange={set('message')} maxLength={2000} /></Field>
            <label className="check"><input type="checkbox" checked={f.consent} onChange={set('consent')} /> <span><Link href="/kvkk" target="_blank">KVKK aydınlatma metnini</Link> okudum, başvurum için iletişim bilgilerimin işlenmesini anladım.</span></label>
            {errors.consent ? <span style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.consent}</span> : null}
            {msg ? <div className="alert" role="alert">{msg}</div> : null}
            <button className="btn btn-gold" type="submit" disabled={busy} style={{ justifySelf: 'start' }}>{busy ? 'Gönderiliyor' : 'Başvuruyu gönder'}</button>
          </form>
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [o, c] = await Promise.all([serverGet('/form-options'), contentFor(res)])
  return { props: { options: o.ok ? o.data : null, content: c.data?.content || null } }
}
