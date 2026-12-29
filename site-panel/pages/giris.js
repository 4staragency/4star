import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import api, { login, logout, MANAGER_ROLES } from '../lib/api'

const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)/.test(n) && !n.startsWith('/giris') ? n : '/')
const msgOf = (err) => {
  const s = err.response?.status
  return err.response?.data?.message || (s === 429 ? 'Çok fazla deneme. Biraz sonra tekrar deneyin.' : 'Sunucuya ulaşılamadı.')
}

// 2026-12-29 — Giriş iki adımlı: şifre, ardından (tanınmayan cihazda) e-postaya gelen 6 haneli kod.
export default function Giris() {
  const router = useRouter()
  const [step, setStep] = useState('password') // password | code | totp | forgot | forgotSent
  const [useRecovery, setUseRecovery] = useState(false)
  const [form, setForm] = useState({ login: '', password: '' })
  const [ch, setCh] = useState(null)
  const [code, setCode] = useState('')
  const [remember, setRemember] = useState(true)
  const [wait, setWait] = useState(0)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const codeRef = useRef(null)

  useEffect(() => {
    if (wait <= 0) return undefined
    const id = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(id)
  }, [wait])
  useEffect(() => { if (step === 'code' || step === 'totp') codeRef.current?.focus() }, [step, useRecovery])
  // Oturum süresi dolduysa nedenini göster
  useEffect(() => {
    try { const m = sessionStorage.getItem('wos_oturum_mesaji'); if (m) { setInfo(m); sessionStorage.removeItem('wos_oturum_mesaji') } } catch { /* yok */ }
  }, [])

  const finish = async (u) => {
    if (!MANAGER_ROLES.includes(u?.role)) {
      await logout()
      setError('Site paneline yalnız şirket sahibi ve yönetici hesapları girebilir.')
      setBusy(false)
      return
    }
    router.replace(safeNext(router.query.next))
  }

  const submit = async (e) => {
    e.preventDefault()
    setError(''); setInfo(''); setBusy(true)
    try {
      const r = (await api.post('/auth/login', { login: form.login.trim(), password: form.password })).data
      if (r.needTotp) {
        setCh({ challenge: r.challenge }); setCode(''); setUseRecovery(false); setStep('totp'); setBusy(false)
        return
      }
      if (r.needCode) {
        setCh({ challenge: r.challenge, email: r.email }); setCode(''); setWait(60); setStep('code'); setBusy(false)
        return
      }
      await finish(r.user)
    } catch (err) { setError(msgOf(err)); setBusy(false) }
  }

  const restart = (message) => { setStep('password'); setCh(null); setCode(''); setForm((f) => ({ ...f, password: '' })); setError(message || '') }

  const submitCode = async (e) => {
    e.preventDefault()
    setError(''); setInfo(''); setBusy(true)
    try {
      const r = (await api.post('/auth/login/code', { challenge: ch.challenge, code, remember })).data
      await finish(r.user)
    } catch (err) {
      if (err.response?.data?.restart) { restart(msgOf(err)); setBusy(false); return }
      setError(msgOf(err)); setCode(''); setBusy(false)
    }
  }

  const submitTotp = async (e) => {
    e.preventDefault()
    setError(''); setInfo(''); setBusy(true)
    try {
      const r = (await api.post('/auth/login/totp', { challenge: ch.challenge, code })).data
      if (r.recoveryLeft !== undefined) { try { sessionStorage.setItem('wos_kurtarma_kaldi', String(r.recoveryLeft)) } catch { /* yok */ } }
      await finish(r.user)
    } catch (err) {
      if (err.response?.data?.restart) { restart(msgOf(err)); setBusy(false); return }
      setError(msgOf(err)); setCode(''); setBusy(false)
    }
  }

  const resend = async () => {
    setError(''); setInfo('')
    try { await api.post('/auth/login/resend', { challenge: ch.challenge }); setInfo('Yeni kod gönderildi.'); setWait(60) } catch (err) {
      if (err.response?.data?.restart) { restart(msgOf(err)); return }
      if (err.response?.data?.retryAfter) setWait(err.response.data.retryAfter)
      setError(msgOf(err))
    }
  }

  const submitForgot = async (e) => {
    e.preventDefault()
    setError(''); setBusy(true)
    try { await api.post('/auth/forgot', { login: form.login.trim() }); setStep('forgotSent') } catch (err) { setError(msgOf(err)) }
    setBusy(false)
  }

  const btn = { width: '100%', minHeight: 44, fontSize: 15, textTransform: 'uppercase', letterSpacing: '0.08em' }
  const link = { background: 'none', border: 0, color: 'var(--brand, #D4A22E)', cursor: 'pointer', fontSize: 13, padding: 4 }

  return (
    <div className="wos-login">
      <Head><title>Giriş — 4STAR Site Paneli</title></Head>
      <div className="wos-login-inner">
        <img className="wos-login-logo" src="/brand/logo-512.png" alt="4STAR" />

        {step === 'password' && (
          <form onSubmit={submit} className="card">
            <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 4, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Site paneli</h1>
            <p className="wos-muted" style={{ marginBottom: 24, textAlign: 'center' }}>Başvurular, takımlar, sponsorlar ve site içerikleri.</p>

            <label className="wos-label" htmlFor="login">Kullanıcı adı ya da e-posta</label>
            <input id="login" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus value={form.login}
              onChange={(e) => setForm({ ...form, login: e.target.value })} style={{ marginBottom: 14 }} />

            <label className="wos-label" htmlFor="password">Şifre</label>
            <input id="password" type="password" className="input" autoComplete="current-password" value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })} style={{ marginBottom: 18 }} />

            {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 14 }}>{error}</p>}
            {!error && info && <p role="status" style={{ color: '#F2CD55', fontSize: 13, marginBottom: 14 }}>{info}</p>}

            <button className="btn-primary" type="submit" disabled={busy || !form.login || !form.password} style={btn}>
              {busy ? 'Giriş yapılıyor…' : 'Giriş yap'}
            </button>
            <div style={{ textAlign: 'center', marginTop: 14 }}>
              <button type="button" style={link} onClick={() => { setError(''); setStep('forgot') }}>Şifremi unuttum</button>
            </div>
          </form>
        )}

        {step === 'code' && ch && (
          <form onSubmit={submitCode} className="card">
            <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 4, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Giriş kodu</h1>
            <p className="wos-muted" style={{ marginBottom: 20, textAlign: 'center' }}>{ch.email} adresine 6 haneli kod gönderdik. Kod 10 dakika geçerlidir.</p>

            <label className="wos-label" htmlFor="code">Kod</label>
            <input id="code" ref={codeRef} className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              style={{ marginBottom: 14, fontSize: 24, letterSpacing: '0.5em', textAlign: 'center', fontFamily: 'ui-monospace, monospace' }} />

            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 16, cursor: 'pointer' }}>
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Bu cihazı 90 gün hatırla
            </label>

            {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 14 }}>{error}</p>}
            {info && <p role="status" style={{ color: '#4ADE80', fontSize: 13, marginBottom: 14 }}>{info}</p>}

            <button className="btn-primary" type="submit" disabled={busy || code.length !== 6} style={btn}>
              {busy ? 'Doğrulanıyor…' : 'Doğrula ve gir'}
            </button>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, gap: 8 }}>
              <button type="button" style={link} onClick={() => restart()}>Geri dön</button>
              <button type="button" style={{ ...link, opacity: wait > 0 ? 0.5 : 1 }} disabled={wait > 0} onClick={resend}>{wait > 0 ? `Yeni kod (${wait} sn)` : 'Yeni kod gönder'}</button>
            </div>
          </form>
        )}

        {step === 'totp' && ch && (
          <form onSubmit={submitTotp} className="card">
            <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 4, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Doğrulama</h1>
            <p className="wos-muted" style={{ marginBottom: 20, textAlign: 'center' }}>{useRecovery ? 'Kurtarma kodlarınızdan birini yazın. Her kod bir kez kullanılabilir.' : 'Telefonunuzdaki doğrulama uygulamasında görünen 6 haneli kodu yazın.'}</p>
            <label className="wos-label" htmlFor="code">{useRecovery ? 'Kurtarma kodu' : 'Uygulama kodu'}</label>
            <input id="code" ref={codeRef} className="input" inputMode={useRecovery ? 'text' : 'numeric'} autoComplete="one-time-code" autoCapitalize="characters" maxLength={useRecovery ? 11 : 6} value={code}
              onChange={(e) => setCode(useRecovery ? e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 11) : e.target.value.replace(/\D/g, '').slice(0, 6))}
              style={{ marginBottom: 16, fontSize: 22, letterSpacing: useRecovery ? '0.2em' : '0.5em', textAlign: 'center', fontFamily: 'ui-monospace, monospace' }} />
            {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 14 }}>{error}</p>}
            <button className="btn-primary" type="submit" disabled={busy || (useRecovery ? code.replace(/-/g, '').length !== 10 : code.length !== 6)} style={btn}>
              {busy ? 'Doğrulanıyor…' : 'Doğrula ve gir'}
            </button>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, gap: 8 }}>
              <button type="button" style={link} onClick={() => restart()}>Geri dön</button>
              <button type="button" style={link} onClick={() => { setUseRecovery(!useRecovery); setCode(''); setError('') }}>{useRecovery ? 'Uygulama kodu kullan' : 'Kurtarma kodu kullan'}</button>
            </div>
          </form>
        )}

        {step === 'forgot' && (
          <form onSubmit={submitForgot} className="card">
            <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 4, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Şifremi unuttum</h1>
            <p className="wos-muted" style={{ marginBottom: 20, textAlign: 'center' }}>Kullanıcı adınızı ya da e-postanızı yazın. Kayıtlı e-postanıza sıfırlama bağlantısı göndereceğiz.</p>
            <label className="wos-label" htmlFor="flogin">Kullanıcı adı ya da e-posta</label>
            <input id="flogin" className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus value={form.login}
              onChange={(e) => setForm({ ...form, login: e.target.value })} style={{ marginBottom: 18 }} />
            {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 14 }}>{error}</p>}
            <button className="btn-primary" type="submit" disabled={busy || !form.login.trim()} style={btn}>{busy ? 'Gönderiliyor…' : 'Bağlantı gönder'}</button>
            <div style={{ textAlign: 'center', marginTop: 14 }}><button type="button" style={link} onClick={() => restart()}>Girişe dön</button></div>
          </form>
        )}

        {step === 'forgotSent' && (
          <div className="card" style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: 22, color: '#F4F4F6', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.05em' }}>E-postanızı kontrol edin</h1>
            <p className="wos-muted" style={{ marginBottom: 20 }}>Hesap bir yöneticiye aitse kayıtlı e-posta adresine 30 dakika geçerli bir sıfırlama bağlantısı gönderdik.</p>
            <button className="btn-secondary" type="button" style={btn} onClick={() => restart()}>Girişe dön</button>
          </div>
        )}
      </div>
    </div>
  )
}
