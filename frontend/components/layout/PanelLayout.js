import { useState } from 'react'
import Link from 'next/link'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { LayoutDashboard, Trophy, Shield, Users, ScrollText, UserCog, LogOut, Menu, X } from 'lucide-react'
import { BRAND } from '../../lib/brand'
import { logout, ROLE_LABELS, MANAGER_ROLES } from '../../lib/api'

const NAV = [
  { href: '/panel', label: 'Genel bakış', icon: LayoutDashboard, exact: true },
  { href: '/panel/turnuvalar', label: 'Turnuvalar ve yayın', icon: Trophy },
  { href: '/panel/takimlar', label: 'Takımlar', icon: Shield },
  { href: '/panel/kullanicilar', label: 'Ekip hesapları', icon: Users, roles: MANAGER_ROLES },
  { href: '/panel/kayitlar', label: 'İşlem kayıtları', icon: ScrollText, roles: MANAGER_ROLES },
  { href: '/panel/hesap', label: 'Hesabım', icon: UserCog },
]

export function BrandMark({ size = 18, logoSize }) {
  const box = logoSize || size + 18
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      {BRAND.logo
        ? <img src={BRAND.logo} alt="" style={{ width: box, height: box, display: 'block', flexShrink: 0 }} />
        : <span style={{ width: box, height: box, borderRadius: 8, background: 'var(--brand)', display: 'inline-block', flexShrink: 0 }} />}
      <span style={{ fontFamily: 'var(--wos-font-title)', fontWeight: 700, fontSize: size, letterSpacing: '0.04em', color: '#F4F4F6', lineHeight: 1.05 }}>{BRAND.name}</span>
    </span>
  )
}

// Panel çerçevesi: solda menü, üstte sayfa başlığı. wide=true yayın masası gibi geniş ekranlar için.
export default function PanelLayout({ user, title, actions, wide = false, children }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const items = NAV.filter((n) => !n.roles || n.roles.includes(user?.role))
  const isActive = (n) => (n.exact ? router.pathname === n.href : router.pathname.startsWith(n.href))

  const doLogout = async () => { await logout(); router.replace('/giris') }

  return (
    <div style={{ display: 'flex', minHeight: '100vh' }}>
      <Head><title>{title ? `${title} — ${BRAND.name}` : BRAND.name}</title></Head>

      <aside className={`wos-side${open ? ' open' : ''}`}>
        <div className="wos-brand">
          <Link href="/panel" style={{ textDecoration: 'none' }}><BrandMark size={17} logoSize={46} /></Link>
          <button className="wos-top" onClick={() => setOpen(false)} aria-label="Menüyü kapat" style={{ background: 'none', border: 0, color: '#A4ABBA', cursor: 'pointer' }}><X size={20} /></button>
        </div>
        <p className="wos-kicker">Yayın yönetimi</p>
        <nav className="wos-nav" style={{ padding: '0 10px 0 0', display: 'grid', gap: 2 }}>
          {items.map((n) => {
            const Icon = n.icon
            return (
              <Link key={n.href} href={n.href} className={isActive(n) ? 'on' : ''} onClick={() => setOpen(false)}>
                <Icon size={17} /> {n.label}
              </Link>
            )
          })}
        </nav>
        <div style={{ marginTop: 'auto', padding: 14, borderTop: '1px solid #1C1C22' }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: '#E8EAF0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.username}</p>
          <p style={{ fontSize: 11.5, color: '#7C8394', marginBottom: 10 }}>{ROLE_LABELS[user?.role] || user?.role}</p>
          <button className="btn-secondary" onClick={doLogout} style={{ width: '100%', gap: 8, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            <LogOut size={15} /> Çıkış yap
          </button>
        </div>
      </aside>

      <main style={{ flex: 1, minWidth: 0 }}>
        <div className="wos-top" style={{ alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid color-mix(in srgb, var(--brand) 30%, #1C1C22)', background: '#0A0A0C', position: 'sticky', top: 0, zIndex: 40 }}>
          <button onClick={() => setOpen(true)} aria-label="Menüyü aç" style={{ background: 'none', border: 0, color: '#E8EAF0', cursor: 'pointer' }}><Menu size={22} /></button>
          <BrandMark size={15} />
        </div>
        <div style={{ maxWidth: wide ? 1600 : 1180, margin: '0 auto', padding: '24px 22px 60px' }}>
          {(title || actions) && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
              {title && (
                <h1 style={{ fontSize: 24, fontWeight: 700, color: '#F4F4F6', textTransform: 'uppercase', letterSpacing: '0.03em', display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span aria-hidden style={{ width: 5, height: 24, background: 'var(--brand)', transform: 'skewX(-18deg)', boxShadow: '0 0 14px var(--brand)' }} />
                  {title}
                </h1>
              )}
              {actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{actions}</div>}
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  )
}
