import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Volume2, VolumeX } from 'lucide-react'
import Layout, { DiscordIcon } from '../components/Layout'
import { TeamCard, SponsorLogo, CtaBand } from '../components/ui'
import TournamentCard from '../components/TournamentCard'
import NewsCard from '../components/NewsCard'
import { serverGet, maintStatus } from '../lib/api'
import { SITE_NAME, SITE_URL, abs } from '../lib/seo'

export default function Home({ data, news, discord }) {
  const c = data?.content || {}
  const hs = { tournaments: true, teams: true, sponsors: true, news: true, discord: true, cta: true, ...(c.homeSections || {}) }
  const teams = data?.featuredTeams || []
  const sponsors = data?.sponsors || []
  const tournaments = data?.tournaments || []
  const stats = data?.stats || {}
  const sameAs = Object.values(c.socials || {}).filter((v) => /^https?:\/\//.test(v))
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'SportsOrganization', name: c.companyName || SITE_NAME, alternateName: SITE_NAME, sport: 'PUBG Mobile',
    logo: abs('/brand/logo-512.png'), ...(SITE_URL ? { url: SITE_URL } : {}), ...(sameAs.length ? { sameAs } : {}),
    ...(c.contactEmail ? { email: c.contactEmail } : {}),
  }
  return (
    <Layout content={c} jsonLd={jsonLd}>
      {c.heroVideoUrl ? <HeroVideo src={c.heroVideoUrl} /> : null}
      <section className="hero">
        <div className="hero-watermark" aria-hidden="true" />
        <div className="wrap hero-grid">
          <div>
            <div className="kicker">{c.heroKicker}</div>
            <h1><span className="gold-text">{c.heroTitle}</span></h1>
            <p className="lead">{c.heroText}</p>
            <div className="hero-cta">
              <Link href="/kayit" className="btn btn-gold">{c.heroCtaLabel || 'Takımını kaydet'} <ArrowRight size={18} /></Link>
            </div>
            {(stats.teams || stats.tournaments) ? (
              <div className="hero-stats">
                {stats.teams ? <div><b className="gold-text"><CountUp to={stats.teams} /></b><span>Takım</span></div> : null}
                {stats.players ? <div><b className="gold-text"><CountUp to={stats.players} /></b><span>Oyuncu</span></div> : null}
                {stats.tournaments ? <div><b className="gold-text"><CountUp to={stats.tournaments} /></b><span>Turnuva</span></div> : null}
              </div>
            ) : null}
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="rays" />
            <div className="halo" />
            <div className="ring" />
            <div className="ring r2" />
            <img src="/brand/logo.png" alt="" />
          </div>
        </div>
      </section>

      {hs.tournaments && tournaments.length ? (
        <section className="section">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">Sahne</div><h2>Turnuvalar</h2></div>
            <div className="grid grid-3">
              {tournaments.map((t) => <TournamentCard key={t.id} t={t} />)}
            </div>
          </div>
        </section>
      ) : null}

      {hs.teams ? <section className="section light">
        <div className="wrap">
          <div className="sec-row">
            <div><div className="kicker">Kadrolar</div><h2>Takımlar</h2></div>
          </div>
          {teams.length ? (
            <div className="grid grid-4">{teams.map((t) => <TeamCard key={t.id} team={t} />)}</div>
          ) : (
            <div className="card card-pad center reveal">
              <p className="muted" style={{ margin: 0 }}>İlk takımlar yakında burada. Sen de yerini al.</p>
            </div>
          )}
        </div>
      </section> : null}

      {hs.sponsors && sponsors.length ? (
        <section className="section-tight light">
          <div className="wrap">
            <div className="sec-head center"><div className="kicker">Destekçilerimiz</div><h2>Sponsorlar</h2></div>
            <div className="sponsor-strip reveal">
              {sponsors.map((s) => (
                <Link key={s.id} href={`/sponsorlar#${s.slug}`} title={s.name}><SponsorLogo sponsor={s} /></Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {hs.news && news.length ? (
        <section className="section">
          <div className="wrap">
            <div className="sec-row">
              <div><div className="kicker">Gündem</div><h2>Son haberler</h2></div>
            </div>
            <div className="grid grid-3">{news.map((n) => <NewsCard key={n.slug} n={n} />)}</div>
          </div>
        </section>
      ) : null}

      {hs.discord && discord?.invite ? (
        <section className="section-tight">
          <div className="wrap">
            <div className="card discord-band reveal">
              <div className="discord-ic"><DiscordIcon size={34} /></div>
              <div style={{ flex: 1, minWidth: 220 }}>
                <h2>Topluluğa katıl</h2>
                <p>Maç duyuruları, takım arama ve yayın sohbeti Discord sunucumuzda.{discord.online ? <> Şu an <b>{discord.online.toLocaleString('tr-TR')}</b> kişi çevrimiçi.</> : null}</p>
              </div>
              <a className="btn btn-discord" href={discord.invite} target="_blank" rel="noopener noreferrer">Sunucuya katıl</a>
            </div>
          </div>
        </section>
      ) : null}

      {hs.cta ? <CtaBand title={c.ctaTitle || 'Markanız sahnede olsun'} text={c.ctaText || 'Canlı yayın, turnuva ve sosyal medyada markanız 4STAR kitlesinin önünde.'} href="/sponsor-ol" label={c.ctaLabel || 'Sponsor olun'} /> : null}
    </Layout>
  )
}

// Sayı 0'dan hedefe yumuşakça artar; hareket azaltma açıksa doğrudan hedef gösterilir.
function CountUp({ to }) {
  const [n, setN] = useState(to)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    let raf
    const start = performance.now()
    const tick = (now) => {
      const k = Math.min(1, (now - start) / 1400)
      setN(Math.round(to * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    setN(0); raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return <>{n}</>
}

// Tanıtım videosu: sessiz ve döngüde başlar; hareket azaltma açıksa otomatik oynamaz.
function HeroVideo({ src }) {
  const ref = useRef(null)
  const [muted, setMuted] = useState(true)
  const [auto, setAuto] = useState(false)
  useEffect(() => { setAuto(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) }, [])
  useEffect(() => { if (auto) ref.current?.play().catch(() => {}) }, [auto])
  return (
    <section className="hero-video" aria-label="Tanıtım videosu">
      <video ref={ref} src={src} muted={muted} loop playsInline preload="metadata" controls={!auto} />
      <div className="hero-video-fade" />
      {auto ? (
        <button type="button" className="hero-video-sound" onClick={() => { setMuted((m) => !m); ref.current?.play().catch(() => {}) }} aria-label={muted ? 'Sesi aç' : 'Sesi kapat'}>
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      ) : null}
    </section>
  )
}

export async function getServerSideProps({ res }) {
  const [r, n, d] = await Promise.all([serverGet('/home'), serverGet('/news?limit=3'), serverGet('/discord')])
  maintStatus(res, r.data?.content)
  return { props: { data: r.ok ? r.data : null, news: n.data?.news || [], discord: d.data?.discord || null } }
}
