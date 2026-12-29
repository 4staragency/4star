import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { LogOut, Plus } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, Field, TeamLogo } from '../components/ui'
import { clientGet, clientPatch, clientPost } from '../lib/api'
import CodeInput, { useCountdown } from '../components/CodeInput'
import { useAuth } from '../lib/auth'
import { fmtDate } from '../lib/labels'

const BADGE = { PENDING: 'badge-navy', APPROVED: '', REJECTED: 'badge-bad', HIDDEN: 'badge-dim' }

export default function Account() {
  const router = useRouter()
  const { member, ready, setMember, logout } = useAuth()
  const [teams, setTeams] = useState(null)
  useEffect(() => { if (ready && !member) router.replace('/giris?next=/hesabim'); else if (ready && member && !member.emailVerified) router.replace('/dogrula?next=/hesabim') }, [ready, member, router])
  const loadTeams = useCallback(() => { clientGet('/hesap/teams').then((r) => setTeams(r.teams)).catch(() => setTeams([])) }, [])
  useEffect(() => { if (member) loadTeams() }, [member, loadTeams])
  if (!ready || !member || !member.emailVerified) return <Layout title="Hesabım"><section className="section"><div className="wrap center dim">Yükleniyor</div></section></Layout>

  return (
    <Layout title="Hesabım">
      <PageHead kicker="4STAR hesabı" title={<>Merhaba, <span className="gold-text">{member.displayName}</span></>} lead={`${member.email} · Üyelik: ${fmtDate(member.createdAt)}`} />
      <section className="section-tight">
        <div className="wrap account-grid">
          <div className="card card-pad form-section">
            <div className="sec-row" style={{ marginBottom: 0 }}>
              <div className="form-section-title"><span className="n">1</span> Takımlarım</div>
              <Link href="/kayit" className="btn btn-gold btn-sm"><Plus size={15} /> Takım kaydet</Link>
            </div>
            {!teams ? <p className="dim">Yükleniyor</p> : !teams.length ? (
              <p className="muted" style={{ margin: 0 }}>Henüz takım başvurun yok. Takımını kaydet; incelenince durumu burada görürsün.</p>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {teams.map((t) => (
                  <div key={t.id} className="my-team">
                    <TeamLogo team={t} size={52} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b>{t.name}</b> {t.tag ? <span className="dim">{t.tag}</span> : null}
                      <div className="dim" style={{ fontSize: '0.84rem' }}>{t.playerCount} oyuncu · {fmtDate(t.createdAt)}</div>
                    </div>
                    <span className={`badge ${BADGE[t.status] || ''}`}>{t.statusText}</span>
                    {t.status === 'APPROVED' ? <Link href={`/takimlar/${t.slug}`} className="btn btn-ghost btn-sm">Sayfası</Link> : null}
                  </div>
                ))}
              </div>
            )}
            <p className="dim" style={{ margin: 0, fontSize: '0.84rem' }}>Onaylanan takımda değişiklik için bizimle iletişime geçin.</p>
          </div>

          <Profile member={member} onSaved={setMember} />
          <PasswordForm />
          <EmailForm member={member} onChanged={setMember} />
          <div className="card card-pad form-section">
            <div className="form-section-title"><span className="n">5</span> Oturum ve hesap</div>
            <button className="btn btn-ghost" style={{ justifySelf: 'start' }} onClick={async () => { await logout(); router.push('/') }}><LogOut size={16} /> Çıkış yap</button>
            <DeleteAccount onDeleted={() => { setMember(null); router.push('/') }} />
          </div>
        </div>
      </section>
    </Layout>
  )
}

function Profile({ member, onSaved }) {
  const [f, setF] = useState({ displayName: member.displayName || '', phone: member.phone || '', pubgId: member.pubgId || '', discord: member.discord || '' })
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: k === 'pubgId' ? e.target.value.replace(/\D/g, '').slice(0, 14) : e.target.value }))
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null); setErrors({})
    try { const r = await clientPatch('/hesap/me', f); onSaved(r.member); setMsg({ ok: true, t: 'Kaydedildi' }) } catch (x) { setErrors(x.data?.errors || {}); setMsg({ ok: false, t: x.message }) }
    setBusy(false)
  }
  return (
    <form className="card card-pad form-section" onSubmit={save} noValidate>
      <div className="form-section-title"><span className="n">2</span> Profil</div>
      <p className="dim" style={{ margin: 0, fontSize: '0.86rem' }}>Telefon, PUBG ID ve Discord sitede görünmez; takım kaydında kolaylık için doldurulur.</p>
      <div className="form-grid">
        <Field label="Görünen ad" error={errors.displayName}><input className={`input${errors.displayName ? ' bad' : ''}`} value={f.displayName} onChange={set('displayName')} maxLength={30} /></Field>
        <Field label="Telefon" error={errors.phone}><input className={`input${errors.phone ? ' bad' : ''}`} value={f.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" placeholder="05xx xxx xx xx" /></Field>
        <Field label="PUBG ID" error={errors.pubgId}><input className={`input${errors.pubgId ? ' bad' : ''}`} value={f.pubgId} onChange={set('pubgId')} inputMode="numeric" /></Field>
        <Field label="Discord"><input className="input" value={f.discord} onChange={set('discord')} maxLength={40} /></Field>
      </div>
      {msg ? <div className={`alert${msg.ok ? ' ok' : ''}`} role="status">{msg.t}</div> : null}
      <button className="btn btn-navy btn-sm" style={{ justifySelf: 'start' }} disabled={busy}>{busy ? 'Kaydediliyor' : 'Kaydet'}</button>
    </form>
  )
}

