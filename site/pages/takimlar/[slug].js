import Link from 'next/link'
import { MapPin, Trophy } from 'lucide-react'
import Layout, { SocialLink } from '../../components/Layout'
import { PageHead, TeamLogo, PlayerCard, VerifiedBadge } from '../../components/ui'
import { serverGet, contentFor } from '../../lib/api'
import { fmtDate } from '../../lib/labels'
import ShareBar from '../../components/ShareBar'
import { ogImage } from '../../lib/seo'

export default function TeamPage({ team, results, content }) {
  const starters = (team.players || []).filter((p) => !p.isSubstitute)
  const subs = (team.players || []).filter((p) => p.isSubstitute)
  const socials = Object.entries(team.socials || {}).filter(([, v]) => v)
  return (
    <Layout title={team.name} description={`${team.name} kadrosu ve 4STAR turnuva sonuçları.`} content={content} image={ogImage({ title: team.name, sub: [team.tag, team.city, team.players?.length ? `${team.players.length} oyuncu` : null].filter(Boolean).join(' · '), kind: 'takim', logo: team.logoUrl })}>
      <section className="page-head">
        <div className="wrap">
          <div className="crumbs"><Link href="/takimlar">Takımlar</Link> / {team.name}</div>
          <div className="team-hero">
            <TeamLogo team={team} />
            <div style={{ flex: 1, minWidth: 260 }}>
              {team.tag ? <div className="kicker">{team.tag}</div> : null}
              <h1>{team.name}{team.verified ? <> <VerifiedBadge size={28} /></> : null}</h1>
              {team.verified ? <div className="verified-note"><VerifiedBadge size={15} /> 4STAR resmi takımı</div> : null}
              {team.city ? <p className="muted" style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '12px 0 0' }}><MapPin size={16} /> {team.city}</p> : null}
              {team.description ? <p className="lead" style={{ whiteSpace: 'pre-line' }}>{team.description}</p> : null}
              {socials.length ? <div className="socials" style={{ marginTop: 18 }}>{socials.map(([k, v]) => <SocialLink key={k} k={k} v={v} />)}</div> : null}
              <ShareBar title={`${team.name} · 4STAR`} />
            </div>
          </div>
        </div>
      </section>

      <section className="section-tight light">
        <div className="wrap">
          <div className="sec-head"><div className="kicker">Kadro</div><h2>Oyuncular</h2></div>
          <div className="grid grid-3">{starters.map((p) => <PlayerCard key={p.id} player={p} />)}</div>
          {subs.length ? (
            <>
              <h3 style={{ margin: '34px 0 16px', color: 'var(--muted)' }}>Yedekler</h3>
              <div className="grid grid-3">{subs.map((p) => <PlayerCard key={p.id} player={p} />)}</div>
            </>
          ) : null}
        </div>
      </section>

      {results?.length ? (
        <section className="section-tight">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">Geçmiş</div><h2>Turnuvalar</h2></div>
            <div className="card table-wrap">
              <table className="table">
                <thead><tr><th>Turnuva</th><th>Tarih</th><th className="num">Sıra</th><th className="num">Puan</th><th className="num">Eleme</th></tr></thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.tournament.id}>
                      <td><Link href={`/turnuvalar/${r.tournament.id}`} style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Trophy size={15} color="var(--gold)" /> {r.tournament.name}</Link></td>
                      <td className="muted">{fmtDate(r.tournament.startDate)}</td>
                      <td className="num">{r.rank ? `${r.rank}.` : '-'}</td>
                      <td className="num">{r.points ?? '-'}</td>
                      <td className="num">{r.kills ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

    </Layout>
  )
}

export async function getServerSideProps({ params, res }) {
  const [t, c] = await Promise.all([serverGet(`/teams/${encodeURIComponent(params.slug)}`), contentFor(res)])
  if (!t.ok) return { notFound: true }
  return { props: { team: t.data.team, results: t.data.results || [], content: c.data?.content || null } }
}
