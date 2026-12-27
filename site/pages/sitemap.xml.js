import { serverGet } from '../lib/api'
import { SITE_URL } from '../lib/seo'

// Google için site haritası: sabit sayfalar + yayındaki takımlar, haberler ve turnuvalar
const STATIC = ['', '/turnuvalar', '/takvim', '/takimlar', '/oyuncular', '/haberler', '/galeri', '/sponsorlar', '/sponsor-ol', '/turnuva-duzenle', '/hakkimizda', '/iletisim', '/kvkk', '/gizlilik', '/cerez']
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

export default function Sitemap() { return null }

export async function getServerSideProps({ req, res }) {
  const base = SITE_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`
  const r = await serverGet('/sitemap-data')
  const d = r.ok ? r.data : {}
  const day = (x) => (x ? new Date(x).toISOString().slice(0, 10) : null)
  const urls = [
    ...STATIC.map((p) => ({ loc: `${base}${p}`, pr: p === '' ? '1.0' : '0.7' })),
    ...(d.tournaments || []).map((t) => ({ loc: `${base}/turnuvalar/${t.id}`, mod: day(t.startDate), pr: '0.9' })),
    ...(d.news || []).map((n) => ({ loc: `${base}/haberler/${n.slug}`, mod: day(n.updatedAt), pr: '0.8' })),
    ...(d.teams || []).map((t) => ({ loc: `${base}/takimlar/${t.slug}`, mod: day(t.updatedAt), pr: '0.6' })),
  ]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}<priority>${u.pr}</priority></url>`).join('\n')}\n</urlset>\n`
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=600')
  res.end(xml)
  return { props: {} }
}
