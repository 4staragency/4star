import Layout from './Layout'
import { PageHead } from './ui'
import { NewsBody } from './NewsCard'

// Yasal metin çerçevesi. Şirket bilgisi panelden girilmediyse yer tutucu işaretli görünür (uydurulmaz).
// Panelde (Site içerikleri → Yasal metinler) hukukçu onaylı metin girilirse taslak metnin yerine o gösterilir.
export function Ph({ value, children }) {
  return value ? <>{value}</> : <span className="ph-mark">[{children}]</span>
}

export default function LegalPage({ title, content, updated, legalKey, children }) {
  const c = content || {}
  const custom = legalKey ? c.legalTexts?.[legalKey] : ''
  // Örnek (geçici) şirket bilgisi girildiyse metin hâlâ taslaktır
  const placeholder = /ÖRNEK/i.test(c.companyName || '')
  return (
    <Layout title={title} content={c}>
      <PageHead kicker="Yasal" title={title} lead={custom ? null : updated ? `Son güncelleme: ${updated}` : null} />
      <section className="section-tight light">
        <div className="wrap">
          {!custom && (!c.companyName || placeholder) ?<div className="alert info" style={{ marginBottom: 24, maxWidth: 820 }}>Bu metin taslaktır. Şirket bilgileri tamamlanıp hukuk danışmanı onayından geçtikten sonra yürürlüğe girecektir.</div> : null}
          <div className="prose">{custom ? <NewsBody text={custom} /> : children}</div>
        </div>
      </section>
    </Layout>
  )
}
