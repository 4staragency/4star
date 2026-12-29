import { useState } from 'react'
import Link from 'next/link'
import { Search } from 'lucide-react'
import Layout from '../../components/Layout'
import { PageHead, TeamCard, Empty, VerifiedBadge } from '../../components/ui'
import { serverGet, contentFor } from '../../lib/api'

export default function Teams({ teams, content }) {
  const [q, setQ] = useState('')
  const needle = q.trim().toLocaleLowerCase('tr')
  const shown = (teams || []).filter((t) => !needle || t.name.toLocaleLowerCase('tr').includes(needle) || (t.tag || '').toLocaleLowerCase('tr').includes(needle) || (t.city || '').toLocaleLowerCase('tr').includes(needle))
  const official = shown.filter((t) => t.verified)
  const others = shown.filter((t) => !t.verified)
  return (
    <Layout pageKey="takimlar" title="Takımlar" description="4STAR turnuvalarında yer alan takımlar ve kadroları." content={content}>
      <PageHead pageKey="takimlar" content={content} kicker="Kadrolar" title="Takımlar" lead="Mavi tikli resmi takımlarımız ve 4STAR organizasyonu altında turnuvalara katılan kayıtlı takımlar. Bir takıma dokunarak kadrosunu görebilirsin." />
      <section className="section-tight light">
        <div className="wrap">
          <div className="sec-row">
            <label className="search" aria-label="Takım ara">
              <input className="input" placeholder="Takım, kısaltma ya da şehir ara" value={q} onChange={(e) => setQ(e.target.value)} />
              <span className="btn btn-navy" aria-hidden="true" style={{ padding: '0 16px' }}><Search size={18} /></span>
            </label>
            <Link href="/kayit" className="btn btn-gold btn-sm">Takımını kaydet</Link>
          </div>
          {!shown.length ? <Empty>{needle ? 'Aramana uyan takım bulunamadı.' : 'Henüz onaylı takım yok.'}</Empty> : null}
          {official.length ? (
            <div className="team-group">
              <div className="team-group-head">
                <h2><VerifiedBadge size={24} /> Resmi takımlar</h2>
                <p className="muted">4STAR tarafından doğrulanmış, organizasyonu temsil eden takımlar.</p>
              </div>
              <div className="grid grid-4">{official.map((t) => <TeamCard key={t.id} team={t} />)}</div>
            </div>
          ) : null}
          {others.length ? (
            <div className="team-group">
              <div className="team-group-head">
                <h2>Kayıtlı takımlar</h2>
                <p className="muted">4STAR organizasyonu altında turnuvalara katılan takımlar.</p>
              </div>
              <div className="grid grid-4">{others.map((t) => <TeamCard key={t.id} team={t} />)}</div>
            </div>
          ) : null}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [t, c] = await Promise.all([serverGet('/teams'), contentFor(res)])
  return { props: { teams: t.data?.teams || [], content: c.data?.content || null } }
}
