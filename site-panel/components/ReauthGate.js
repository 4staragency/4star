// 2026-12-29 — Hassas işlemlerden önce şifre (ve doğrulama uygulaması açıksa kod) yeniden sorulur.
// lib/api.js sunucudan "needReauth" yanıtı gelince bu pencereyi açar; onaylanınca istek kendiliğinden yinelenir.
import { useEffect, useRef, useState } from 'react'
import api, { setReauthHandler } from '../lib/api'
import { Modal } from './ui'

export default function ReauthGate() {
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [needCode, setNeedCode] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const resolver = useRef(null)

  useEffect(() => {
    setReauthHandler(() => new Promise((resolve) => {
      resolver.current = resolve
      setPw(''); setCode(''); setError(''); setOpen(true)
    }))
    return () => setReauthHandler(null)
  }, [])

  const close = (ok) => { setOpen(false); const r = resolver.current; resolver.current = null; r?.(ok) }
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await api.post('/auth/reauth', { password: pw, code: code || undefined }, { _reauthed: true })
      setBusy(false); close(true)
    } catch (err) {
      const d = err.response?.data || {}
      if (d.needTotp) setNeedCode(true)
      setError(d.message || 'Doğrulanamadı'); setBusy(false)
    }
  }
  if (!open) return null
  return (
    <Modal title="Kimliğinizi doğrulayın" onClose={() => close(false)} width={420}>
      <form onSubmit={submit}>
        <p className="wos-muted" style={{ fontSize: 13, marginBottom: 14 }}>Bu işlem güvenlik için şifrenizi yeniden ister. Onayladıktan sonra 10 dakika boyunca tekrar sorulmaz.</p>
        <label className="wos-label" htmlFor="reauth-pw">Şifre</label>
        <input id="reauth-pw" type="password" className="input" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} style={{ marginBottom: 12 }} />
        {needCode ? (
          <>
            <label className="wos-label" htmlFor="reauth-code">Doğrulama uygulamasındaki kod</label>
            <input id="reauth-code" className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={11} value={code} onChange={(e) => setCode(e.target.value.trim())} style={{ marginBottom: 12, letterSpacing: '0.3em', textAlign: 'center' }} />
          </>
        ) : null}
        {error ? <p role="alert" style={{ color: '#F87171', fontSize: 13, marginBottom: 12 }}>{error}</p> : null}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={() => close(false)}>Vazgeç</button>
          <button type="submit" className="btn-primary" disabled={busy || !pw}>{busy ? 'Doğrulanıyor…' : 'Onayla'}</button>
        </div>
      </form>
    </Modal>
  )
}
