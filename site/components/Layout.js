import { useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Menu, X, UserRound } from 'lucide-react'
import { SOCIAL_LABELS } from '../lib/labels'
import { useAuth } from '../lib/auth'
import { clientGet } from '../lib/api'
import { SITE_NAME, SITE_URL, abs, ogImage } from '../lib/seo'
import Consent from './Consent'
import Newsletter from './Newsletter'

// Her sayfaya tek bir giriş: ana sayfa logodan; Hakkımızda, Turnuva düzenletin, İletişim ve yasal metinler alt bilgiden.
const NAV = [
  { href: '/', label: 'Ana sayfa', exact: true },
  { href: '/turnuvalar', label: 'Turnuvalar' },
  { href: '/takvim', label: 'Takvim' },
  { href: '/takimlar', label: 'Takımlar' },
  { href: '/oyuncular', label: 'Oyuncular' },
  { href: '/haberler', label: 'Haberler' },
  { href: '/galeri', label: 'Galeri' },
  { href: '/sponsorlar', label: 'Sponsorlar' },
]

export default function Layout({ title, description, content, image, jsonLd, noindex, ogType = 'website', pageKey, children }) {
  const router = useRouter()
  const { member, ready } = useAuth()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [fetched, setFetched] = useState(null)
  const [consentSignal, setConsentSignal] = useState(0)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12)
    on(); window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  // İçerik verilmeyen sayfalar (giriş, hesap, yasal metinler) alt bilgi için içeriği tarayıcıda alır
  useEffect(() => {
    if (content) return
    clientGet('/content').then((r) => setFetched(r.content || {})).catch(() => setFetched({}))
  }, [content])
  const nextQ = ['/', '/giris', '/kaydol', '/hesabim', '/sifremi-unuttum', '/sifre-sifirla', '/bulten'].includes(router.pathname) ? '' : `?next=${encodeURIComponent(router.asPath)}`
  const c = content || fetched || {}
  // 2026-12-29 — içerik verilmeyen sayfalarda bakım modu bilinmeden gövde gösterilmez (bakımda form bir an görünmesin)
  const contentPending = !content && !fetched
  const isOn = (n) => (n.exact ? router.pathname === n.href : router.pathname.startsWith(n.href))
  useEffect(() => { setOpen(false) }, [router.asPath])
  useEffect(() => { document.body.style.overflow = open ? 'hidden' : ''; return () => { document.body.style.overflow = '' } }, [open])
  useReveal(router.asPath)

  const fullTitle = title ? `${title} | ${SITE_NAME}` : `${SITE_NAME} | PUBG Mobile e-spor organizasyonu`
  const seo = (pageKey && c.pageTexts?.[pageKey]?.seo) || ''
  const desc = seo || description || '4STAR PUBG Mobile e-spor organizasyonu: resmi takımlar, turnuva sonuçları, maç takvimi, haberler ve sponsorluk.'
  const path = router.asPath.split('#')[0].split('?')[0]
  const img = abs(image || ogImage({ title: title || 'Sahne senin. Yıldız sen ol.', sub: title ? null : 'PUBG Mobile e-spor organizasyonu' }))
  const socials = Object.entries(c.socials || {}).filter(([, v]) => v)
  const company = [c.companyName, c.companyTaxOffice && c.companyTaxNo ? `${c.companyTaxOffice} V.D. ${c.companyTaxNo}` : null, c.mersisNo ? `MERSİS ${c.mersisNo}` : null].filter(Boolean)

  return (
    <>
      <Head>
        <title>{fullTitle}</title>
        <meta name="description" content={desc} />
        {noindex ? <meta name="robots" content="noindex, nofollow" /> : null}
        {SITE_URL ? <link rel="canonical" href={`${SITE_URL}${path === '/' ? '' : path}`} /> : null}
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:locale" content="tr_TR" />
        <meta property="og:type" content={ogType} />
        <meta property="og:title" content={fullTitle} />
        <meta property="og:description" content={desc} />
        {SITE_URL ? <meta property="og:url" content={`${SITE_URL}${path}`} /> : null}
        <meta property="og:image" content={img} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={fullTitle} />
        <meta name="twitter:description" content={desc} />
        <meta name="twitter:image" content={img} />
        <meta name="theme-color" content="#07080B" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} /> : null}
      </Head>
      <div className="page-bg" />
      {c.announcement ? <div className="announce">{c.announcementUrl ? (/^https?:/.test(c.announcementUrl) ? <a href={c.announcementUrl} target="_blank" rel="noopener noreferrer">{c.announcement}</a> : <Link href={c.announcementUrl}>{c.announcement}</Link>) : c.announcement}</div> : null}
      <header className={`header${scrolled ? ' scrolled' : ''}`}>
        <div className="wrap header-in">
          <Link href="/" className="brand" aria-label="4STAR ana sayfa">
            <img src="/brand/logo-192.png" alt="4STAR logosu" width={46} height={46} />
            <b className="gold-text">4STAR</b>
          </Link>
          <nav className="nav" aria-label="Ana menü">
            {NAV.map((n) => <Link key={n.href} href={n.href} className={isOn(n) ? 'on' : ''}>{n.label}</Link>)}
          </nav>
          <div className="head-auth" style={{ visibility: ready ? 'visible' : 'hidden' }}>
            {member ? (
              <Link href="/hesabim" className="btn btn-ghost btn-sm"><UserRound size={15} /> {member.displayName}</Link>
            ) : (
              <>
                <Link href={`/giris${nextQ}`} className="btn btn-ghost btn-sm">Giriş yap</Link>
                <Link href={`/kaydol${nextQ}`} className="btn btn-gold btn-sm">Kaydol</Link>
              </>
            )}
          </div>
          <button className="menu-btn" onClick={() => setOpen((v) => !v)} aria-label={open ? 'Menüyü kapat' : 'Menüyü aç'} aria-expanded={open}>
            {open ? <X size={26} /> : <Menu size={26} />}
          </button>
        </div>
      </header>
      <nav className={`mobile-nav${open ? ' open' : ''}`} aria-label="Mobil menü">
        {NAV.map((n) => <Link key={n.href} href={n.href} className={isOn(n) ? 'on' : ''}>{n.label}</Link>)}
        <div className="mobile-auth">
          {member ? (
            <Link href="/hesabim" className="btn btn-gold" style={{ gridColumn: '1 / -1' }}><UserRound size={16} /> Hesabım</Link>
          ) : (
            <>
              <Link href={`/giris${nextQ}`} className="btn btn-ghost">Giriş yap</Link>
              <Link href={`/kaydol${nextQ}`} className="btn btn-gold">Kaydol</Link>
            </>
          )}
        </div>
      </nav>

      <main key={path} className="page-enter">{c.maintenanceMode ? <Maintenance text={c.maintenanceText} /> : contentPending ? <section className="section" aria-busy="true" style={{ minHeight: '60vh' }} /> : children}</main>

      <footer className="footer">
        <div className="wrap">
          <div className="footer-grid">
            <div className="footer-brandcol">
              <span className="brand brand-lg" aria-hidden="true">
                <img src="/brand/logo-192.png" alt="" width={58} height={58} />
                <b className="gold-text">4STAR</b>
              </span>
              <p className="footer-tag">{c.footerTagline || 'PUBG Mobile turnuvaları, profesyonel canlı yayın ve sponsorlu ödüller.'}</p>
              {c.discordInvite ? (
                <a className="btn btn-discord btn-sm" href={c.discordInvite} target="_blank" rel="noopener noreferrer"><DiscordIcon /> Discord sunucumuza katıl</a>
              ) : null}
              {socials.length ? <div className="socials">{socials.map(([k, v]) => <SocialLink key={k} k={k} v={v} />)}</div> : null}
            </div>
            <nav className="footer-col" aria-label="Kurumsal">
              <b>4STAR</b>
              <Link href="/hakkimizda">Hakkımızda</Link>
              <Link href="/turnuva-duzenle">Turnuva düzenletin</Link>
              <Link href="/iletisim">İletişim</Link>
            </nav>
            <nav className="footer-col" aria-label="Yasal">
              <b>Yasal</b>
              <Link href="/kvkk">KVKK aydınlatma</Link>
              <Link href="/gizlilik">Gizlilik</Link>
              <Link href="/cerez">Çerez politikası</Link>
              {c.gaMeasurementId ? <button type="button" className="linklike" onClick={() => setConsentSignal((n) => n + 1)}>Çerez tercihleri</button> : null}
            </nav>
            {c.newsletterOn ? <div className="footer-news"><Newsletter /></div> : null}
          </div>
          <div className="footer-bottom">
            <span>© {new Date().getFullYear()} {c.companyName || '4STAR'}. Tüm hakları saklıdır.</span>
            {company.length > 1 ? <span>{company.slice(1).join(' · ')}</span> : null}
            {c.contactEmail ? <a href={`mailto:${c.contactEmail}`}>{c.contactEmail}</a> : null}
          </div>
        </div>
      </footer>
      <Consent gaId={c.gaMeasurementId} openSignal={consentSignal} />
    </>
  )
}

