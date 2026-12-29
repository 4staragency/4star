import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead, SponsorLogo, CtaBand, Empty } from '../components/ui'
import { serverGet, contentFor } from '../lib/api'
import { TIER_LABELS, TIER_ORDER } from '../lib/labels'

export default function Sponsors({ sponsors, content }) {
  const byTier = TIER_ORDER.map((tier) => ({ tier, list: (sponsors || []).filter((s) => s.tier === tier) })).filter((g) => g.list.length)
  return (
    <Layout pageKey="sponsorlar" title="Sponsorlar" description="4STAR turnuvalarını destekleyen markalar." content={content}>
      <PageHead pageKey="sponsorlar" content={content} kicker="Destekçilerimiz" title="Sponsorlar" lead="4STAR sahnesini mümkün kılan markalar. Onlar sayesinde turnuvalar, yayınlar ve ödüller büyüyor." />
      <section className="section-tight light">
        <div className="wrap">
          {byTier.length ? byTier.map((g) => (
            <div key={g.tier} className="sponsor-tier">
              <div className="tier-title">{TIER_LABELS[g.tier]}</div>
              <div className={`grid ${g.tier === 'MAIN' ? 'grid-2' : g.tier === 'GOLD' ? 'grid-3' : 'grid-4'}`}>
                {g.list.map((s) => (
                  <div key={s.id} id={s.slug} className={`card sponsor-card reveal${g.tier === 'MAIN' ? ' main' : ''}`}>
                    <SponsorLogo sponsor={s} />
                    {s.logoUrl ? <h3 style={{ fontSize: '1rem' }}>{s.name}</h3> : null}
                    {s.description && g.tier !== 'SUPPORTER' ? <p className="muted" style={{ margin: 0, fontSize: '0.92rem', whiteSpace: 'pre-line' }}>{s.description}</p> : null}
                    {s.websiteUrl ? <a href={s.websiteUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">Siteyi ziyaret et <ExternalLink size={13} /></a> : null}
                  </div>
                ))}
              </div>
            </div>
          )) : <Empty>Sponsorlarımız yakında burada.</Empty>}
        </div>
      </section>
      <CtaBand title="Sizin markanız da burada olsun" text="Paketleri inceleyin, size özel teklif hazırlayalım." href="/sponsor-ol" label="Sponsor olun" />
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const [s, c] = await Promise.all([serverGet('/sponsors'), contentFor(res)])
  return { props: { sponsors: s.data?.sponsors || [], content: c.data?.content || null } }
}
