import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, Plus, Trash2, ShieldCheck } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, Field, ImageInput } from '../components/ui'
import { serverGet, clientPost, contentFor } from '../lib/api'
import { ROLE_LABELS, SOCIAL_LABELS } from '../lib/labels'
import { useAuth } from '../lib/auth'

const newPlayer = (i) => ({ nickname: '', pubgId: '', role: i === 0 ? 'IGL' : '', photoUrl: null, isSubstitute: false })
const SOCIAL_KEYS = ['instagram', 'youtube', 'tiktok', 'discord']
const DRAFT_KEY = '4star-kayit-taslak'

export default function Register({ options, content }) {
  const min = options?.minPlayers || 4
  const max = options?.maxPlayers || 6
  const [startedAt, setStartedAt] = useState(0)
  const [f, setF] = useState({ name: '', tag: '', logoUrl: null, city: '', description: '', socials: {}, captainName: '', captainPhone: '', captainEmail: '', captainDiscord: '', consent: false, adult: false, website2: '' })
  const [players, setPlayers] = useState(() => Array.from({ length: min }, (_, i) => newPlayer(i)))
  const [errors, setErrors] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(null)
  const { member, ready, setMember } = useAuth()
  useEffect(() => { setStartedAt(Date.now()) }, [])
  // 2026-12-29 — taslak: oturum düşerse ya da sayfa yenilenirse yazılanlar bu sekmede saklanır, girişten dönünce geri gelir.
  // Onay kutuları taslaktan geri yüklenmez (her gönderimde yeniden işaretlenir).
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null')
      if (d?.f) setF((s) => ({ ...s, ...d.f, consent: false, adult: false, website2: '' }))
      if (Array.isArray(d?.players) && d.players.length) setPlayers(d.players.slice(0, max))
    } catch { /* bozuk taslak yok sayılır */ }
  }, [max])
  useEffect(() => {
    if (done) { try { sessionStorage.removeItem(DRAFT_KEY) } catch { /* özel mod */ } return undefined }
    const t = setTimeout(() => {
      try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ f: { ...f, consent: false, adult: false, website2: '' }, players })) } catch { /* özel mod */ }
    }, 400)
    return () => clearTimeout(t)
  }, [f, players, done])
  // Kaptan alanları hesaptan dolar (boşsa); üye isterse değiştirebilir
  useEffect(() => {
    if (!member) return
    setF((s) => ({ ...s, captainEmail: s.captainEmail || member.email || '', captainPhone: s.captainPhone || member.phone || '', captainDiscord: s.captainDiscord || member.discord || '' }))
  }, [member])

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }))
  const setSocial = (k) => (e) => setF((s) => ({ ...s, socials: { ...s.socials, [k]: e.target.value } }))
  const setP = (i, k, v) => setPlayers((ps) => ps.map((p, j) => (j === i ? { ...p, [k]: v } : p)))
  const filled = useMemo(() => players.filter((p) => p.nickname.trim()).length, [players])

  const validate = () => {
    const e = {}
    if (f.name.trim().length < 2) e.name = 'Takım adı en az 2 karakter olmalı'
    if (!/^[A-Za-z0-9ÇĞİÖŞÜçğıöşü]{2,6}$/.test(f.tag.trim())) e.tag = 'Kısaltma 2-6 harf/rakam olmalı'
    if (!f.logoUrl) e.logoUrl = 'Takım logosu yükleyin'
    if (f.captainName.trim().length < 3) e.captainName = 'Kaptanın adı soyadı'
    if (f.captainPhone.replace(/\D/g, '').length < 10) e.captainPhone = 'Geçerli bir telefon numarası girin'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.captainEmail.trim())) e.captainEmail = 'Geçerli bir e-posta girin'
    const list = players.filter((p) => p.nickname.trim())
    if (list.length < min) e.players = `En az ${min} oyuncu girin`
    players.forEach((p, i) => { if (p.nickname.trim() && !/^\d{5,14}$/.test(p.pubgId.trim())) e[`player${i}`] = 'PUBG ID girin (yalnız rakam)' })
    const names = list.map((p) => p.nickname.trim().toLocaleLowerCase('tr'))
    if (new Set(names).size !== names.length) e.players = 'Aynı oyuncu adı iki kez yazılmış'
    if (!f.consent) e.consent = 'KVKK aydınlatma metnini onaylayın'
    if (!f.adult) e.adult = '18 yaş onayı gerekli'
    return e
  }

  const submit = async (ev) => {
    ev.preventDefault()
    setMsg('')
    const e = validate()
    setErrors(e)
    if (Object.keys(e).length) { setMsg('Eksik ya da hatalı alanlar var. Kırmızı işaretli yerleri düzeltin.'); scrollToError(); return }
    setBusy(true)
    try {
      const list = players.filter((p) => p.nickname.trim())
      const r = await clientPost('/teams/register', { ...f, tag: f.tag.trim(), players: list, elapsed: Date.now() - startedAt })
      setDone(r.team || { name: f.name })
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (x) {
      if (x.status === 401) { setMember(null); setBusy(false); return }
      const se = x.data?.errors || {}
      // sunucu oyuncu hatasını filtrelenmiş listeye göre verir → doldurulmuş satırlara eşle
      const mapped = {}
      const idx = players.map((p, i) => (p.nickname.trim() ? i : -1)).filter((i) => i >= 0)
      for (const [k, v] of Object.entries(se)) {
        const m = /^player(\d+)$/.exec(k)
        mapped[m ? `player${idx[Number(m[1])] ?? m[1]}` : k] = v
      }
      setErrors(mapped)
      setMsg(x.message)
      scrollToError()
    }
    setBusy(false)
  }

  if (options && options.registrationOpen === false) {
    return (
      <Layout pageKey="kayit" title="Takım kaydı" content={content}>
        <PageHead pageKey="kayit" content={content} kicker="Başvuru" title="Takım kaydı" />
        <section className="section-tight"><div className="wrap"><div className="alert info">Takım kaydı şu an kapalı. Yeni dönem açıldığında bu sayfadan başvurabilirsiniz.</div></div></section>
      </Layout>
    )
  }

  if (ready && member && !member.emailVerified) {
    return (
      <Layout pageKey="kayit" title="Takım kaydı" content={content}>
        <PageHead pageKey="kayit" content={content} kicker="Başvuru" title={<>Takımını <span className="gold-text">kaydet</span></>} />
        <section className="section-tight">
          <div className="wrap">
            <div className="card card-pad" style={{ display: 'grid', gap: 14, maxWidth: 620 }}>
              <h3 style={{ margin: 0 }}>Önce e-postanı doğrula</h3>
              <p className="muted" style={{ margin: 0 }}>Takım kaydı için {member.email} adresine gönderdiğimiz 6 haneli kodla hesabını doğrulaman gerekiyor.</p>
              <div><Link href="/dogrula?next=/kayit" className="btn btn-gold">E-postamı doğrula</Link></div>
            </div>
          </div>
        </section>
      </Layout>
    )
  }

  if (!ready || !member) {
    return (
      <Layout pageKey="kayit" title="Takım kaydı" content={content}>
        <PageHead pageKey="kayit" content={content} kicker="Başvuru" title={<>Takımını <span className="gold-text">kaydet</span></>} />
        <section className="section-tight">
          <div className="wrap">
            {ready ? (
              <div className="card card-pad" style={{ display: 'grid', gap: 14, maxWidth: 620 }}>
                <h3 style={{ margin: 0 }}>Önce giriş yap</h3>
                <p className="muted" style={{ margin: 0 }}>Takım kaydı 4STAR hesabıyla yapılır. Böylece başvurunun durumunu hesabından takip edebilirsin.</p>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <Link href="/giris?next=/kayit" className="btn btn-gold">Giriş yap</Link>
                  <Link href="/kaydol?next=/kayit" className="btn btn-ghost">Hesap aç</Link>
                </div>
              </div>
            ) : <p className="dim">Yükleniyor</p>}
          </div>
        </section>
      </Layout>
    )
  }

  if (done) {
    return (
      <Layout pageKey="kayit" title="Başvurun alındı" content={content}>
        <section className="section">
          <div className="wrap">
            <div className="card success">
              <span className="ico"><Check size={40} /></span>
              <h2>Başvurun alındı</h2>
              <p className="lead" style={{ margin: 0 }}><b>{done.name}</b> için başvurun ekibimize ulaştı. İnceleme sonrası kaptanın telefon ya da e-postasından dönüş yapacağız. Onaylanınca takım sayfan yayına çıkar.</p>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center', marginTop: 10 }}>
                <Link href="/hesabim" className="btn btn-gold">Başvurularım</Link>
              </div>
            </div>
          </div>
        </section>
      </Layout>
    )
  }

  return (
    <Layout pageKey="kayit" title="Takım kaydı" description="Takımını ve oyuncularını 4STAR'a kaydet; onaylanınca takım sayfan yayına çıkar." content={content}>
      <PageHead pageKey="kayit" content={content} kicker="Başvuru" title={<>Takımını <span className="gold-text">kaydet</span></>} lead={`Takım bilgilerini, kaptanın iletişim bilgilerini ve ${min}-${max} oyuncuyu gir. Başvurun incelenip onaylanınca takım sayfan açılır.`} />
      <section className="section-tight">
        <div className="wrap">
          <form className="form" onSubmit={submit} noValidate>
            <div className="hp" aria-hidden="true"><label>Web sitesi<input tabIndex={-1} autoComplete="off" value={f.website2} onChange={set('website2')} /></label></div>

            <div className="card card-pad form-section">
              <div className="form-section-title"><span className="n">1</span> Takım</div>
              <div className="form-grid">
                <Field label="Takım adı" required error={errors.name}><input className={`input${errors.name ? ' bad' : ''}`} value={f.name} onChange={set('name')} maxLength={40} placeholder="Örn. Kuzey Kurtları" /></Field>
                <Field label="Kısaltma" required error={errors.tag} hint="2-6 harf, yayında ve tablolarda görünür"><input className={`input${errors.tag ? ' bad' : ''}`} value={f.tag} onChange={(e) => setF((s) => ({ ...s, tag: e.target.value.toLocaleUpperCase('tr').slice(0, 6) }))} placeholder="KZK" /></Field>
                <Field label="Şehir"><input className="input" value={f.city} onChange={set('city')} maxLength={40} placeholder="İstanbul" /></Field>
              </div>
              <Field label="Takım logosu" required error={errors.logoUrl} hint="Kare, şeffaf zeminli PNG en iyisidir. En fazla 3 MB."><ImageInput value={f.logoUrl} onChange={set('logoUrl')} label="Logo yükle" /></Field>
              <Field label="Kısa tanıtım" hint="Takımınızı birkaç cümleyle anlatın (isteğe bağlı)"><textarea className="textarea" value={f.description} onChange={set('description')} maxLength={600} /></Field>
              <div className="form-grid">
                {SOCIAL_KEYS.map((k) => <Field key={k} label={SOCIAL_LABELS[k]}><input className="input" value={f.socials[k] || ''} onChange={setSocial(k)} placeholder={k === 'discord' ? 'Sunucu daveti ya da kullanıcı adı' : `${k}.com/...`} /></Field>)}
              </div>
            </div>

            <div className="card card-pad form-section">
              <div className="form-section-title"><span className="n">2</span> Kaptan</div>
              <p className="dim" style={{ margin: 0, fontSize: '0.88rem', display: 'flex', gap: 8, alignItems: 'center' }}><ShieldCheck size={16} color="var(--gold)" /> Bu bilgiler yalnız size ulaşmak için kullanılır, sitede görünmez.</p>
              <div className="form-grid">
                <Field label="Ad soyad" required error={errors.captainName}><input className={`input${errors.captainName ? ' bad' : ''}`} value={f.captainName} onChange={set('captainName')} maxLength={60} autoComplete="name" /></Field>
                <Field label="Telefon" required error={errors.captainPhone}><input className={`input${errors.captainPhone ? ' bad' : ''}`} value={f.captainPhone} onChange={set('captainPhone')} inputMode="tel" autoComplete="tel" placeholder="05xx xxx xx xx" /></Field>
                <Field label="E-posta" required error={errors.captainEmail}><input className={`input${errors.captainEmail ? ' bad' : ''}`} value={f.captainEmail} onChange={set('captainEmail')} type="email" autoComplete="email" /></Field>
                <Field label="Discord kullanıcı adı"><input className="input" value={f.captainDiscord} onChange={set('captainDiscord')} maxLength={40} /></Field>
              </div>
            </div>

            <div className="card card-pad form-section">
              <div className="form-section-title"><span className="n">3</span> Oyuncular <span className="dim" style={{ fontSize: '0.85rem', textTransform: 'none', letterSpacing: 0, fontFamily: 'var(--font-body)' }}>({filled}/{max})</span></div>
              <p className="dim" style={{ margin: 0, fontSize: '0.88rem' }}>En az {min}, en fazla {max} oyuncu. PUBG ID sitede görünmez; yalnız turnuva kontrolü için alınır.</p>
              {errors.players ? <div className="alert">{errors.players}</div> : null}
              <div style={{ display: 'grid', gap: 10 }}>
                {players.map((p, i) => (
                  <div key={i} className="player-row">
                    <div className="no">{i + 1}</div>
                    <input className="input" placeholder="Oyun içi ad" value={p.nickname} onChange={(e) => setP(i, 'nickname', e.target.value)} maxLength={24} aria-label={`${i + 1}. oyuncunun adı`} />
                    <Field error={errors[`player${i}`]}>
                      <input className={`input${errors[`player${i}`] ? ' bad' : ''}`} placeholder="PUBG ID" inputMode="numeric" value={p.pubgId} onChange={(e) => setP(i, 'pubgId', e.target.value.replace(/\D/g, '').slice(0, 14))} aria-label={`${i + 1}. oyuncunun PUBG ID'si`} />
                    </Field>
                    <select className="select" value={p.role} onChange={(e) => setP(i, 'role', e.target.value)} aria-label={`${i + 1}. oyuncunun rolü`}>
                      <option value="">Rol (isteğe bağlı)</option>
                      {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      <ImageInput small value={p.photoUrl} onChange={(v) => setP(i, 'photoUrl', v)} label="Foto" />
                      <label className="check" style={{ fontSize: '0.84rem' }}><input type="checkbox" checked={p.isSubstitute} onChange={(e) => setP(i, 'isSubstitute', e.target.checked)} /> Yedek</label>
                      {players.length > min ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPlayers((ps) => ps.filter((_, j) => j !== i))} aria-label={`${i + 1}. oyuncuyu kaldır`}><Trash2 size={14} /></button> : null}
                    </div>
                  </div>
                ))}
              </div>
              {players.length < max ? <button type="button" className="btn btn-ghost btn-sm" style={{ justifySelf: 'start' }} onClick={() => setPlayers((ps) => [...ps, newPlayer(ps.length)])}><Plus size={15} /> Oyuncu ekle</button> : null}
            </div>

            <div className="card card-pad form-section">
              <div className="form-section-title"><span className="n">4</span> Onay</div>
              <label className="check"><input type="checkbox" checked={f.consent} onChange={set('consent')} /> <span><Link href="/kvkk" target="_blank">KVKK aydınlatma metnini</Link> okudum. Başvurum için verdiğim kişisel verilerin işlenmesini anladım.</span></label>
              {errors.consent ? <span className="err" style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.consent}</span> : null}
              <label className="check"><input type="checkbox" checked={f.adult} onChange={set('adult')} /> <span>18 yaşından büyüğüm. Takımdaki oyuncuların bilgilerini onların izniyle paylaşıyorum.</span></label>
              {errors.adult ? <span className="err" style={{ color: 'var(--err)', fontSize: '0.82rem' }}>{errors.adult}</span> : null}
              {msg ? <div className="alert" role="alert">{msg}</div> : null}
              <button className="btn btn-gold" type="submit" disabled={busy} style={{ justifySelf: 'start' }}>{busy ? 'Gönderiliyor' : 'Başvuruyu gönder'}</button>
            </div>
          </form>
        </div>
      </section>
    </Layout>
  )
}

function scrollToError() {
  setTimeout(() => { document.querySelector('.bad, .alert')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, 50)
}

export async function getServerSideProps({ res }) {
  const [o, c] = await Promise.all([serverGet('/form-options'), contentFor(res)])
  return { props: { options: o.ok ? o.data : null, content: c.data?.content || null } }
}
