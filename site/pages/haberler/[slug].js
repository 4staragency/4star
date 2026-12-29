import Link from 'next/link'
import Layout from '../../components/Layout'
import NewsCard, { NewsBody } from '../../components/NewsCard'
import ShareBar from '../../components/ShareBar'
import { serverGet, contentFor } from '../../lib/api'
import { fmtDate } from '../../lib/labels'
import { SITE_NAME, SITE_URL, abs, ogImage } from '../../lib/seo'

export default function NewsPage({ news: n, more, content }) {
  const image = n.coverUrl ? abs(n.coverUrl) : abs(ogImage({ title: n.title, kind: 'haber' }))
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'NewsArticle', headline: n.title, datePublished: n.publishedAt, dateModified: n.updatedAt,
    image: [image], publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: abs('/brand/logo-512.png') } },
    ...(SITE_URL ? { mainEntityOfPage: `${SITE_URL}/haberler/${n.slug}` } : {}),
  }
  return (
    <Layout title={n.title} description={n.summary || n.body.slice(0, 160)} content={content} image={n.coverUrl ? n.coverUrl : ogImage({ title: n.title, kind: 'haber' })} ogType="article" jsonLd={jsonLd}>
      <section className="page-head">
        <div className="wrap narrow">
          <div className="crumbs"><Link href="/haberler">Haberler</Link> / {fmtDate(n.publishedAt)}</div>
          <h1>{n.title}</h1>
          {n.summary ? <p className="lead">{n.summary}</p> : null}
        </div>
      </section>
      <section className="section-tight">
        <div className="wrap narrow">
          {n.coverUrl ? <img className="news-hero" src={n.coverUrl} alt="" /> : null}
          <NewsBody text={n.body} />
          <ShareBar title={n.title} />
        </div>
      </section>
      {more.length ? (
        <section className="section-tight light">
          <div className="wrap">
            <div className="sec-head"><div className="kicker">Devamı</div><h2>Diğer haberler</h2></div>
            <div className="grid grid-3">{more.map((m) => <NewsCard key={m.slug} n={m} />)}</div>
          </div>
        </section>
      ) : null}
    </Layout>
  )
}

export async function getServerSideProps({ params, res }) {
  const [n, c] = await Promise.all([serverGet(`/news/${encodeURIComponent(params.slug)}`), contentFor(res)])
  if (!n.ok) return { notFound: true }
  return { props: { news: n.data.news, more: n.data.more || [], content: c.data?.content || null } }
}
