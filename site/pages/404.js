import Link from 'next/link'
import Layout from '../components/Layout'

export default function NotFound() {
  return (
    <Layout title="Sayfa bulunamadı">
      <section className="section">
        <div className="wrap">
          <div className="card success">
            <img src="/brand/logo-192.png" alt="" width={96} height={96} />
            <h1 style={{ fontSize: 'clamp(1.6rem, 4vw, 2.2rem)' }}>Sayfa bulunamadı</h1>
            <p className="lead" style={{ margin: 0 }}>Aradığın sayfa taşınmış ya da hiç var olmamış olabilir.</p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Link href="/" className="btn btn-gold">Ana sayfa</Link>
              <Link href="/takimlar" className="btn btn-ghost">Takımlar</Link>
            </div>
          </div>
        </div>
      </section>
    </Layout>
  )
}
