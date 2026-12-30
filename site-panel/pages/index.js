import { useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import { useRouter } from 'next/router'
import { LayoutDashboard, Shield, Handshake, Trophy, Users, Star, Newspaper, Images, Mail, Settings, ScrollText, Server, Medal, LogOut, Menu, X, ExternalLink, RefreshCw, MessagesSquare, Send, ShieldCheck, Radio } from 'lucide-react'
import api, { fetchCurrentUser, logout, ROLE_LABELS, MANAGER_ROLES, BG } from '../lib/api'
import { Empty } from '../components/ui'
import { TABS, TeamsTab, ApplicationsTab, MembersTab, SponsorsTab, NewsTab, GalleryTab, NewsletterTab, ContentTab } from '../components/SiteAdmin'
import { OverviewTab, LogsTab, GlobalSearch } from '../components/SitePro'
import { ServerTab } from '../components/ServerStatus'
import { PcobTab } from '../components/Pcob'
import { TournamentsTab } from '../components/Tournaments'
import { ContactTab, MailTab } from '../components/MailCenter'
import { SecurityTab } from '../components/Security'

const ICONS = { overview: LayoutDashboard, teams: Shield, sponsorApps: Handshake, tournamentApps: Trophy, members: Users, sponsors: Star, news: Newspaper, images: Images, gallery: Images, newsletter: Mail, contact: MessagesSquare, mail: Send, security: ShieldCheck, content: Settings, logs: ScrollText, server: Server, tournaments: Medal, pcob: Radio }
const GROUPS = [
  { label: null, keys: ['overview'] },
  { label: 'Başvurular', keys: ['teams', 'sponsorApps', 'tournamentApps'] },
  { label: 'Topluluk', keys: ['contact', 'members', 'sponsors', 'newsletter'] },
  { label: 'İçerik', keys: ['tournaments', 'news', 'gallery', 'content'] },
  { label: 'Sistem', keys: ['security', 'pcob', 'mail', 'server', 'logs'] },
]
const SUBTITLES = {
  overview: 'Bekleyen işler, sayılar ve son hareketler tek ekranda.',
  tournaments: 'Turnuva bilgileri sitede; sıralama, maçlar ve canlı tablo R7 Broadcast Engine’den (API) gelir.',
  teams: 'Takım başvurularını onaylayın, düzenleyin ya da R7 yayın motoruna aktarın. İletişim bilgileri sitede hiçbir zaman görünmez.',
  sponsorApps: 'Sponsorluk teklif isteklerini takip edin, not düşün, durumunu güncelleyin.',
  tournamentApps: 'Turnuva düzenletme isteklerini takip edin.',
  contact: 'Sitedeki iletişim formundan gelen mesajlar. Her mesaj e-postayla da bildirilir; 90 gün sonra silinir.',
  pcob: 'PUBG Mobile gözlemci (PCOB) bağlantısı, gelen maç verisi, maç kayıtları ve takım logo paketi.',
  security: 'Doğrulama uygulaması, kurtarma kodları, açık oturumlar, şifre ve son giriş hareketleri.',
  mail: 'Gönderilen e-postalar, başarısız olanlar ve deneme e-postası. İçerik ve kodlar kaydedilmez; kayıtlar 90 gün tutulur.',
  members: 'Site üye hesapları. Bir satıra tıklayınca ayrıntılar açılır.',
  sponsors: 'Sitede görünen sponsorlar, logoları ve sıraları.',
  news: 'Haber yazın, taslak tutun ya da ileri tarihe planlayın.',
  gallery: 'Turnuvalardan fotoğraf ve kısa videolar.',
  newsletter: 'E-posta servisi, aboneler ve bülten gönderimi.',
  content: 'Sitedeki tüm metinler, bölümler, şirket bilgileri, yasal metinler ve bakım modu.',
  logs: 'Sitede yapılan her değişiklik kimin yaptığıyla birlikte.',
  server: 'İşlemci, bellek, disk, programlar, HTTPS ve güvenlik duvarı. 10 saniyede bir yenilenir.',
}

// 4STAR site paneli. Yayın motoru 4STAR'da yok: R7 Broadcast Engine'i Partner API ile kullanır.
export default function SitePanel() {
  const router = useRouter()
  const [user, setUser] = useState(null)
  const [open, setOpen] = useState(false)
  const [summary, setSummary] = useState(null)
  const [siteHref, setSiteHref] = useState('')
  const [nonce, setNonce] = useState(0)
  const tab = TABS.some((t) => t.key === router.query.b) ? router.query.b : 'overview'
  const section = typeof router.query.s === 'string' ? router.query.s : undefined
  const q = typeof router.query.q === 'string' ? router.query.q : undefined

  useEffect(() => {
    let alive = true
    fetchCurrentUser().then((u) => {
      if (!alive) return
      if (!u) { router.replace(`/giris?next=${encodeURIComponent(router.asPath)}`); return }
      setUser(u)
    })
    setSiteHref(process.env.NEXT_PUBLIC_SITE_URL || `${window.location.protocol}//${window.location.hostname}:3200`)
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const manager = user && MANAGER_ROLES.includes(user.role)
  const loadSummary = useCallback(() => { api.get('/site-admin/summary', BG).then((r) => setSummary(r.data.summary)).catch(() => {}) }, [])
  useEffect(() => {
    if (!manager) return undefined
    loadSummary()
    const id = setInterval(loadSummary, 60000) // yeni başvurular için dakikada bir
    return () => clearInterval(id)
  }, [manager, loadSummary])

  if (!user) return <div className="sp-boot"><img src="/brand/logo-192.png" alt="" /></div>
  const count = { teams: summary?.pendingTeams, sponsorApps: summary?.newSponsor, tournamentApps: summary?.newTournament, contact: summary?.newContact }
  const totalPending = (count.teams || 0) + (count.sponsorApps || 0) + (count.tournamentApps || 0)
  const label = TABS.find((t) => t.key === tab)?.label
  const go = (k, s, qq) => {
    const query = { b: k }
    if (s) query.s = s
    if (qq) query.q = qq
    router.push({ pathname: '/', query }, undefined, { shallow: true }); setOpen(false); window.scrollTo(0, 0)
  }
  const doLogout = async () => { await logout(); router.replace('/giris') }
  const Icon = ICONS[tab] || LayoutDashboard

  return (
    <div className="sp-shell">
      <Head><title>{`${totalPending ? `(${totalPending}) ` : ''}${label ? `${label} — ` : ''}4STAR Site Paneli`}</title></Head>
      {open ? <div className="sp-scrim" onClick={() => setOpen(false)} /> : null}
      <aside className={`wos-side sp-side${open ? ' open' : ''}`}>
        <div className="wos-brand">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <img src="/brand/logo-192.png" alt="" style={{ width: 44, height: 44 }} />
            <span className="sp-brand-text">4STAR<small>SİTE PANELİ</small></span>
          </span>
          <button className="wos-top sp-iconbtn" onClick={() => setOpen(false)} aria-label="Menüyü kapat"><X size={20} /></button>
        </div>
        {manager ? (
          <div className="sp-navwrap">
            {GROUPS.map((g) => (
              <div key={g.label || 'root'}>
                {g.label ? <p className="wos-kicker">{g.label}</p> : null}
                <nav className="wos-nav sp-nav">
                  {g.keys.map((k) => {
                    const I = ICONS[k]
                    const t = TABS.find((x) => x.key === k)
                    return (
                      <a key={k} href={`/?b=${k}`} className={tab === k ? 'on' : ''} onClick={(e) => { e.preventDefault(); go(k) }}>
                        <I size={17} /> <span>{t.key === 'teams' ? 'Takımlar' : t.label}</span>
                        {count[k] ? <span className="sp-count">{count[k]}</span> : null}
                      </a>
                    )
                  })}
                </nav>
              </div>
            ))}
          </div>
        ) : null}
        <div className="sp-side-foot">
          {siteHref ? <a className="btn-secondary sp-btn" href={siteHref} target="_blank" rel="noreferrer" style={{ width: '100%', justifyContent: 'center', marginBottom: 12 }}><ExternalLink size={15} /> Siteyi aç</a> : null}
          <div className="sp-user">
            <span className="sp-avatar">{(user.username || '?').slice(0, 1).toUpperCase()}</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <p className="n">{user.username}</p>
              <p className="r">{ROLE_LABELS[user.role] || user.role}</p>
            </div>
            <button className="sp-iconbtn" onClick={doLogout} title="Çıkış yap" aria-label="Çıkış yap"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <main className="sp-main">
        <header className="sp-topbar">
          <button className="wos-top sp-iconbtn" onClick={() => setOpen(true)} aria-label="Menüyü aç"><Menu size={22} /></button>
          {manager ? <GlobalSearch go={go} /> : <span />}
          <button className="sp-iconbtn" title="Yenile" aria-label="Yenile" onClick={() => { setNonce((n) => n + 1); loadSummary() }}><RefreshCw size={17} /></button>
        </header>
        <div className="sp-page">
          {!manager ? <Empty>Site paneli yalnız şirket sahibi ve yöneticilere açık.</Empty> : (
            <>
              <div className="sp-pagehead">
                <span className="sp-pagehead-ic"><Icon size={20} /></span>
                <div>
                  <h1>{tab === 'overview' ? `Hoş geldin, ${user.username}` : label}</h1>
                  <p>{SUBTITLES[tab]}</p>
                </div>
              </div>
              <div key={`${tab}-${nonce}`} className="sp-fade">
                {tab === 'overview' && <OverviewTab go={go} onChange={loadSummary} />}
                {tab === 'teams' && <TeamsTab onChange={loadSummary} initialQ={q} />}
                {tab === 'sponsorApps' && <ApplicationsTab type="SPONSOR" onChange={loadSummary} />}
                {tab === 'tournamentApps' && <ApplicationsTab type="TOURNAMENT" onChange={loadSummary} />}
                {tab === 'contact' && <ContactTab onChange={loadSummary} />}
                {tab === 'mail' && <MailTab />}
                {tab === 'security' && <SecurityTab user={user} />}
                {tab === 'pcob' && <PcobTab />}
                {tab === 'members' && <MembersTab initialQ={q} />}
                {tab === 'sponsors' && <SponsorsTab />}
                {tab === 'tournaments' && <TournamentsTab />}
                {tab === 'news' && <NewsTab />}
                {tab === 'gallery' && <GalleryTab />}
                {tab === 'newsletter' && <NewsletterTab />}
                {tab === 'content' && <ContentTab section={section} />}
                {tab === 'logs' && <LogsTab />}
                {tab === 'server' && <ServerTab />}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
