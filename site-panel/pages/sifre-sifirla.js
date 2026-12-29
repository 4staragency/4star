import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import Head from 'next/head'
import Link from 'next/link'
import api from '../lib/api'

// 2026-12-29 — Yönetim paneli şifre sıfırlama (e-postadaki 30 dakikalık bağlantı).
export default function SifreSifirla() {
  const router = useRouter()
  const token = typeof router.query.t === 'string' ? router.query.t : ''
  const [state, setState] = useState('check') // check | form | invalid | done
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [code, setCode] = useState('')
  const [needTotp, setNeedTotp] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!router.isReady) return
    if (!token) { setState('invalid'); return }
    api.get('/auth/reset/check', { params: { t: token } }).then((r) => { setNeedTotp(!!r.data.needTotp); setState(r.data.valid ? 'form' : 'invalid') }).catch(() => setState('invalid'))
  }, [router.isReady, token])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (pw.length < 12) { setError('Şifre en az 12 karakter olmalı'); return }
    if (pw !== pw2) { setError('Şifreler aynı değil'); return }
    setBusy(true)
    try { await api.post('/auth/reset', { token, password: pw, code: code || undefined }); setState('done') } catch (err) { if (err.response?.data?.needTotp) setNeedTotp(true); setError(err.response?.data?.message || 'İşlem yapılamadı') }
    setBusy(false)
  }

  const btn = { width: '100%', minHeight: 44, fontSize: 15, textTransform: 'uppercase', letterSpacing: '0.08em' }
  const h1 = { fontSize: 22, color: '#F4F4F6', marginBottom: 8, textAlign: 'center', textTransform: 'uppercase', letterSpacing: '0.05em' }
  return (
    <div className="wos-login">
      <Head><title>Şifre sıfırla — 4STAR Site Paneli</title><meta name="robots" content="noindex" /></Head>
      <div className="wos-login-inner">
        <img className="wos-login-logo" src="/brand/logo-512.png" alt="4STAR" />
        {state === 'check' && <div className="card"><p className="wos-muted" style={{ textAlign: 'center' }}>Bağlantı kontrol ediliyor…</p></div>}
        {state === 'invalid' && (
          <div className="card" style={{ textAlign: 'center' }}>
            <h1 style={h1}>Bağlantı geçersiz</h1>
            <p className="wos-muted" style={{ marginBottom: 20 }}>Bağlantının süresi dolmuş ya da daha önce kullanılmış. Giriş ekranından yeniden şifre sıfırlama isteyin.</p>
            <Link className="btn-primary" href="/giris" style={{ ...btn, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>Girişe dön</Link>
          </div>
        )}
        {state === 'form' && (
          <form className="card" onSubmit={submit}>
            <h1 style={h1}>Yeni şifre</h1>
            <p className="wos-muted" style={{ marginBottom: 20, textAlign: 'center' }}>En az 12 karakter; küçük harf, büyük harf, rakam ve işaretten en az üçü. Şifre değişince bütün cihazlardaki panel oturumları kapanır.</p>
            <label className="wos-label" htmlFor="pw">Yeni şifre</label>
            <input id="pw" type="password" className="input" autoComplete="new-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} style={{ marginBottom: 14 }} />
            <label className="wos-label" htmlFor="pw2">Yeni şifre (tekrar)</label>
            <input id="pw2" type="password" className="input" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} style={{ marginBottom: 18 }} />
            {needTotp ? (
              <>
                <label className="wos-label" htmlFor="totp">Doğrulama uygulaması ya da kurtarma kodu</label>
                <input id="totp" className="input" autoComplete="one-time-code" maxLength={11} value={code} onChange={(e) => setCode(e.target.value.trim())} style={{ marginBottom: 18, textAlign: 'center', letterSpacing: '0.3em' }} />
              </>
            ) : null}
            {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 14 }}>{error}</p>}
            <button className="btn-primary" type="submit" disabled={busy || !pw || !pw2} style={btn}>{busy ? 'Kaydediliyor…' : 'Şifreyi kaydet'}</button>
          </form>
        )}
        {state === 'done' && (
          <div className="card" style={{ textAlign: 'center' }}>
            <h1 style={h1}>Şifreniz yenilendi</h1>
            <p className="wos-muted" style={{ marginBottom: 20 }}>Yeni şifrenizle giriş yapabilirsiniz.</p>
            <Link className="btn-primary" href="/giris" style={{ ...btn, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>Giriş yap</Link>
          </div>
        )}
      </div>
    </div>
  )
}
