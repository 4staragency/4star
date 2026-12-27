import { Radio, ShieldCheck, Trophy, Users } from 'lucide-react'
import Layout from '../components/Layout'
import { PageHead } from '../components/ui'
import { serverGet } from '../lib/api'

const VALUES = [
  { icon: ShieldCheck, title: 'Adil rekabet', text: 'Açık kurallar, hakem denetimi ve kesinleşen sonuçlar.' },
  { icon: Radio, title: 'Profesyonel yayın', text: 'Kendi geliştirdiğimiz yayın motoruyla canlı puan tablosu ve sonuç ekranları.' },
  { icon: Users, title: 'Takımlar önce', text: 'Her takımın kendi sayfası, kadrosu ve turnuva geçmişi.' },
  { icon: Trophy, title: 'Değer yaratan ödüller', text: 'Sponsorlarımızla birlikte büyüyen ödül havuzları.' },
]

const ICONS = [ShieldCheck, Radio, Users, Trophy]

export default function About({ content }) {
  const c = content || {}
  return (
    <Layout pageKey="hakkimizda" title="Hakkımızda" content={c}>
      <PageHead pageKey="hakkimizda" content={c} kicker="Biz kimiz" title={c.aboutTitle || '4STAR kimdir?'} />
      <section className="section-tight">
        <div className="wrap" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 44, alignItems: 'center' }}>
          <div className="prose"><p style={{ whiteSpace: 'pre-line', fontSize: '1.08rem' }}>{c.aboutText}</p></div>
          <div className="hero-art" aria-hidden="true" style={{ maxWidth: 360 }}>
            <div className="halo" /><div className="ring" /><div className="ring r2" />
            <img src="/brand/logo.png" alt="" />
          </div>
        </div>
      </section>
      <section className="section-tight light">
        <div className="wrap grid grid-4">
          {(c.aboutValues?.length ? c.aboutValues.map((v, i) => ({ ...v, icon: ICONS[i % ICONS.length] })) : VALUES).map((v) => (
            <div key={v.title} className="card card-pad reveal" style={{ display: 'grid', gap: 10 }}>
              <v.icon size={26} color="var(--gold)" />
              <h3>{v.title}</h3>
              <p className="muted" style={{ margin: 0, fontSize: '0.93rem' }}>{v.text}</p>
            </div>
          ))}
        </div>
      </section>
    </Layout>
  )
}

export async function getServerSideProps() {
  const c = await serverGet('/content')
  return { props: { content: c.data?.content || null } }
}
