import Layout from '../../components/Layout'
import { PageHead, Empty } from '../../components/ui'
import TournamentCard from '../../components/TournamentCard'
import { serverGet, contentFor } from '../../lib/api'

export default function Tournaments({ tournaments, content }) {
  const live = tournaments.filter((t) => t.status === 'ONGOING')
  const upcoming = tournaments.filter((t) => t.status === 'UPCOMING')
  const past = tournaments.filter((t) => t.status === 'COMPLETED')
  const Group = ({ title, list }) => (list.length ? (
    <div style={{ marginBottom: 46 }}>
      <div className="tier-title">{title}</div>
      <div className="grid grid-3">{list.map((t) => <TournamentCard key={t.id} t={t} />)}</div>
    </div>
  ) : null)
  return (
    <Layout pageKey="turnuvalar" title="Turnuvalar" description="4STAR turnuvaları, maç programı ve sonuçları." content={content}>
      <PageHead pageKey="turnuvalar" content={content} kicker="Sahne" title="Turnuvalar" lead="Devam eden, yaklaşan ve tamamlanan 4STAR turnuvaları. Sonuçlar canlı yayın sisteminden otomatik güncellenir." />
      <section className="section-tight">
        <div className="wrap">
          {tournaments.length ? (
            <>
              <Group title="Devam ediyor" list={live} />
              <Group title="Yaklaşan" list={upcoming} />
              <Group title="Tamamlanan" list={past} />
            </>
          ) : <Empty>Yeni turnuvalar yakında duyurulacak.</Empty>}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [t, c] = await Promise.all([serverGet('/tournaments'), contentFor(res)])
  return { props: { tournaments: t.data?.tournaments || [], content: c.data?.content || null } }
}