// Bakım modu: panelden açılır; sayfa içeriği yerine bilgi kartı gösterilir
function Maintenance({ text }) {
  return (
    <section className="section">
      <div className="wrap narrow">
        <div className="card card-pad center maint">
          <img src="/brand/logo-192.png" alt="" width={84} height={84} />
          <div className="kicker" style={{ justifyContent: 'center' }}>Bakım</div>
          <h1 style={{ fontSize: 'clamp(1.6rem, 4vw, 2.4rem)' }}>Kısa bir moladayız</h1>
          <p className="lead" style={{ whiteSpace: 'pre-line', margin: '0 auto' }}>{text || 'Sitemizi yeniliyoruz. Çok yakında yeniden buradayız.'}</p>
        </div>
      </div>
    </section>
  )
}

export function DiscordIcon({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.4C.6 9 0 13.5.3 18a19.7 19.7 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14 14 0 0 0 11.8 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.6 19.6 0 0 0 6-3c.4-5.2-.7-9.7-3.4-13.6ZM8.7 15.3c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm6.6 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" />
    </svg>
  )
}

// Platform simgeleri (tek renk; üzerine gelince platform rengi)
const SOCIAL_ICONS = {
  instagram: <g fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" /></g>,
  youtube: <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />,
  tiktok: <path d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.3v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.5a5.9 5.9 0 1 0 5.1 5.9V9.1a7.6 7.6 0 0 0 4.4 1.4V7.2a4.3 4.3 0 0 1-3.3-1.4Z" />,
  twitch: <path d="M4.3 2 2.6 6.3v15.2h5.2V24h2.9l2.9-2.5h4.3l5.5-5.5V2H4.3Zm16 13.1-3.4 3.3h-4.3L9.8 21v-2.6H5.4V4.1h14.9v11ZM16.6 7.3v5.6h-2V7.3h2Zm-5.2 0v5.6h-2V7.3h2Z" />,
  kick: <path d="M3 2h6v5h2V5h2V3h2V2h6v6h-2v2h-2v2h-2v2h2v2h2v2h2v6h-6v-1h-2v-2h-2v-2H9v5H3V2Z" />,
  discord: <path d="M20.3 4.4A19.6 19.6 0 0 0 15.4 3l-.6 1.3a18 18 0 0 0-5.6 0L8.6 3a19.5 19.5 0 0 0-4.9 1.4C.6 9 0 13.5.3 18a19.7 19.7 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14 14 0 0 0 11.8 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.6 19.6 0 0 0 6-3c.4-5.2-.7-9.7-3.4-13.6ZM8.7 15.3c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm6.6 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" />,
  x: <path d="M18.2 2.3h3.4l-7.4 8.4 8.7 11.5h-6.8l-5.3-7-6.1 7H1.3l7.9-9L.9 2.3h7l4.8 6.4 5.5-6.4Zm-1.2 17.9h1.9L7 4.2H5l12 16Z" />,
}
export function SocialIcon({ k, size = 18 }) {
  const p = SOCIAL_ICONS[k]
  if (!p) return null
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{p}</svg>
}

export function SocialLink({ k, v }) {
  const isUrl = /^https?:\/\//.test(v)
  const label = SOCIAL_LABELS[k] || k
  return isUrl
    ? <a className={`social social-${k}`} href={v} target="_blank" rel="noopener noreferrer nofollow" aria-label={label} title={label}><SocialIcon k={k} /></a>
    : <span className={`social social-${k} social-text`} title={label}><SocialIcon k={k} size={16} /> {v}</span>
}

// Kaydırınca .reveal öğeleri yumuşakça görünür (tarayıcı desteklemezse hemen görünür)
function useReveal(key) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll('.reveal:not(.in)'))
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return undefined }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target) } })
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
    els.forEach((e) => io.observe(e))
    return () => io.disconnect()
  }, [key])
}
