import { useEffect, useState } from 'react'
import Link from 'next/link'

// Çerez onayı + Google Analytics (2026-12-27). Analiz çerezleri YALNIZ "Kabul et" denirse yüklenir;
// panelde ölçüm kimliği girilmemişse bant hiç görünmez (sitede yalnız zorunlu oturum çerezi vardır).
const KEY = '4star-cerez'
const VERSION = 1

export function readConsent() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v && v.v === VERSION ? v.choice : null } catch { return null }
}

function loadGa(id) {
  if (!id || window.__gaLoaded) return
  window.__gaLoaded = true
  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag() { window.dataLayer.push(arguments) } // eslint-disable-line prefer-rest-params
  window.gtag('js', new Date())
  window.gtag('config', id, { anonymize_ip: true })
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`
  document.head.appendChild(s)
}

// Reddedildiğinde daha önce yazılmış analiz çerezlerini sil
function clearGaCookies() {
  document.cookie.split(';').map((c) => c.split('=')[0].trim()).filter((n) => /^_ga/.test(n) || n === '_gid').forEach((n) => {
    const host = location.hostname
    for (const d of ['', host, `.${host.split('.').slice(-2).join('.')}`]) document.cookie = `${n}=; Max-Age=0; path=/${d ? `; domain=${d}` : ''}`
  })
}

export default function Consent({ gaId, openSignal }) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!gaId) return
    const c = readConsent()
    if (c === 'kabul') loadGa(gaId)
    else if (!c) setShow(true)
  }, [gaId])
  useEffect(() => { if (openSignal && gaId) setShow(true) }, [openSignal, gaId])

  const choose = (choice) => {
    try { localStorage.setItem(KEY, JSON.stringify({ v: VERSION, choice, at: new Date().toISOString() })) } catch { /* özel mod */ }
    setShow(false)
    if (choice === 'kabul') loadGa(gaId)
    else { clearGaCookies(); if (window.__gaLoaded) window.location.reload() }
  }
  if (!show) return null
  return (
    <div className="consent" role="dialog" aria-live="polite" aria-label="Çerez tercihi">
      <p>
        Sitenin çalışması için zorunlu çerez kullanıyoruz. İzin verirseniz ziyaret istatistikleri için Google Analytics çerezleri de kullanılır.{' '}
        <Link href="/cerez">Çerez politikası</Link>
      </p>
      <div className="consent-btns">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => choose('red')}>Yalnız zorunlu</button>
        <button type="button" className="btn btn-gold btn-sm" onClick={() => choose('kabul')}>Kabul et</button>
      </div>
    </div>
  )
}
