import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarDays, Gift, Users, Radio, Trophy, Crosshair } from 'lucide-react'
import Layout from '../../components/Layout'
import { Empty } from '../../components/ui'
import ShareBar from '../../components/ShareBar'
import { serverGet, clientGet, contentFor } from '../../lib/api'
import { TOURNAMENT_STATUS, MATCH_STATUS, fmtDate } from '../../lib/labels'
import { SITE_NAME, SITE_URL, abs, ogImage, embedUrl } from '../../lib/seo'

const EVENT_STATUS = { CANCELLED: 'https://schema.org/EventCancelled' }

export default function TournamentPage({ initial, initialLive, content }) {
  const t = initial.tournament
  const [live, setLive] = useState(initialLive)
  const [embed, setEmbed] = useState(null)
  const isLive = !!live?.live
  // Canlı maç varken 10 sn'de, turnuva sürerken 30 sn'de bir tazelenir
  useEffect(() => {
    if (t.status !== 'ONGOING' && !isLive) return undefined
    const id = setInterval(() => { clientGet(`/tournaments/${t.id}/live`).then(setLive).catch(() => {}) }, isLive ? 10000 : 30000)
    return () => clearInterval(id)
  }, [t.id, t.status, isLive])
  useEffect(() => { setEmbed(embedUrl(live?.stream, window.location.hostname)) }, [live?.stream])

  const ranking = live?.ranking?.length ? live.ranking : initial.ranking || []
  const matches = live?.matches || initial.matches || []
  const summaries = live?.summaries || []
  const sub = [fmtDate(t.startDate), t.prizePool ? `Ödül: ${t.prizePool}` : null].filter(Boolean).join(' · ')
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'SportsEvent', name: t.name, sport: 'PUBG Mobile',
    startDate: t.startDate, ...(t.endDate ? { endDate: t.endDate } : {}),
    eventStatus: EVENT_STATUS[t.status] || 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    location: { '@type': 'VirtualLocation', url: SITE_URL ? `${SITE_URL}/turnuvalar/${t.id}` : abs(`/turnuvalar/${t.id}`) },
    organizer: { '@type': 'Organization', name: SITE_NAME, ...(SITE_URL ? { url: SITE_URL } : {}) },
    image: [t.banner ? abs(t.banner) : abs(ogImage({ title: t.name, sub, kind: 'turnuva' }))],
    ...(t.description ? { description: t.description.slice(0, 300) } : {}),
  }

  return (
    <Layout title={t.name} description={`${t.name} canlı sonuçlar, genel sıralama ve maç programı.${t.prizePool ? ` Ödül: ${t.prizePool}.` : ''}`} content={content} image={ogImage({ title: t.name, sub, kind: 'turnuva' })} jsonLd={jsonLd}>
      <section className="page-head" style={t.banner ? { background: `linear-gradient(180deg, rgba(7,8,11,0.55), var(--bg)), url(${t.banner}) center/cover` } : undefined}>
        <div className="wrap">
          <div className="crumbs"><Link href="/turnuvalar">Turnuvalar</Link> / {t.name}</div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
            {isLive ? <span className="badge badge-live"><Radio size={13} /> Şu an canlı</span> : t.status === 'ONGOING' ? <span className="badge badge-live">Devam ediyor</span> : <span className="badge">{TOURNAMENT_STATUS[t.status] || t.status}</span>}
            {t.mode ? <span className="badge badge-navy">{t.mode}</span> : null}
          </div>
          <h1>{t.name}</h1>
          <div style={{ display: 'flex', gap: 26, flexWrap: 'wrap', marginTop: 18 }} className="muted">
            <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><CalendarDays size={17} color="var(--gold)" /> {fmtDate(t.startDate)}{t.endDate ? ` – ${fmtDate(t.endDate)}` : ''}</span>
            {t.prizePool ? <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Gift size={17} color="var(--gold)" /> {t.prizePool}</span> : null}
            {ranking.length ? <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Users size={17} color="var(--gold)" /> {ranking.length} takım</span> : null}
          </div>
          {t.description ? <p className="lead" style={{ whiteSpace: 'pre-line' }}>{t.description}</p> : null}
          <ShareBar title={t.name} text={isLive ? 'Şu an canlı' : sub} />
        </div>
      </section>

      {(isLive || embed) ? (
        <section className="section-tight">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">{isLive ? 'Şu an' : 'Yayın'}</div><h2>{isLive ? `Canlı · ${live.live.matchNo}. maç${live.live.mapName ? ` · ${live.live.mapName}` : ''}` : 'Canlı yayın'}</h2></div>
            <div className={`live-grid${embed && isLive ? '' : ' single'}`}>
              {embed ? <div className="stream-box card"><iframe src={embed} title="Canlı yayın" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen loading="lazy" /></div> : null}
              {isLive ? (
                <div className="card live-board">
                  <div className="live-board-head"><span>{live.live.paused ? 'Duraklatıldı' : `${live.live.aliveTeams} takım hayatta`}</span><span className="dim">10 saniyede bir güncellenir</span></div>
                  <div className="live-rows">
                    {live.live.teams.map((r) => (
                      <div key={`${r.rank}-${r.name}`} className={`live-row${r.eliminated ? ' out' : ''}`}>
                        <span className="rank">{r.rank}</span>
                        {r.logo ? <img className="tlogo" src={r.logo} alt="" /> : <span className="tlogo" />}
                        <b className="nm">{r.name}</b>
                        <span className="alive" aria-label={`${r.alive} oyuncu hayatta`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < r.alive ? 'on' : ''} />)}</span>
                        <span className="num">{r.kills}<small> el.</small></span>
                        <span className="num pts">{r.points}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section-tight">
        <div className="wrap">
          <div className="sec-head"><div className="kicker">Sonuçlar</div><h2>Genel sıralama</h2>{t.status === 'ONGOING' ? <p className="lead">Sıralama maçlar kesinleştikçe güncellenir.</p> : null}</div>
          {ranking.length ? (
            <div className="card table-wrap">
              <table className="table">
                <thead><tr><th>#</th><th>Takım</th><th className="num">Galibiyet</th><th className="num">Eleme</th><th className="num">Puan</th></tr></thead>
                <tbody>
                  {ranking.map((r) => (
                    <tr key={r.teamId || r.name} className={r.rank <= 3 ? 'top' : ''}>
                      <td className="rank">{r.rank}</td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                          {r.logo ? <img className="tlogo" src={r.logo} alt="" loading="lazy" /> : <span className="tlogo" />}
                          <span><b>{r.name}</b>{r.tag ? <span className="dim" style={{ marginLeft: 8, fontSize: '0.82rem' }}>{r.tag}</span> : null}</span>
                        </span>
                      </td>
                      <td className="num">{r.wins}</td>
                      <td className="num">{r.kills}</td>
                      <td className="num"><b className={r.rank === 1 ? 'gold-text' : ''}>{r.points}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>Henüz kesinleşmiş maç yok. Sonuçlar ilk maçtan sonra burada.</Empty>}
        </div>
      </section>

      {summaries.length ? (
        <section className="section-tight light">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">Özet</div><h2>Maç sonuçları</h2></div>
            <div className="grid grid-3">
              {summaries.map((s) => (
                <div key={s.matchNo} className="card card-pad match-sum reveal">
                  <div className="match-sum-head"><b>{s.matchNo}. maç</b><span className="dim">{[s.dayLabel, s.mapName].filter(Boolean).join(' · ')}</span>{!s.final ? <span className="badge badge-navy">Kesinleşiyor</span> : null}</div>
                  {s.winner ? (
                    <div className="match-sum-row win">
                      <Trophy size={18} />
                      {s.winner.logo ? <img className="tlogo" src={s.winner.logo} alt="" loading="lazy" /> : <span className="tlogo" />}
                      <span><small>Maçın kazananı</small><b>{s.winner.name}</b></span>
                      <span className="num">{s.winner.points} p</span>
                    </div>
                  ) : null}
                  {s.topKills ? (
                    <div className="match-sum-row">
                      <Crosshair size={18} />
                      {s.topKills.logo ? <img className="tlogo" src={s.topKills.logo} alt="" loading="lazy" /> : <span className="tlogo" />}
                      <span><small>En çok eleme</small><b>{s.topKills.name}</b></span>
                      <span className="num">{s.topKills.kills} el.</span>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {matches.length ? (
        <section className="section-tight">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">Program</div><h2>Maçlar</h2><p className="lead"><Link href="/takvim" className="gold-link">Tüm maç takvimi</Link></p></div>
            <div className="grid grid-4">
              {matches.map((m) => (
                <div key={m.matchNo} className="card card-pad reveal" style={{ display: 'grid', gap: 6 }}>
                  <span className="dim" style={{ fontSize: '0.8rem', letterSpacing: '0.14em', textTransform: 'uppercase' }}>{m.dayLabel || 'Maç'}</span>
                  <h3>Maç {m.matchNo}</h3>
                  <span className="muted">{m.mapName || 'Harita belirlenecek'}{m.scheduledAt ? ` · ${new Date(m.scheduledAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span>
                  <span className={`badge${m.status === 'LIVE' || m.status === 'PAUSED' ? ' badge-live' : m.status === 'FINALIZED' ? '' : m.status === 'CANCELLED' ? ' badge-dim' : ' badge-navy'}`} style={{ width: 'fit-content' }}>{MATCH_STATUS[m.status] || 'Bilgi yok'}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </Layout>
  )
}

export async function getServerSideProps({ params, res }) {
  const id = encodeURIComponent(params.id)
  const [t, l, c] = await Promise.all([serverGet(`/tournaments/${id}`), serverGet(`/tournaments/${id}/live`), contentFor(res)])
  if (!t.ok) return { notFound: true }
  return { props: { initial: t.data, initialLive: l.ok ? l.data : null, content: c.data?.content || null } }
}
