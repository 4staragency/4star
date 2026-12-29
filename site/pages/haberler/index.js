import Layout from '../../components/Layout'
import { PageHead, Empty } from '../../components/ui'
import NewsCard from '../../components/NewsCard'
import { serverGet, contentFor } from '../../lib/api'

export default function NewsList({ news, content }) {
  return (
    <Layout pageKey="haberler" title="Haberler" description="4STAR turnuva duyuruları, sonuçlar ve e-spor haberleri." content={content}>
      <PageHead pageKey="haberler" content={content} kicker="Gündem" title="Haberler" lead="Turnuva duyuruları, maç sonuçları ve takımlardan haberler." />
      <section className="section-tight light">
        <div className="wrap">
          {news.length ? <div className="grid grid-3">{news.map((n) => <NewsCard key={n.slug} n={n} />)}</div> : <Empty>Henüz haber yayınlanmadı.</Empty>}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [n, c] = await Promise.all([serverGet('/news?limit=60'), contentFor(res)])
  return { props: { news: n.data?.news || [], content: c.data?.content || null } }
}
