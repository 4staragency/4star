// 2026-12-29 — Panel Güvenlik bölümü: özet, doğrulama uygulaması, kurtarma kodları, açık oturumlar,
// şifre değiştirme ve son giriş hareketleri.
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../lib/api'
import { Modal, Empty, errMsg, fmtDate } from './ui'

const COUNTRY = { TR: 'Türkiye', DE: 'Almanya', NL: 'Hollanda', GB: 'Birleşik Krallık', US: 'ABD', FR: 'Fransa', AZ: 'Azerbaycan', CY: 'Kıbrıs' }
const box = { border: '1px solid rgba(255,255,255,.08)', borderRadius: 12, padding: '12px 14px' }

export function SecurityTab({ user }) {
  const [d, setD] = useState(null)
  const load = useCallback(() => { api.get('/auth/security').then((r) => setD(r.data)).catch((e) => toast.error(errMsg(e))) }, [])
  useEffect(() => { load() }, [load])
  if (!d) return <p className="wos-muted">Yükleniyor…</p>
  const s = d.stats
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="card sp-card">
        <h3 style={{ fontSize: 15, marginBottom: 12 }}>Son 7 gün</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12 }}>
          <Stat label="Doğrulama uygulaması" value={d.totp.enabled ? 'Açık' : 'Kapalı'} tone={d.totp.enabled ? 'good' : 'bad'} />
          <Stat label="Başarılı giriş" value={s.logins} />
          <Stat label="Başarısız deneme" value={s.failed} tone={s.failed ? 'bad' : undefined} />
          <Stat label="Yeni cihaz" value={s.newDevices} />
          <Stat label="Açık oturum" value={d.sessions.length} />
        </div>
        <p className="wos-muted" style={{ fontSize: 12.5, marginTop: 12 }}>
          Oturum en fazla {d.policy.sessionHours} saat açık kalır; {d.policy.idleMinutes} dakika işlem yapılmazsa kapanır. Hassas işlemlerde şifre yeniden sorulur. Şüpheli denemelerde {d.email} adresine uyarı gider.
        </p>
      </div>

      <TotpCard totp={d.totp} onChange={load} />
      <SessionsCard sessions={d.sessions} onChange={load} />
      <PasswordCard user={user} min={d.policy.minPassword} />

      <div className="card sp-card">
        <h3 style={{ fontSize: 15, marginBottom: 12 }}>Son hareketler</h3>
        {!d.events.length ? <Empty>Kayıt yok.</Empty> : (
          <div style={{ display: 'grid', gap: 8 }}>
            {d.events.map((e) => (
              <div key={e.id} className="sp-item" style={{ gap: 4 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className={`badge ${e.action === 'LOGIN_FAILED' ? 'badge-rejected' : e.action === 'LOGIN' ? 'badge-open' : 'badge-ongoing'}`}>{e.label}</span>
                  <span className="wos-muted" style={{ marginLeft: 'auto' }}>{fmtDate(e.createdAt, true)}</span>
                </div>
                <div className="wos-muted" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{e.detail}{e.device ? ` · ${e.device}` : ''}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, tone }) {
  return (
    <div style={box}>
      <div className="wos-muted" style={{ fontSize: 12, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: tone === 'bad' ? '#F87171' : tone === 'good' ? '#4ADE80' : undefined }}>{value}</div>
    </div>
  )
}

// ── Doğrulama uygulaması ─────────────────────────────────────────────────
function TotpCard({ totp, onChange }) {
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [codes, setCodes] = useState(null)
  const [disable, setDisable] = useState(false)
  const [busy, setBusy] = useState(false)
  const start = async () => {
    setBusy(true)
    try { const r = await api.post('/auth/2fa/setup'); setSetup(r.data); setCode('') } catch (e) { toast.error(errMsg(e)) }
    setBusy(false)
  }
  const enable = async (e) => {
    e.preventDefault(); setBusy(true)
    try { const r = await api.post('/auth/2fa/enable', { code }); setSetup(null); setCodes(r.data.recoveryCodes); toast.success('Doğrulama uygulaması açıldı'); onChange() } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }
  const regen = async () => {
    if (!window.confirm('Yeni kurtarma kodları oluşturulsun mu? Eski kodların hiçbiri artık çalışmaz.')) return
    try { const r = await api.post('/auth/2fa/recovery'); setCodes(r.data.recoveryCodes); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  return (
    <div className="card sp-card">
      <h3 style={{ fontSize: 15, marginBottom: 4 }}>Doğrulama uygulaması</h3>
      {totp.enabled ? (
        <>
          <p className="wos-muted" style={{ fontSize: 13, marginBottom: 12 }}>
            Açık{totp.since ? ` (${fmtDate(totp.since)})` : ''}. Her girişte telefonunuzdaki uygulamanın kodu istenir. Kalan kurtarma kodu: <b style={{ color: totp.recoveryLeft <= 3 ? '#F87171' : undefined }}>{totp.recoveryLeft}</b>
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn-secondary" onClick={regen}>Yeni kurtarma kodları</button>
            <button className="btn-danger" onClick={() => setDisable(true)}>Kapat</button>
          </div>
        </>
      ) : (
        <>
          <p className="wos-muted" style={{ fontSize: 13, marginBottom: 12 }}>Google Authenticator, Microsoft Authenticator ya da benzeri bir uygulamayla her girişte telefonunuzdan 6 haneli kod istenir. E-postanız ele geçirilse bile panele girilemez.</p>
          <button className="btn-primary" onClick={start} disabled={busy}>{busy ? 'Hazırlanıyor…' : 'Kurulumu başlat'}</button>
        </>
      )}

      {setup ? (
        <Modal title="Doğrulama uygulamasını kur" onClose={() => setSetup(null)} width={440}>
          <form onSubmit={enable}>
            <ol style={{ fontSize: 13, lineHeight: 1.6, paddingLeft: 18, marginBottom: 14 }}>
              <li>Telefonunuza Google Authenticator ya da Microsoft Authenticator kurun.</li>
              <li>Uygulamada “+” ile QR kodu tarayın.</li>
              <li>Uygulamanın gösterdiği 6 haneli kodu aşağıya yazın.</li>
            </ol>
            <div style={{ display: 'grid', placeItems: 'center', marginBottom: 12 }}>
              <img src={setup.qr} alt="Doğrulama uygulaması QR kodu" width={200} height={200} style={{ borderRadius: 8, background: '#fff' }} />
            </div>
            <p className="wos-muted" style={{ fontSize: 12, textAlign: 'center', marginBottom: 14 }}>QR taranamıyorsa bu anahtarı elle girin:<br /><code style={{ fontSize: 13, letterSpacing: '.05em', overflowWrap: 'anywhere', color: '#F2CD55' }}>{setup.secret}</code></p>
            <label className="wos-label" htmlFor="totp-code">Uygulamadaki kod</label>
            <input id="totp-code" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} style={{ fontSize: 22, letterSpacing: '.4em', textAlign: 'center', marginBottom: 14 }} />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn-secondary" onClick={() => setSetup(null)}>Vazgeç</button>
              <button type="submit" className="btn-primary" disabled={busy || code.length !== 6}>Doğrula ve aç</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {codes ? <RecoveryCodes codes={codes} onClose={() => setCodes(null)} /> : null}
      {disable ? <DisableModal onClose={() => setDisable(false)} onDone={() => { setDisable(false); onChange() }} /> : null}
    </div>
  )
}

function RecoveryCodes({ codes, onClose }) {
  const [saved, setSaved] = useState(false)
  const text = `4STAR yönetim paneli kurtarma kodları\nOluşturma: ${new Date().toLocaleString('tr-TR')}\nHer kod bir kez kullanılabilir. Güvenli bir yerde saklayın.\n\n${codes.join('\n')}\n`
  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    a.download = '4star-panel-kurtarma-kodlari.txt'
    a.click(); URL.revokeObjectURL(a.href); setSaved(true)
  }
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast.success('Kopyalandı'); setSaved(true) } catch { toast.error('Kopyalanamadı') } }
  return (
    <Modal title="Kurtarma kodlarınız" onClose={() => { if (saved || window.confirm('Kodları kaydetmeden kapatırsanız bir daha göremezsiniz. Kapatılsın mı?')) onClose() }} width={440}>
      <p className="wos-muted" style={{ fontSize: 13, marginBottom: 12 }}>Telefonunuz kaybolursa bu kodlardan biriyle giriş yapabilirsiniz. Her kod bir kez çalışır. <b>Bu kodlar bir daha gösterilmez</b>; indirin ya da yazıp güvenli bir yerde saklayın.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, marginBottom: 14 }}>
        {codes.map((c) => <code key={c} style={{ ...box, textAlign: 'center', fontSize: 15, letterSpacing: '.08em', color: '#F2CD55' }}>{c}</code>)}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <button className="btn-secondary" onClick={copy}>Kopyala</button>
        <button className="btn-secondary" onClick={download}>İndir</button>
        <button className="btn-primary" onClick={() => { if (saved || window.confirm('Kodları kaydettiniz mi?')) onClose() }}>Kaydettim</button>
      </div>
    </Modal>
  )
}

function DisableModal({ onClose, onDone }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.post('/auth/2fa/disable', { code }); toast.success('Doğrulama uygulaması kapatıldı'); onDone() } catch (err) { toast.error(errMsg(err)); setBusy(false) }
  }
  return (
    <Modal title="Doğrulama uygulamasını kapat" onClose={onClose} width={420}>
      <form onSubmit={submit}>
        <p className="wos-muted" style={{ fontSize: 13, marginBottom: 12 }}>Kapatırsanız girişte yalnız şifre ve yeni cihazda e-posta kodu istenir. Onaylamak için uygulamadaki kodu ya da bir kurtarma kodunu yazın.</p>
        <input className="input" autoFocus value={code} onChange={(e) => setCode(e.target.value.trim())} maxLength={11} style={{ textAlign: 'center', letterSpacing: '.3em', marginBottom: 14 }} aria-label="Kod" />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>Vazgeç</button>
          <button type="submit" className="btn-danger" disabled={busy || code.length < 6}>Kapat</button>
        </div>
      </form>
    </Modal>
  )
}

// ── Oturumlar ────────────────────────────────────────────────────────────
function SessionsCard({ sessions, onChange }) {
  const revoke = async (s) => {
    if (!window.confirm(s.current ? 'Bu cihazdaki oturumu kapatırsanız çıkış yaparsınız. Devam edilsin mi?' : `${s.label || 'Bu'} oturumu kapatılsın mı?`)) return
    try { const r = await api.delete(`/auth/sessions/${s.id}`); if (r.data.current) { window.location.href = '/giris'; return } toast.success('Oturum kapatıldı'); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  const others = async () => {
    try { const r = await api.post('/auth/sessions/revoke-others'); toast.success(`${r.data.count} oturum kapatıldı`); onChange() } catch (e) { toast.error(errMsg(e)) }
  }
  return (
    <div className="card sp-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <h3 style={{ fontSize: 15, flex: 1 }}>Açık oturumlar</h3>
        {sessions.length > 1 ? <button className="btn-secondary" onClick={others}>Diğerlerini kapat</button> : null}
      </div>
      {!sessions.length ? <Empty>Açık oturum yok.</Empty> : (
        <div style={{ display: 'grid', gap: 8 }}>
          {sessions.map((s) => (
            <div key={s.id} className="sp-item" style={{ gap: 4 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <b style={{ flex: 1, minWidth: 140 }}>{s.label || 'Cihaz'}{s.country ? ` · ${COUNTRY[s.country] || s.country}` : ''}</b>
                {s.current ? <span className="badge badge-open">Bu cihaz</span> : null}
                <button className="btn-danger" onClick={() => revoke(s)}>Kapat</button>
              </div>
              <div className="wos-muted" style={{ fontSize: 12.5 }}>Giriş: {fmtDate(s.createdAt, true)} · Son işlem: {fmtDate(s.lastSeenAt, true)} · Bitiş: {fmtDate(s.expiresAt, true)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Şifre ────────────────────────────────────────────────────────────────
function PasswordCard({ min }) {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', again: '' })
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!f.newPassword) { setHint(''); return undefined }
    const id = setTimeout(() => { api.post('/auth/password-check', { password: f.newPassword }).then((r) => setHint(r.data.ok ? 'ok' : r.data.message)).catch(() => {}) }, 350)
    return () => clearTimeout(id)
  }, [f.newPassword])
  const submit = async (e) => {
    e.preventDefault()
    if (f.newPassword !== f.again) { toast.error('Yeni şifreler aynı değil'); return }
    setBusy(true)
    try { await api.post('/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword }); toast.success('Şifre değişti. Diğer cihazlardaki oturumlar kapatıldı.'); setF({ currentPassword: '', newPassword: '', again: '' }) } catch (err) { toast.error(errMsg(err)) }
    setBusy(false)
  }
  return (
    <form className="card sp-card" onSubmit={submit}>
      <h3 style={{ fontSize: 15, marginBottom: 4 }}>Şifre değiştir</h3>
      <p className="wos-muted" style={{ fontSize: 13, marginBottom: 12 }}>En az {min} karakter; küçük harf, büyük harf, rakam ve işaretten en az üçü. Yaygın şifreler, kullanıcı adınız ve “4star”, “admin” gibi kelimeler kabul edilmez.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
        <input className="input" type="password" autoComplete="current-password" placeholder="Mevcut şifre" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} aria-label="Mevcut şifre" />
        <input className="input" type="password" autoComplete="new-password" placeholder="Yeni şifre" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} aria-label="Yeni şifre" />
        <input className="input" type="password" autoComplete="new-password" placeholder="Yeni şifre (tekrar)" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} aria-label="Yeni şifre tekrar" />
      </div>
      {hint ? <p role="status" style={{ fontSize: 12.5, marginTop: 8, color: hint === 'ok' ? '#4ADE80' : '#F87171' }}>{hint === 'ok' ? 'Şifre kurallara uygun.' : hint}</p> : null}
      <button className="btn-primary" type="submit" style={{ marginTop: 12 }} disabled={busy || !f.currentPassword || hint !== 'ok' || f.newPassword !== f.again}>{busy ? 'Değiştiriliyor…' : 'Şifreyi değiştir'}</button>
    </form>
  )
}
