import { Mail, Phone, MapPin } from 'lucide-react'
import Layout, { SocialLink } from '../components/Layout'
import { PageHead, Empty } from '../components/ui'
import { contentFor } from '../lib/api'

export default function Contact({ content }) {
  const c = content || {}
  const socials = Object.entries(c.socials || {}).filter(([, v]) => v)
  const hasContact = c.contactEmail || c.contactPhone || c.contactAddress
  return (
    <Layout pageKey="iletisim" title="İletişim" content={c}>
      <PageHead pageKey="iletisim" content={c} kicker="Bize ulaşın" title="İletişim" lead="Takım kaydı, sponsorluk ve turnuva düzenletme için ilgili sayfalardaki formları kullanın. Diğer her konuda bize buradan yazın." />
      <section className="section-tight">
        <div className="wrap">
          {(hasContact || socials.length) ? (
            <div className="card card-pad" style={{ display: 'grid', gap: 18, maxWidth: 720 }}>
              {c.contactEmail ? <a href={`mailto:${c.contactEmail}`} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Mail color="var(--gold)" /> {c.contactEmail}</a> : null}
              {c.contactPhone ? <a href={`tel:${c.contactPhone.replace(/[^\d+]/g, '')}`} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Phone color="var(--gold)" /> {c.contactPhone}</a> : null}
              {c.contactAddress ? <p style={{ display: 'flex', gap: 12, margin: 0, whiteSpace: 'pre-line' }}><MapPin color="var(--gold)" style={{ flexShrink: 0 }} /> {c.contactAddress}</p> : null}
              {socials.length ? <div className="socials">{socials.map(([k, v]) => <SocialLink key={k} k={k} v={v} />)}</div> : null}
            </div>
          ) : <Empty>İletişim bilgilerimiz yakında burada olacak.</Empty>}
          {c.companyName ? (
            <div className="card card-pad" style={{ display: 'grid', gap: 8, maxWidth: 720, marginTop: 18 }}>
              <div className="kicker" style={{ marginBottom: 4 }}>Şirket bilgileri</div>
              <b>{c.companyName}</b>
              {c.companyTaxOffice && c.companyTaxNo ? <span className="muted">Vergi dairesi ve no: {c.companyTaxOffice} · {c.companyTaxNo}</span> : null}
              {c.mersisNo ? <span className="muted">MERSİS no: {c.mersisNo}</span> : null}
            </div>
          ) : null}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps({ res }) {
  const c = await contentFor(res)
  return { props: { content: c.data?.content || null } }
}