function PasswordForm() {
  const [f, setF] = useState({ current: '', next: '' })
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null)
    try { await clientPost('/hesap/password', f); setF({ current: '', next: '' }); setMsg({ ok: true, t: 'Şifren değişti. Diğer cihazlardaki oturumlar kapatıldı.' }) } catch (x) { setMsg({ ok: false, t: x.message }) }
    setBusy(false)
  }
  return (
    <form className="card card-pad form-section" onSubmit={save} noValidate>
      <div className="form-section-title"><span className="n">3</span> Şifre değiştir</div>
      <div className="form-grid">
        <Field label="Mevcut şifre"><input className="input" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field label="Yeni şifre" hint="En az 8 karakter, bir harf ve bir rakam"><input className="input" type="password" autoComplete="new-password" maxLength={72} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
      </div>
      {msg ? <div className={`alert${msg.ok ? ' ok' : ''}`} role="status">{msg.t}</div> : null}
      <button className="btn btn-navy btn-sm" style={{ justifySelf: 'start' }} disabled={busy || !f.current || !f.next}>{busy ? 'Değiştiriliyor' : 'Şifreyi değiştir'}</button>
    </form>
  )
}

// 2026-12-29 — E-posta adresi değiştirme: şifre + yeni adres → yeni adrese kod → onay
function EmailForm({ member, onChanged }) {
  const [step, setStep] = useState('form')
  const [f, setF] = useState({ email: '', password: '' })
  const [sentTo, setSentTo] = useState('')
  const [code, setCode] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useCountdown(0)
  const send = async (e) => {
    e?.preventDefault(); setBusy(true); setMsg(null)
    try { const r = await clientPost('/hesap/email', f); setSentTo(r.email); setStep('code'); setCode(''); setLeft(60) } catch (x) { setMsg({ ok: false, t: x.message }); if (x.data?.retryAfter) setLeft(x.data.retryAfter) }
    setBusy(false)
  }
  const confirm = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      const r = await clientPost('/hesap/email/confirm', { code })
      onChanged(r.member); setStep('form'); setF({ email: '', password: '' })
      setMsg({ ok: true, t: 'E-posta adresin değişti. Eski adresine bilgilendirme gönderildi; diğer cihazlardaki oturumlar kapatıldı.' })
    } catch (x) { setMsg({ ok: false, t: x.message }); setCode(''); if (x.data?.expired) setStep('form') }
    setBusy(false)
  }
  return step === 'code' ? (
    <form className="card card-pad form-section" onSubmit={confirm} noValidate>
      <div className="form-section-title"><span className="n">4</span> E-posta adresini değiştir</div>
      <p className="muted" style={{ margin: 0 }}>{sentTo} adresine 6 haneli kod gönderdik. Kodu yazınca adresin değişir.</p>
      <Field label="Doğrulama kodu"><CodeInput id="eposta-kod" value={code} onChange={setCode} autoFocus disabled={busy} /></Field>
      {msg ? <div className={`alert${msg.ok ? ' ok' : ''}`} role="status">{msg.t}</div> : null}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn btn-navy btn-sm" disabled={busy || code.length !== 6}>{busy ? 'Doğrulanıyor' : 'Onayla'}</button>
        <button type="button" className="link-btn" disabled={left > 0 || busy} onClick={() => send()}>{left > 0 ? `Yeni kod (${left} sn)` : 'Yeni kod gönder'}</button>
        <button type="button" className="link-btn" onClick={() => { setStep('form'); setMsg(null) }}>Vazgeç</button>
      </div>
    </form>
  ) : (
    <form className="card card-pad form-section" onSubmit={send} noValidate>
      <div className="form-section-title"><span className="n">4</span> E-posta adresini değiştir</div>
      <p className="muted" style={{ margin: 0 }}>Şu anki adresin: <b>{member.email}</b>. Yeni adrese bir doğrulama kodu göndereceğiz.</p>
      <div className="form-grid">
        <Field label="Yeni e-posta"><input className="input" type="email" autoComplete="email" maxLength={120} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Şifren"><input className="input" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      </div>
      {msg ? <div className={`alert${msg.ok ? ' ok' : ''}`} role="status">{msg.t}</div> : null}
      <button className="btn btn-navy btn-sm" style={{ justifySelf: 'start' }} disabled={busy || !f.email || !f.password}>{busy ? 'Gönderiliyor' : 'Kod gönder'}</button>
    </form>
  )
}

function DeleteAccount({ onDeleted }) {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  if (!open) return <button className="link-danger" onClick={() => setOpen(true)}>Hesabımı sil</button>
  const go = async () => {
    setBusy(true); setMsg('')
    try { await clientPost('/hesap/delete', { password: pw }); onDeleted() } catch (x) { setMsg(x.message); setBusy(false) }
  }
  return (
    <div className="danger-box">
      <b>Hesabını silmek üzeresin</b>
      <p className="muted" style={{ margin: 0, fontSize: '0.88rem' }}>Hesabın ve incelemedeki ya da reddedilen başvuruların kalıcı olarak silinir. Onaylanmış takımın sitede kalır; hesabınla bağı ve kaptan iletişim bilgileri kaldırılır. Takımın da kaldırılmasını istersen bize yaz.</p>
      <Field label="Onay için şifren"><input className="input" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      {msg ? <div className="alert" role="alert">{msg}</div> : null}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn btn-danger btn-sm" disabled={!pw || busy} onClick={go}>{busy ? 'Siliniyor' : 'Hesabı kalıcı olarak sil'}</button>
        <button className="btn btn-ghost btn-sm" onClick={() => { setOpen(false); setPw(''); setMsg('') }}>Vazgeç</button>
      </div>
    </div>
  )
}
